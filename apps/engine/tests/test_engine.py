from datetime import date, datetime, timedelta
from decimal import Decimal as D

import pytest
from fastapi.testclient import TestClient

from app import analytics
from app.engine import RuleError, calculate_premium, check_claim_eligibility
from app.main import app, claim_rows

client = TestClient(app)
BASE = dict(product="MOTOR", sum_insured=D("500000"), deductible=D("5000"), driver_age=30, asset_age=2, prior_claims=0)


def test_motor_premium_exact_value():
    r = calculate_premium(**BASE, rule_version="2026.1")
    # 500000*0.03=15000 *1*1*0.90=13500 *0.95=12825
    assert r["net_premium"] == "12825.00" and r["tax"] == "2308.50" and r["gross_premium"] == "15133.50"


def test_rule_version_reproducible():
    assert calculate_premium(**BASE, rule_version="2026.1")["net_premium"] == "12825.00"
    assert calculate_premium(**BASE, rule_version="2026.2")["net_premium"] == "13680.00"
    assert calculate_premium(**BASE)["rule_version"] == "2026.2"


def test_min_premium_floor_and_proration():
    r = calculate_premium("TRAVEL", D("10000"), D("0"), 30, 0, 0, term_days=10)
    assert r["net_premium"] == "500.00"


def test_decimal_no_float_drift():
    r = calculate_premium("HOME", D("3333333.33"), D("0"), 40, 5, 0)
    assert r["net_premium"] == "6333.33"  # 3333333.33*0.002*0.95 = 6333.333327 -> 6333.33


@pytest.mark.parametrize("kw,msg", [({"sum_insured": D("0")}, "sum insured"), ({"deductible": D("600000")}, "deductible"),
                                    ({"rule_version": "1999.1"}, "unknown rule version")])
def test_invalid_premium_inputs(kw, msg):
    with pytest.raises(RuleError, match=msg):
        calculate_premium(**{**BASE, **kw})


ELIG = dict(product="MOTOR", rule_version="2026.1", policy_status="ACTIVE", effective_date=date(2026, 1, 1),
            expiry_date=date(2026, 12, 31), incident_date=date(2026, 6, 1), claim_amount=D("80000"),
            coverage_limit=D("500000"), deductible=D("5000"), cause="COLLISION")


def test_eligible_claim_payable():
    r = check_claim_eligibility(**ELIG)
    assert r["eligible"] and r["payable_amount"] == "75000.00"


def test_expired_policy_not_eligible():
    r = check_claim_eligibility(**{**ELIG, "policy_status": "EXPIRED", "incident_date": date(2027, 1, 2)})
    assert not r["eligible"] and "incident date outside policy period" in r["reasons"]


@pytest.mark.parametrize("day,ok", [(date(2026, 1, 1), True), (date(2026, 12, 31), True), (date(2025, 12, 31), False), (date(2027, 1, 1), False)])
def test_coverage_date_boundaries(day, ok):
    assert check_claim_eligibility(**{**ELIG, "incident_date": day})["eligible"] is ok


def test_coverage_limit_caps_payable_and_exhaustion():
    r = check_claim_eligibility(**{**ELIG, "claim_amount": D("900000"), "previous_settled": D("450000")})
    assert r["payable_amount"] == "50000.00"
    r = check_claim_eligibility(**{**ELIG, "previous_settled": D("500000")})
    assert not r["eligible"]


def test_exclusion_and_waiting_period_and_deductible():
    assert not check_claim_eligibility(**{**ELIG, "cause": "RACING"})["eligible"]
    h = {**ELIG, "product": "HEALTH", "incident_date": date(2026, 1, 20), "cause": "ILLNESS"}
    assert "waiting period" in check_claim_eligibility(**h)["reasons"][0]
    assert not check_claim_eligibility(**{**ELIG, "claim_amount": D("4000")})["eligible"]


def test_api_premium_and_validation():
    r = client.post("/api/v1/premium/calculate", json={**{k: str(v) if isinstance(v, D) else v for k, v in BASE.items()}, "rule_version": "2026.1"})
    assert r.status_code == 200 and r.json()["gross_premium"] == "15133.50"
    assert client.post("/api/v1/premium/calculate", json={"product": "PET"}).status_code == 422
    r = client.post("/api/v1/premium/calculate", json={**{k: str(v) if isinstance(v, D) else v for k, v in BASE.items()}, "rule_version": "x"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "RULE_ERROR"


def _rows():
    t = datetime(2026, 3, 1, 9)
    mk = lambda i, **k: {"id": f"c{i}", "status": "SUBMITTED", "product": "MOTOR", "claimed_amount": D("10000"), "approved_amount": None,
                         "policy_id": f"p{i}", "incident_date": date(2026, 2, 1), "policy_start": date(2025, 1, 1),
                         "submitted_at": t, "decided_at": None, "assignee": "officer@x", "settled_amount": None, **k}
    rows = [mk(i) for i in range(10)]
    rows.append(mk(10, claimed_amount=D("900000")))
    rows.append(mk(11, status="SETTLED", approved_amount=D("5000"), settled_amount=D("5000"), decided_at=t + timedelta(hours=48)))
    rows.append(mk(12, status="REJECTED", decided_at=t + timedelta(hours=24), policy_id="p0", incident_date=date(2026, 2, 10)))
    return rows


def test_analytics_summary_and_anomalies():
    rows = _rows()
    s = analytics.summarize(rows)
    assert s["total_claims"] == 13 and s["settlement_total"] == "5000" and s["avg_processing_hours"] == 36.0
    assert s["approval_ratio"] == 0.5 and s["outstanding_claims"] == 11
    kinds = {(f["claim_id"], f["indicator"]) for f in analytics.anomalies(rows)}
    assert ("c10", "AMOUNT_OUTLIER") in kinds and ("c12", "FREQUENT_CLAIMS") in kinds


def test_analytics_api_with_override_and_bad_filter():
    app.dependency_overrides[claim_rows] = _rows
    try:
        assert client.get("/api/v1/analytics/summary").json()["total_claims"] == 13
        assert client.get("/api/v1/analytics/risk").json()[0]["flagged"] >= 1
        assert "items" in client.get("/api/v1/analytics/anomalies").json()
    finally:
        app.dependency_overrides.clear()
    assert client.get("/api/v1/analytics/summary?date_from=2026-02-01&date_to=2026-01-01").status_code == 422


def test_benchmark_premium_throughput():
    import time
    t = time.perf_counter()
    for _ in range(5000):
        calculate_premium(**BASE)
    per_call_us = (time.perf_counter() - t) / 5000 * 1e6
    assert per_call_us < 500, per_call_us  # generous bound for CI runners
