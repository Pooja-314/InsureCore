# Assessment 05 — Python premium & eligibility engine

**Objective:** Configurable premium, deductible, coverage, date eligibility, claim calc with Decimal + rule versions.

## Implementation
`apps/engine/app/{rules,engine}.py`

## Setup
Follow the README quick start (engine → api with migrate + seed → web), then sign in with the demo account for the relevant role.

## Design notes
See docs/INSURANCE_DOMAIN_RULES.md. Validation runs at the server boundary (Zod / Pydantic); errors use the `{error:{code,message,requestId}}` envelope and never expose stack traces.

## Evidence
* API / UI: POST /api/v1/premium/calculate, /eligibility/claim; quote breakdown UI
* Automated tests: apps/engine/tests/test_engine.py (exact values, boundaries, benchmark)
* Results: docs/TEST_RESULTS.md

## Status
**Verified (19 passed, 89%)**
