"""Versioned rating and eligibility rules.

Rule versions are immutable: a new behaviour means a new version key, never an edit.
Changes to this file require CODEOWNERS review (see docs/GIT_GOVERNANCE.md).
"""
from decimal import Decimal as D

RULES: dict[str, dict[str, dict]] = {
    "MOTOR": {
        "2026.1": {
            "base_rate": D("0.0300"),  # of sum insured, annual
            "min_premium": D("2500.00"),
            "tax_rate": D("0.18"),
            "factors": {
                "driver_age": [(0, 24, D("1.35")), (25, 60, D("1.00")), (61, 120, D("1.20"))],
                "asset_age": [(0, 3, D("1.00")), (4, 8, D("1.10")), (9, 99, D("1.25"))],
                "prior_claims": [(0, 0, D("0.90")), (1, 1, D("1.10")), (2, 99, D("1.40"))],
            },
            "deductible_discount": [(D("0"), D("0")), (D("5000"), D("0.05")), (D("10000"), D("0.10"))],
            "max_sum_insured": D("5000000"),
            "waiting_period_days": 0,
            "exclusions": ["DRUNK_DRIVING", "RACING", "WEAR_AND_TEAR"],
        },
    },
    "HEALTH": {
        "2026.1": {
            "base_rate": D("0.0250"),
            "min_premium": D("4000.00"),
            "tax_rate": D("0.18"),
            "factors": {
                "driver_age": [(0, 35, D("1.00")), (36, 50, D("1.40")), (51, 65, D("2.10")), (66, 120, D("3.00"))],
                "asset_age": [(0, 999, D("1.00"))],
                "prior_claims": [(0, 0, D("0.95")), (1, 2, D("1.15")), (3, 99, D("1.50"))],
            },
            "deductible_discount": [(D("0"), D("0")), (D("10000"), D("0.08")), (D("25000"), D("0.15"))],
            "max_sum_insured": D("10000000"),
            "waiting_period_days": 30,
            "exclusions": ["COSMETIC", "PRE_EXISTING_UNDISCLOSED", "SELF_INFLICTED"],
        },
    },
    "HOME": {
        "2026.1": {
            "base_rate": D("0.0020"),
            "min_premium": D("1500.00"),
            "tax_rate": D("0.18"),
            "factors": {
                "driver_age": [(0, 120, D("1.00"))],
                "asset_age": [(0, 10, D("1.00")), (11, 30, D("1.15")), (31, 999, D("1.35"))],
                "prior_claims": [(0, 0, D("0.95")), (1, 99, D("1.20"))],
            },
            "deductible_discount": [(D("0"), D("0")), (D("10000"), D("0.05")), (D("50000"), D("0.12"))],
            "max_sum_insured": D("50000000"),
            "waiting_period_days": 15,
            "exclusions": ["WAR", "NUCLEAR", "WEAR_AND_TEAR"],
        },
    },
    "TRAVEL": {
        "2026.1": {
            "base_rate": D("0.0080"),
            "min_premium": D("500.00"),
            "tax_rate": D("0.18"),
            "factors": {
                "driver_age": [(0, 60, D("1.00")), (61, 120, D("1.60"))],
                "asset_age": [(0, 999, D("1.00"))],
                "prior_claims": [(0, 0, D("1.00")), (1, 99, D("1.10"))],
            },
            "deductible_discount": [(D("0"), D("0")), (D("2500"), D("0.05"))],
            "max_sum_insured": D("2000000"),
            "waiting_period_days": 0,
            "exclusions": ["WAR", "ADVENTURE_SPORTS"],
        },
    },
}

# v2026.2 of MOTOR exists to prove reproducibility: old quotes keep using 2026.1.
RULES["MOTOR"]["2026.2"] = {**RULES["MOTOR"]["2026.1"], "base_rate": D("0.0320")}

LATEST = {p: max(v.keys()) for p, v in RULES.items()}
