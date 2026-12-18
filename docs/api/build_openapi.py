"""Builds docs/api/openapi.yaml (Express business API contract). Run: python docs/api/build_openapi.py"""
import json, pathlib, re
import yaml

S = lambda **p: {"type": "object", "properties": p}
STR, INT, BOOL = {"type": "string"}, {"type": "integer"}, {"type": "boolean"}
MONEY = {"type": "string", "pattern": r"^\d+(\.\d{1,2})?$", "description": "Decimal as string (never float)"}
DATE = {"type": "string", "format": "date"}
schemas = {
  "Error": S(error=S(code=STR, message=STR, details={}, requestId=STR)),
  "Login": {**S(email={"type": "string", "format": "email"}, password=STR), "required": ["email", "password"]},
  "QuoteCreate": {**S(customerId={**STR, "description": "required for agents; policyholders quote for themselves"}, productCode={"enum": ["MOTOR", "HEALTH", "HOME", "TRAVEL"]},
                      sumInsured={"type": "number", "exclusiveMinimum": 0}, deductible={"type": "number", "minimum": 0}, assetAge=INT, priorClaims=INT, termDays={"type": "integer", "minimum": 1, "maximum": 366}), "required": ["productCode", "sumInsured", "deductible"]},
  "Quote": S(id=STR, number=STR, status={"enum": ["DRAFT", "SUBMITTED", "APPROVED", "REJECTED", "ISSUED", "EXPIRED"]}, ruleVersion=STR, netPremium=MONEY, tax=MONEY, grossPremium=MONEY,
             breakdown={"type": "array", "items": S(step=STR, detail=STR, amount=MONEY)}, inputs={"type": "object"}),
  "Decision": {**S(decision={"enum": ["APPROVED", "REJECTED"]}, note={"type": "string", "minLength": 3}), "required": ["decision", "note"]},
  "IssuePolicy": S(effectiveDate=DATE, insuredParties={"type": "array", "maxItems": 10, "items": S(fullName=STR, relationship=STR, dateOfBirth=DATE)}),
  "Policy": S(id=STR, number=STR, status={"enum": ["ACTIVE", "EXPIRED", "CANCELLED", "LAPSED"]}, effectiveDate=DATE, expiryDate=DATE, sumInsured=MONEY, deductible=MONEY, premium=MONEY, ruleVersion=STR, exclusions={"type": "array", "items": STR}, version=INT),
  "EndorsementCreate": {"oneOf": [S(type={"const": "SUM_INSURED_CHANGE"}, changes=S(sumInsured={"type": "number"})), S(type={"const": "ADD_INSURED"}, changes=S(fullName=STR, relationship=STR, dateOfBirth=DATE)),
                                  S(type={"const": "CONTACT_CHANGE"}, changes=S(phone=STR))]},
  "ClaimCreate": {**S(policyId=STR, incidentDate=DATE, cause={"type": "string", "pattern": "^[A-Z_]{3,40}$"}, description={"type": "string", "minLength": 10}, claimedAmount={"type": "number", "exclusiveMinimum": 0}),
                  "required": ["policyId", "incidentDate", "cause", "description", "claimedAmount"]},
  "Eligibility": S(eligible=BOOL, reasons={"type": "array", "items": STR}, payable_amount=MONEY, remaining_limit=MONEY, rule_version=STR),
  "Claim": S(id=STR, number=STR, status={"enum": ["DRAFT", "SUBMITTED", "DOCUMENTS_REQUIRED", "UNDER_REVIEW", "ASSESSMENT_IN_PROGRESS", "APPROVED", "REJECTED", "APPEALED", "SETTLEMENT_PENDING", "SETTLEMENT_PROCESSING", "SETTLED", "CLOSED"]},
             claimedAmount=MONEY, approvedAmount=MONEY, eligibility={"$ref": "#/components/schemas/Eligibility"}, version=INT),
  "Assessment": {**S(recommendation={"enum": ["APPROVE", "REJECT"]}, notes={"type": "string", "minLength": 10}), "required": ["recommendation", "notes"]},
  "ClaimDecision": {**S(decision={"enum": ["APPROVED", "REJECTED"]}, reason={"type": "string", "minLength": 5}, approvedAmount={"type": "number", "description": "<= engine payable amount"}), "required": ["decision", "reason"]},
  "Appeal": {**S(reason={"type": "string", "minLength": 20}), "required": ["reason"]},
  "AppealDecision": {**S(decision={"enum": ["UPHELD", "DISMISSED"]}, note=STR), "required": ["decision", "note"]},
  "Settlement": S(id=STR, claimId=STR, amount=MONEY, status={"enum": ["PENDING", "PROCESSING", "COMPLETED", "FAILED"]}, idempotencyKey=STR),
  "PaymentWebhook": {**S(id=STR, type={"enum": ["payment.succeeded", "payment.failed"]}, data=S(idempotencyKey=STR, providerRef=STR)), "required": ["id", "type", "data"]},
}
BODY = {"/auth/login": "Login", "POST /quotes": "QuoteCreate", "/quotes/{id}/decision": "Decision", "/quotes/{id}/issue": "IssuePolicy", "/policies/{id}/endorsements": "EndorsementCreate",
        "/endorsements/{id}/decision": "Decision", "POST /claims": "ClaimCreate", "/claims/{id}/assessment": "Assessment", "/claims/{id}/decision": "ClaimDecision",
        "/claims/{id}/appeals": "Appeal", "/appeals/{id}/decision": "AppealDecision", "/webhooks/payments": "PaymentWebhook"}
RESP = {"POST /quotes": "Quote", "GET /quotes/{id}": "Quote", "/quotes/{id}/issue": "Policy", "GET /policies/{id}": "Policy", "POST /claims": "Claim", "GET /claims/{id}": "Claim",
        "/claims/{id}/decision": "Claim", "/settlements/{id}/process": "Settlement"}
IDEM = {"POST /quotes", "/quotes/{id}/issue", "POST /claims", "/settlements/{id}/process"}
NOTES = {
  "POST /claims": "Verifies policy ownership, runs engine eligibility, detects duplicates (409 DUPLICATE_CLAIM via unique dedupe key). Starts in DOCUMENTS_REQUIRED until evidence is uploaded.",
  "/claims/{id}/decision": "Row-locked state transition. Approval requires an eligible assessment and amount <= payable; creates exactly one settlement (UNIQUE claimId). Concurrent duplicates get 409 INVALID_TRANSITION.",
  "/settlements/{id}/process": "Idempotency-Key REQUIRED. Locks settlement row; PENDING|FAILED -> PROCESSING; payout runs in the worker and is keyed by settlement.idempotencyKey at the provider. 202 Accepted.",
  "/webhooks/payments": "SANDBOX provider webhook. Header x-sandbox-signature: t=<unix>,v1=<hex hmac_sha256(secret, t + '.' + rawBody)>; 5-minute tolerance; duplicate event ids return {duplicate:true}.",
  "/documents/{id}/url": "Authorizes against the parent claim/policy scope, then returns a 5-minute HMAC-signed download URL. Denials return 404 and are audited.",
}
routes = [l.split(None, 1) for l in pathlib.Path("docs/api/routes.txt").read_text().splitlines() if l.strip()]
paths = {}
for method, path in routes:
    p = re.sub(r":(\w+)", r"{\1}", path.replace("/api/v1", ""))
    m = method.lower()
    key_specific, key_path = f"{method} {p}", p
    tag = "System" if p in ("/health", "/ready") else p.strip("/").split("/")[0].capitalize()
    op = {"tags": [tag], "summary": f"{method} {p}", "responses": {"200": {"description": "OK"}, "4XX": {"description": "Error", "content": {"application/json": {"schema": {"$ref": "#/components/schemas/Error"}}}}}}
    if not (p.startswith("/auth/login") or p.startswith("/auth/refresh") or p.startswith("/auth/logout") or p.startswith("/webhooks") or p.startswith("/documents/download") or p in ("/health", "/ready")):
        op["security"] = [{"bearer": []}]
    body = BODY.get(key_specific) or (BODY.get(key_path) if method != "GET" else None)
    if body: op["requestBody"] = {"required": True, "content": {"application/json": {"schema": {"$ref": f"#/components/schemas/{body}"}}}}
    resp = RESP.get(key_specific) or RESP.get(key_path)
    if resp: op["responses"]["200"] = {"description": "OK", "content": {"application/json": {"schema": S(data={"$ref": f"#/components/schemas/{resp}"})}}}
    if key_specific in IDEM or key_path in IDEM:
        op.setdefault("parameters", []).append({"name": "Idempotency-Key", "in": "header", "required": key_path == "/settlements/{id}/process", "schema": {"type": "string", "pattern": r"^[\w-]{8,100}$"}})
    if note := NOTES.get(key_specific) or NOTES.get(key_path): op["description"] = note
    for prm in re.findall(r"{(\w+)}", p): op.setdefault("parameters", []).append({"name": prm, "in": "path", "required": True, "schema": STR})
    if method == "GET" and "{" not in p and p not in ("/health", "/ready", "/auth/me", "/auth/sessions", "/dashboard", "/products", "/admin/roles", "/finance/reconciliation", "/finance/report"):
        op.setdefault("parameters", []).extend([{"name": n, "in": "query", "schema": s} for n, s in [("page", INT), ("pageSize", {"type": "integer", "maximum": 100}), ("q", STR), ("status", STR), ("sort", {"enum": ["asc", "desc"]})]])
    paths.setdefault(p if p in ("/health", "/ready") else p, {})[m] = op

doc = {"openapi": "3.1.0", "info": {"title": "InsureCore Business API", "version": "1.0.0", "description": "Express primary business API. All money values are decimal strings. Errors: {error:{code,message,details,requestId}}. Every response carries x-request-id."},
       "servers": [{"url": "/api/v1"}], "paths": paths, "components": {"schemas": schemas, "securitySchemes": {"bearer": {"type": "http", "scheme": "bearer", "bearerFormat": "JWT (15 min)"}}}}
pathlib.Path("docs/api/openapi.yaml").write_text(yaml.safe_dump(doc, sort_keys=False, width=160))
print(len(paths), "paths written")
