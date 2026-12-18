"""Claims analytics over rows read from PostgreSQL (read-only). Indicators only: no decisions."""
from collections import Counter, defaultdict
from decimal import Decimal
from statistics import mean, pstdev

OPEN = {"SUBMITTED", "DOCUMENTS_REQUIRED", "UNDER_REVIEW", "ASSESSMENT_IN_PROGRESS", "APPEALED",
        "APPROVED", "SETTLEMENT_PENDING", "SETTLEMENT_PROCESSING"}


def summarize(rows: list[dict]) -> dict:
    by_status = Counter(r["status"] for r in rows)
    by_product = Counter(r["product"] for r in rows)
    decided = [r for r in rows if r["decided_at"] and r["submitted_at"]]
    hours = [(r["decided_at"] - r["submitted_at"]).total_seconds() / 3600 for r in decided]
    approved_states = {"APPROVED", "SETTLEMENT_PENDING", "SETTLEMENT_PROCESSING", "SETTLED", "CLOSED"}
    approved = sum(1 for r in rows if r["status"] in approved_states and r["approved_amount"] is not None)
    rejected = by_status.get("REJECTED", 0)
    settled = sum((Decimal(r["settled_amount"]) for r in rows if r["settled_amount"] is not None), Decimal(0))
    workload = Counter(r["assignee"] for r in rows if r["status"] in OPEN and r["assignee"])
    return {
        "total_claims": len(rows),
        "by_status": dict(by_status),
        "by_product": dict(by_product),
        "avg_processing_hours": round(mean(hours), 2) if hours else None,
        "approval_ratio": round(approved / (approved + rejected), 4) if approved + rejected else None,
        "rejection_ratio": round(rejected / (approved + rejected), 4) if approved + rejected else None,
        "settlement_total": str(settled),
        "outstanding_claims": sum(by_status.get(s, 0) for s in OPEN),
        "workload": dict(workload),
    }


def volumes(rows: list[dict]) -> list[dict]:
    per_day = Counter(r["submitted_at"].date().isoformat() for r in rows if r["submitted_at"])
    return [{"date": d, "count": c} for d, c in sorted(per_day.items())]


def anomalies(rows: list[dict], z_threshold: float = 2.5) -> list[dict]:
    """Flags for human investigation. Never changes claim state."""
    flags = []
    amounts = defaultdict(list)
    for r in rows:
        amounts[r["product"]].append(float(r["claimed_amount"]))
    stats = {p: (mean(a), pstdev(a)) for p, a in amounts.items() if len(a) >= 3}
    per_policy = defaultdict(list)
    for r in rows:
        per_policy[r["policy_id"]].append(r)
        mu, sd = stats.get(r["product"], (0, 0))
        if sd and (float(r["claimed_amount"]) - mu) / sd > z_threshold:
            flags.append({"claim_id": r["id"], "indicator": "AMOUNT_OUTLIER", "detail": f"amount z-score > {z_threshold} for {r['product']}"})
        if r["incident_date"] and r["policy_start"] and (r["incident_date"] - r["policy_start"]).days <= 15:
            flags.append({"claim_id": r["id"], "indicator": "EARLY_CLAIM", "detail": "incident within 15 days of policy start"})
    for claims in per_policy.values():
        dates = sorted(c["incident_date"] for c in claims if c["incident_date"])
        if any((b - a).days <= 30 for a, b in zip(dates, dates[1:], strict=False)):
            for c in claims:
                flags.append({"claim_id": c["id"], "indicator": "FREQUENT_CLAIMS", "detail": "multiple claims on one policy within 30 days"})
    return flags


def risk_report(rows: list[dict]) -> list[dict]:
    out = []
    for product in sorted({r["product"] for r in rows}):
        pr = [r for r in rows if r["product"] == product]
        claimed = sum((Decimal(r["claimed_amount"]) for r in pr), Decimal(0))
        settled = sum((Decimal(r["settled_amount"]) for r in pr if r["settled_amount"] is not None), Decimal(0))
        out.append({"product": product, "claims": len(pr), "claimed_total": str(claimed), "settled_total": str(settled),
                    "flagged": len({f["claim_id"] for f in anomalies(pr)})})
    return out
