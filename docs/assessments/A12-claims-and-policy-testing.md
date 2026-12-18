# Assessment 12 — Claims & policy testing

**Objective:** Policy expiry, coverage boundaries, duplicate claims, concurrent approvals, payout idempotency, document authz.

## Implementation
`apps/api/tests/*, apps/engine/tests/*`

## Setup
Follow the README quick start (engine → api with migrate + seed → web), then sign in with the demo account for the relevant role.

## Design notes
See docs/TESTING_STRATEGY.md. Validation runs at the server boundary (Zod / Pydantic); errors use the `{error:{code,message,requestId}}` envelope and never expose stack traces.

## Evidence
* API / UI: docs/TEST_RESULTS.md
* Automated tests: 8 mandatory scenarios mapped in TESTING_STRATEGY.md
* Results: docs/TEST_RESULTS.md

## Status
**Verified**
