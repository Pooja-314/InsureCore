# Assessment 13 — Insurance API documentation

**Objective:** Quote, policy, endorsement, claim, assessment, appeal, settlement, webhook contracts.

## Implementation
`docs/api/openapi.yaml (validated), docs/api/engine-openapi.json, build_openapi.py`

## Setup
Follow the README quick start (engine → api with migrate + seed → web), then sign in with the demo account for the relevant role.

## Design notes
See docs/API_DOCUMENTATION.md. Validation runs at the server boundary (Zod / Pydantic); errors use the `{error:{code,message,requestId}}` envelope and never expose stack traces.

## Evidence
* API / UI: Swagger UI for engine at :8000/docs
* Automated tests: openapi-spec-validator run
* Results: docs/TEST_RESULTS.md

## Status
**Verified**
