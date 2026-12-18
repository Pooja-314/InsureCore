# Assessment 04 — Insurance access security

**Objective:** RBAC, record-level access, secure documents, sensitive fields, traceable approvals.

## Implementation
`src/lib/auth.ts (can, customerScope), modules/auth.ts, documents.ts, lib/crypto.ts, lib/audit.ts`

## Setup
Follow the README quick start (engine → api with migrate + seed → web), then sign in with the demo account for the relevant role.

## Design notes
See docs/SECURITY.md. Validation runs at the server boundary (Zod / Pydantic); errors use the `{error:{code,message,requestId}}` envelope and never expose stack traces.

## Evidence
* API / UI: Admin role matrix UI; masked IDs; audit UI
* Automated tests: auth.test.ts (12), documents [6]
* Results: docs/TEST_RESULTS.md

## Status
**Verified**
