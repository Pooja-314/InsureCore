# Assessment 08 — Insurance integrations

**Objective:** Payment sandbox, object storage, identity mock, email/SMS sandbox, signatures, retries.

## Implementation
`apps/api/src/integrations/index.ts, finance.ts (webhook), jobs.ts, worker.ts`

## Setup
Follow the README quick start (engine → api with migrate + seed → web), then sign in with the demo account for the relevant role.

## Design notes
See docs/INTEGRATIONS.md. Validation runs at the server boundary (Zod / Pydantic); errors use the `{error:{code,message,requestId}}` envelope and never expose stack traces.

## Evidence
* API / UI: Outbox files; settlement payment rows; webhook IntegrationEvent
* Automated tests: documents-integrations.test.ts (webhook, retry, sandbox, outage)
* Results: docs/TEST_RESULTS.md

## Status
**Verified (incl. live BullMQ worker + webhook round-trip)**
