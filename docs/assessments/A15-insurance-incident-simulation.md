# Assessment 15 — Insurance incident simulation

**Objective:** Duplicate settlement, incorrect premium, missing evidence, unauthorized document access, failed workflow.

## Implementation
`apps/api/scripts/incident-sim.ts`

## Setup
Follow the README quick start (engine → api with migrate + seed → web), then sign in with the demo account for the relevant role.

## Design notes
See docs/INCIDENT_RESPONSE.md. Validation runs at the server boundary (Zod / Pydantic); errors use the `{error:{code,message,requestId}}` envelope and never expose stack traces.

## Evidence
* API / UI: docs/evidence/incident-simulation.txt (12/12 PASS)
* Automated tests: regression tests per scenario
* Results: docs/TEST_RESULTS.md

## Status
**Verified**
