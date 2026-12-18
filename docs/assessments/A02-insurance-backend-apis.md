# Assessment 02 — Insurance backend APIs

**Objective:** Quotes, policy issue, renewal, endorsement, claims, evidence, assessment, appeal, settlement APIs.

## Implementation
`apps/api/src/modules/{insurance,claims,documents,finance}.ts`

## Setup
Follow the README quick start (engine → api with migrate + seed → web), then sign in with the demo account for the relevant role.

## Design notes
See docs/API_DOCUMENTATION.md. Validation runs at the server boundary (Zod / Pydantic); errors use the `{error:{code,message,requestId}}` envelope and never expose stack traces.

## Evidence
* API / UI: 58 paths in docs/api/openapi.yaml
* Automated tests: apps/api/tests/{policy,claims,documents-integrations}.test.ts
* Results: docs/TEST_RESULTS.md

## Status
**Verified (46 API tests passed)**
