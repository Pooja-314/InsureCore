# Insurance domain rules (engine)

Code: `apps/engine/app/rules.py` (versioned config), `app/engine.py` (calculations). All arithmetic uses `decimal.Decimal`; results are quantised to paise with `ROUND_HALF_UP`.

## Premium algorithm
```
base        = sum_insured × base_rate[product, version]
× factor(driver/applicant age band) × factor(asset age band) × factor(prior claims band)
× (1 − deductible discount for the highest threshold met)
× term_days / 365
net         = max(quantize(result), min_premium)
tax (GST)   = quantize(net × 18%)
gross       = net + tax
```
Every step is returned in `breakdown`, so it's explainable in the UI and reproducible.

## Products (rule version 2026.1)
| Product | Base rate | Min premium | Max sum insured | Waiting period | Default exclusions |
|---|---|---|---|---|---|
| MOTOR | 3.00% (2026.2: 3.20%) | ₹2,500 | ₹50 L | 0 d | DRUNK_DRIVING, RACING, WEAR_AND_TEAR |
| HEALTH | 2.50% | ₹4,000 | ₹1 Cr | 30 d | COSMETIC, PRE_EXISTING_UNDISCLOSED, SELF_INFLICTED |
| HOME | 0.20% | ₹1,500 | ₹5 Cr | 15 d | WAR, NUCLEAR, WEAR_AND_TEAR |
| TRAVEL | 0.80% | ₹500 | ₹20 L | 0 d | WAR, ADVENTURE_SPORTS |

Worked example (tested exactly): MOTOR 2026.1, SI ₹5,00,000, deductible ₹5,000, age 30, asset age 2, 0 prior claims → 15000 × 1 × 1 × 0.90 × 0.95 = **₹12,825.00 net**, GST ₹2,308.50, **gross ₹15,133.50**. The same inputs under 2026.2 give ₹13,680.00 net.

## Rule versioning
* Versions are immutable keys (`"2026.1"`). A change means a new key; the governance workflow fails a PR that removes or edits an existing version line.
* The engine defaults to the latest deployed version. The API passes the **active** version from `RatingRuleVersion` (admin-activated, audited).
* A quote stores `inputs` + `ruleVersion`; the policy carries `ruleVersion`; eligibility runs against the policy's version.

## Claim eligibility checks
Policy status must be ACTIVE · incident date within [effective, expiry] (inclusive) · incident after the waiting period · cause not in product or policy exclusions · remaining limit = sum insured − previously **completed** settlements on the policy > 0 · payable = min(claimed − deductible, remaining limit) > 0.

The output has `eligible`, `reasons[]`, `payable_amount` and `remaining_limit`. **Analytics never decide**: anomaly indicators (amount z-score outliers, early claims ≤15 days after inception, frequent claims ≤30 days apart) are labelled for human investigation only.

## Benchmark
`test_benchmark_premium_throughput`: 5,000 premium calculations, asserted < 500 µs each. Observed well under that on the build machine (whole engine suite runs in < 1 s).
