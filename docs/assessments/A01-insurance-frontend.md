# Assessment 01 — Insurance frontend

**Objective:** Policyholder portal, agent quote workflow, underwriter dashboard, claims review, document upload, admin reporting.

## Implementation
`apps/web/src/app/(app)/* (dashboard, quotes, policies, claims, underwriting, appeals, settlements, reports, admin/*), components/{data-table,ui,upload,shell}.tsx`

## Setup
Follow the README quick start (engine → api with migrate + seed → web), then sign in with the demo account for the relevant role.

## Design notes
See docs/ARCHITECTURE.md, README. Validation runs at the server boundary (Zod / Pydantic); errors use the `{error:{code,message,requestId}}` envelope and never expose stack traces.

## Evidence
* API / UI: Screenshots docs/screenshots/01–21; role dashboards from /api/v1/dashboard
* Automated tests: apps/web/tests/unit/* (9), tests/e2e/workflows.spec.ts (10)
* Results: docs/TEST_RESULTS.md

## Status
**Verified (unit + E2E passed)**
