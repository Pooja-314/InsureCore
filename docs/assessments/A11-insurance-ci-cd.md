# Assessment 11 — Insurance CI/CD

**Objective:** Calc tests, API tests, security scans, image builds, staging, approval-controlled release.

## Implementation
`.github/workflows/{ci,release}.yml, dependabot.yml`

## Setup
Follow the README quick start (engine → api with migrate + seed → web), then sign in with the demo account for the relevant role.

## Design notes
See docs/GIT_GOVERNANCE.md. Validation runs at the server boundary (Zod / Pydantic); errors use the `{error:{code,message,requestId}}` envelope and never expose stack traces.

## Evidence
* API / UI: Jobs: engine, api, web, e2e, docker, secrets; release → GHCR → staging → production (approval)
* Automated tests: All suites run locally with the same commands
* Results: docs/TEST_RESULTS.md

## Status
**Implemented; first GitHub run pending push**
