# Assessment 14 — Insurance deployment

**Objective:** HTTPS, secure document storage, restricted DB access, encrypted backups, audit monitoring, restore drills.

## Implementation
`infra/scripts/{backup,restore-drill}.sh, compose internal network, nginx headers`

## Setup
Follow the README quick start (engine → api with migrate + seed → web), then sign in with the demo account for the relevant role.

## Design notes
See docs/DEPLOYMENT.md, docs/BACKUP_AND_RESTORE.md. Validation runs at the server boundary (Zod / Pydantic); errors use the `{error:{code,message,requestId}}` envelope and never expose stack traces.

## Evidence
* API / UI: Restore drill output docs/evidence/restore-drill.txt
* Automated tests: restore drill executed (PASSED)
* Results: docs/TEST_RESULTS.md

## Status
**Verified locally; public URL = temporary Cloudflare Quick Tunnel (not run from sandbox)**
