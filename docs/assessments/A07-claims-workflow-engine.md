# Assessment 07 — Claims workflow engine

**Objective:** Submission, completeness, assignment, review, approve/reject, appeal, settlement, idempotent transitions.

## Implementation
`apps/api/src/modules/{workflow,claims,finance}.ts`

## Setup
Follow the README quick start (engine → api with migrate + seed → web), then sign in with the demo account for the relevant role.

## Design notes
See docs/CLAIMS_WORKFLOW.md. Validation runs at the server boundary (Zod / Pydantic); errors use the `{error:{code,message,requestId}}` envelope and never expose stack traces.

## Evidence
* API / UI: Claim detail timeline + actions
* Automated tests: claims.test.ts (14) incl. scenarios 1–5,7,8
* Results: docs/TEST_RESULTS.md

## Status
**Verified**
