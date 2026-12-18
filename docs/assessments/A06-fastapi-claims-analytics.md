# Assessment 06 — FastAPI claims analytics

**Objective:** Volumes, processing time, anomaly indicators, risk reporting; no automated decisions.

## Implementation
`apps/engine/app/{analytics,db}.py, main.py`

## Setup
Follow the README quick start (engine → api with migrate + seed → web), then sign in with the demo account for the relevant role.

## Design notes
See docs/INSURANCE_DOMAIN_RULES.md, engine-openapi.json. Validation runs at the server boundary (Zod / Pydantic); errors use the `{error:{code,message,requestId}}` envelope and never expose stack traces.

## Evidence
* API / UI: /api/v1/analytics/{summary,volumes,anomalies,risk}; Reports page
* Automated tests: test_analytics_* (override + invalid filter)
* Results: docs/TEST_RESULTS.md

## Status
**Verified**
