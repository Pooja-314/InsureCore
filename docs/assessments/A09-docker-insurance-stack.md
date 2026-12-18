# Assessment 09 — Docker insurance stack

**Objective:** Containerize API, analytics, document worker, Postgres, Redis, frontend with health checks + secure config.

## Implementation
`docker-compose.yml, apps/*/Dockerfile, infra/nginx/nginx.conf, .env.example`

## Setup
Follow the README quick start (engine → api with migrate + seed → web), then sign in with the demo account for the relevant role.

## Design notes
See docs/DEPLOYMENT.md. Validation runs at the server boundary (Zod / Pydantic); errors use the `{error:{code,message,requestId}}` envelope and never expose stack traces.

## Evidence
* API / UI: healthchecks, internal data network, non-root images
* Automated tests: CI job `docker` (compose build)
* Results: docs/TEST_RESULTS.md

## Status
**Partial: compose validated; image build not run in sandbox (Docker Hub blocked) — runs in CI**
