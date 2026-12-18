"""Premium and claim-eligibility calculations. Decimal only; no floats touch money."""
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

from .rules import LATEST, RULES

CENT = Decimal("0.01")


class RuleError(ValueError):
    pass


def _q(x: Decimal) -> Decimal:
    return x.quantize(CENT, rounding=ROUND_HALF_UP)


def get_rule(product: str, version: str | None):
    versions = RULES.get(product)
    if not versions:
        raise RuleError(f"unknown product {product}")
    version = version or LATEST[product]
    if version not in versions:
        raise RuleError(f"unknown rule version {product}/{version}")
    return version, versions[version]


def _band(bands, value: int) -> Decimal:
    for lo, hi, f in bands:
        if lo <= value <= hi:
            return f
    raise RuleError(f"value {value} outside rating bands")


def calculate_premium(product: str, sum_insured: Decimal, deductible: Decimal, driver_age: int,
                      asset_age: int, prior_claims: int, term_days: int = 365,
                      rule_version: str | None = None) -> dict:
    version, r = get_rule(product, rule_version)
    if sum_insured <= 0 or sum_insured > r["max_sum_insured"]:
        raise RuleError(f"sum insured must be between 0 and {r['max_sum_insured']}")
    if deductible < 0 or deductible >= sum_insured:
        raise RuleError("deductible must be >= 0 and below sum insured")
    if not 1 <= term_days <= 366:
        raise RuleError("term_days must be 1..366")

    steps = []
    base = sum_insured * r["base_rate"]
    steps.append({"step": "base", "detail": f"{sum_insured} x {r['base_rate']}", "amount": str(_q(base))})
    running = base
    for name, val in (("driver_age", driver_age), ("asset_age", asset_age), ("prior_claims", prior_claims)):
        f = _band(r["factors"][name], val)
        running *= f
        steps.append({"step": f"factor:{name}", "detail": f"x {f} (value {val})", "amount": str(_q(running))})
    disc = max((d for thr, d in r["deductible_discount"] if deductible >= thr), default=Decimal(0))
    running *= (1 - disc)
    steps.append({"step": "deductible_discount", "detail": f"-{disc * 100}%", "amount": str(_q(running))})
    running = running * Decimal(term_days) / Decimal(365)
    steps.append({"step": "term_proration", "detail": f"{term_days}/365", "amount": str(_q(running))})
    net = max(_q(running), r["min_premium"])
    if net == r["min_premium"]:
        steps.append({"step": "min_premium", "detail": "floor applied", "amount": str(net)})
    tax = _q(net * r["tax_rate"])
    return {
        "product": product, "rule_version": version,
        "net_premium": str(net), "tax": str(tax), "gross_premium": str(net + tax),
        "breakdown": steps,
    }


def check_claim_eligibility(product: str, rule_version: str, policy_status: str, effective_date: date,
                            expiry_date: date, incident_date: date, claim_amount: Decimal,
                            coverage_limit: Decimal, deductible: Decimal, cause: str,
                            previous_settled: Decimal = Decimal(0), policy_exclusions=None) -> dict:
    _, r = get_rule(product, rule_version)
    reasons = []
    if claim_amount <= 0:
        raise RuleError("claim amount must be positive")
    if policy_status != "ACTIVE":
        reasons.append(f"policy status is {policy_status}")
    if incident_date < effective_date or incident_date > expiry_date:
        reasons.append("incident date outside policy period")
    wait_end = effective_date + timedelta(days=r["waiting_period_days"])
    if incident_date < wait_end:
        reasons.append(f"incident within {r['waiting_period_days']}-day waiting period")
    exclusions = set(r["exclusions"]) | set(policy_exclusions or [])
    if cause in exclusions:
        reasons.append(f"cause {cause} is excluded")
    remaining = coverage_limit - previous_settled
    if remaining <= 0:
        reasons.append("coverage limit exhausted by previous settlements")
    payable = _q(max(Decimal(0), min(claim_amount - deductible, remaining)))
    if not reasons and payable == 0:
        reasons.append("claim amount does not exceed deductible")
    return {"eligible": not reasons, "reasons": reasons, "payable_amount": str(payable),
            "remaining_limit": str(_q(max(remaining, Decimal(0)))), "rule_version": rule_version}
