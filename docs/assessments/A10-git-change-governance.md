# Assessment 10 — Git change governance

**Objective:** Reviewed rating/eligibility changes, protected branches, migration review, issue traceability, release tags.

## Implementation
`.github/workflows/governance.yml, CODEOWNERS, PR/issue templates`

## Setup
Follow the README quick start (engine → api with migrate + seed → web), then sign in with the demo account for the relevant role.

## Design notes
See docs/GIT_GOVERNANCE.md. Validation runs at the server boundary (Zod / Pydantic); errors use the `{error:{code,message,requestId}}` envelope and never expose stack traces.

## Evidence
* API / UI: Branch-protection JSON + CLI
* Automated tests: governance workflow checks
* Results: docs/TEST_RESULTS.md

## Status
**Implemented; branch protection must be applied by repo owner**
