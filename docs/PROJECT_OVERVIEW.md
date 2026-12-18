# Project overview

**Problem.** Mid-size insurers often run quoting, underwriting and claims on separate spreadsheets and email threads. Premiums can't be reproduced, claims get paid twice when someone retries, evidence ends up in shared drives, and nobody can prove who approved what.

**Solution.** InsureCore puts the whole policy and claims lifecycle on one auditable platform:
* **Explainable, reproducible pricing**: versioned rating rules in a Python `Decimal` engine; every quote stores its inputs and rule version and shows a step-by-step breakdown.
* **Controlled underwriting**: risk scores, decisions with notes, endorsements with prorated premium deltas, renewals re-rated on the active version.
* **A claims state machine with financial integrity**: ownership and eligibility checks, completeness gating on evidence, row-locked transitions, unique settlement per claim, idempotent payouts, appeals with four-eyes review.
* **Secure documents**: validated uploads, private storage, signed short-lived links, audited denials.
* **Analytics for humans**: volumes, processing time, approval ratios, workload and anomaly *indicators*, never automated decisions.

**Roles:** Policyholder, Insurance Agent, Underwriter, Claims Officer, Finance Officer, Administrator.

**Modules (A–T):** authentication & users · products · coverage · quotes · premium calculation · underwriting · policy issuance · policy management · endorsements · renewals · claims submission · evidence & documents · assessment · appeals · settlement · finance · notifications · analytics & reporting · audit trail · administrative configuration (roles/permissions matrix, products, coverage, rule-version activation, job recovery).

**Objectives:** deliver all 15 handbook assessments with working code, automated evidence and honest limitations, at zero hosting cost.
