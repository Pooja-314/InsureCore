# Test results (actual runs, 18–19 Dec 2026, build machine: Node 22.23, Python 3.13.18, PostgreSQL 16.15, Redis 7.0.15)

| Suite | Result | Coverage |
|---|---|---|
| Engine — `pytest -q --cov=app` | **19 passed** | **89%** statements (engine.py 94%, analytics.py 93%, main.py 91%) |
| API — `vitest run --coverage` (4 files) | **46 passed** | **81.65% lines**, 80.25%+ branches, 86%+ functions |
| Web unit — `vitest run --coverage` (2 files) | **9 passed** | 46.6% of `src/lib` + `src/components` |
| E2E — Playwright (Chrome) | **10 passed** (+1 skipped: screenshot capture, opt-in) | — |
| Incident simulation (live stack + worker) | **12/12 checks PASS** | — |
| Restore drill | **PASSED** (row counts equal, audit trigger present) | — |

Static checks: `eslint` (api) 0 problems · `tsc --noEmit` (api, web) clean · `next lint` 0 warnings · `ruff` all checks passed · `next build` success · `prisma validate` OK · OpenAPI specs (api + engine) validated with `openapi-spec-validator`.

Security scans (`docs/evidence/`): `npm audit --omit=dev` api **0 vulnerabilities**, web **0 vulnerabilities**, `pip-audit` engine **no known vulnerabilities**, after the upgrades listed in SECURITY.md.

## API suite breakdown
* `auth.test.ts` — 12 (login, generic errors, lockout, refresh rotation and reuse revocation, logout, tampered tokens, RBAC per role, record scope, agent book, field masking, admin permission guard, audit immutability)
* `policy.test.ts` — 6 (quote→UW→issue once under concurrency, reproducible premium, invalid input/engine rejection, endorsement delta + optimistic lock, renewal window + successor, expiry job)
* `claims.test.ts` — 14 (multi-status regression, happy path with exact event sequence, ownership, validation, mandatory scenarios 1–5, 7, 8, evidence/assignee guards, appeal four-eyes)
* `documents-integrations.test.ts` — 14 (scenario 6, signed URLs, MIME spoofing, size, path traversal names, MOCK identity + retention, webhook signature/staleness/dedupe/reconciliation, retry policy, sandbox idempotency, engine outage, request ids, job recovery)

## Not executed in the authoring environment (honest status)
* **Docker image builds / `docker compose up`**: Docker Hub was unreachable from the build sandbox (registry blocked by network policy). `docker compose config` validated; images build in the CI `docker` job on GitHub.
* **GitHub Actions**: the workflows are committed but have not run yet; they run on the first push.
* **Public tunnel**: not started from the sandbox; procedure in DEPLOYMENT.md.

## CI remediation run (19 Dec 2026)
* First GitHub run on main (50437594221): engine, API, web, E2E, Docker build ✅; Secret scan ❌ (gitleaks-action built `root^..head`; root commit has no parent → "partial scan, 0 bytes").
* Local after fixes: API 46/46 on 3 consecutive runs (flaky signed-URL test fixed), engine 19/19, web 9/9, eslint/tsc/ruff/next lint clean; gitleaks full history (20 commits) no leaks, with a negative control (planted token) correctly failing; npm audit api/web 0, pip-audit 0.
