# Assessment 03 — Insurance database

**Objective:** Products, coverage, policies, premiums, insured parties, claims, documents, decisions, payments, immutable audit.

## Implementation
`apps/api/prisma/schema.prisma (26 tables), migrations/…_init (CHECKs + audit trigger)`

## Setup
Follow the README quick start (engine → api with migrate + seed → web), then sign in with the demo account for the relevant role.

## Design notes
See docs/DATABASE_DESIGN.md. Validation runs at the server boundary (Zod / Pydantic); errors use the `{error:{code,message,requestId}}` envelope and never expose stack traces.

## Evidence
* API / UI: ER diagram docs/DATABASE_DESIGN.md
* Automated tests: auth.test.ts audit immutability; uniqueness/concurrency tests
* Results: docs/TEST_RESULTS.md

## Status
**Verified (migration applied; trigger tested + survives restore)**
