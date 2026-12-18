import logging
import os
import uuid
from datetime import date
from decimal import Decimal
from typing import Literal

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from . import analytics
from .engine import RuleError, calculate_premium, check_claim_eligibility
from .rules import LATEST, RULES

logging.basicConfig(level=logging.INFO, format='{"level":"%(levelname)s","msg":"%(message)s"}')
log = logging.getLogger("engine")
app = FastAPI(title="InsureCore Engine", version="1.0.0",
              description="Premium, eligibility and claims analytics service. Indicators only; no automated decisions.")
SERVICE_TOKEN = os.getenv("ENGINE_SERVICE_TOKEN", "")
Product = Literal["MOTOR", "HEALTH", "HOME", "TRAVEL"]


def require_service(x_service_token: str = Header(default="")):
    if SERVICE_TOKEN and x_service_token != SERVICE_TOKEN:
        raise HTTPException(401, "invalid service token")


@app.middleware("http")
async def request_id(request: Request, call_next):
    rid = request.headers.get("x-request-id") or str(uuid.uuid4())
    resp = await call_next(request)
    resp.headers["x-request-id"] = rid
    log.info(f"{request.method} {request.url.path} {resp.status_code} rid={rid}")
    return resp


@app.exception_handler(RuleError)
async def rule_error(_: Request, e: RuleError):
    return JSONResponse(status_code=422, content={"error": {"code": "RULE_ERROR", "message": str(e)}})


class PremiumIn(BaseModel):
    product: Product
    sum_insured: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    deductible: Decimal = Field(ge=0, max_digits=14, decimal_places=2)
    driver_age: int = Field(ge=0, le=120)
    asset_age: int = Field(ge=0, le=999)
    prior_claims: int = Field(ge=0, le=99)
    term_days: int = Field(default=365, ge=1, le=366)
    rule_version: str | None = None


class EligibilityIn(BaseModel):
    product: Product
    rule_version: str
    policy_status: str
    effective_date: date
    expiry_date: date
    incident_date: date
    claim_amount: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    coverage_limit: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    deductible: Decimal = Field(ge=0, max_digits=14, decimal_places=2)
    cause: str
    previous_settled: Decimal = Field(default=Decimal(0), ge=0)
    policy_exclusions: list[str] = []


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/ready")
def ready():
    from .db import ping
    return {"status": "ready" if ping() else "degraded"}


@app.get("/api/v1/rules")
def rules():
    return {p: {"latest": LATEST[p], "versions": sorted(v)} for p, v in RULES.items()}


@app.post("/api/v1/premium/calculate", dependencies=[Depends(require_service)])
def premium(body: PremiumIn):
    return calculate_premium(**body.model_dump())


@app.post("/api/v1/eligibility/claim", dependencies=[Depends(require_service)])
def eligibility(body: EligibilityIn):
    return check_claim_eligibility(**body.model_dump())


def claim_rows(date_from: date | None = Query(None), date_to: date | None = Query(None),
               product: Product | None = Query(None), status: str | None = Query(None)):
    from .db import fetch_claims
    if date_from and date_to and date_from > date_to:
        raise HTTPException(422, "date_from must be <= date_to")
    return fetch_claims(date_from, date_to, product, status)


@app.get("/api/v1/analytics/summary", dependencies=[Depends(require_service)])
def summary(rows=Depends(claim_rows)):
    return analytics.summarize(rows)


@app.get("/api/v1/analytics/volumes", dependencies=[Depends(require_service)])
def volumes(rows=Depends(claim_rows)):
    return analytics.volumes(rows)


@app.get("/api/v1/analytics/anomalies", dependencies=[Depends(require_service)])
def anomalies(rows=Depends(claim_rows)):
    return {"note": "Indicators for human investigation only. No automated decisions.", "items": analytics.anomalies(rows)}


@app.get("/api/v1/analytics/risk", dependencies=[Depends(require_service)])
def risk(rows=Depends(claim_rows)):
    return analytics.risk_report(rows)
