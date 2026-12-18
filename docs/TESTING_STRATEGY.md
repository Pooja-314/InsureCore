# Testing strategy

| Layer | Tooling | Runs against | Location |
|---|---|---|---|
| Calculation unit + API (engine) | pytest, FastAPI TestClient (HTTPX), pytest-cov | in-process; analytics via dependency override | `apps/engine/tests` |
| API integration | Vitest + Supertest | **real PostgreSQL** (fresh schema + seed per run), **real engine**, inline queue | `apps/api/tests` |
| Frontend unit | Vitest + React Testing Library + user-event (jsdom) | mocked `fetch` | `apps/web/tests/unit` |
| End-to-end | Playwright | full running stack (web + api + engine + Postgres + Redis) | `apps/web/tests/e2e` |
| Failure/incident | `scripts/incident-sim.ts` | running stack incl. BullMQ worker | `apps/api/scripts` |
| Security | npm audit, pip-audit, gitleaks/detect-secrets | CI + local | `.github/workflows/ci.yml` |

## Mandatory scenarios → tests
| # | Scenario | Test |
|---|---|---|
| 1 | Expired policy cannot generate an eligible claim | `claims.test.ts` "[1] …", `test_expired_policy_not_eligible` |
| 2 | Claim outside coverage cannot be approved | "[2] …" (`NOT_COVERED`), `test_exclusion_and_waiting_period_and_deductible` |
| 3 | Duplicate claim submissions rejected/deduplicated | "[3] …" (sequential, 3 concurrent, idempotency replay) |
| 4 | Concurrent approvals → single decision | "[4] …" (5 parallel) |
| 5 | Retried payouts → no duplicate settlement | "[5] …" (key replay, second key, worker redelivery) |
| 6 | Unauthorized users cannot access claim documents | "[6] …" + signed-URL tamper/expiry |
| 7 | Failed payment never marks settlement completed | "[7] …" |
| 8 | Invalid workflow transitions rejected | "[8] …" |

Other categories covered: authentication (login, lockout, refresh rotation, reuse detection, logout), authorization (RBAC per role, record scope, masking, admin lock-out guard), policy lifecycle (quote → underwrite → issue once, endorsement, renewal, expiry job), premium correctness (exact values, versions, Decimal), coverage boundaries (inclusive date edges, limit exhaustion, deductible), invalid inputs, failed integrations (engine outage → 503, webhook signature, provider decline), retry behaviour (bounded backoff), workflow recovery (admin job retry, appeal reopen).

## Principles
No assertion is weakened to make a test pass. The two first-run API failures were test-input bugs (reasons shorter than the validated minimum) and were fixed in the tests, not the validators. Every incident scenario has a regression test.

## Defects found and regression-tested during the build
| Defect | Found by | Fix | Regression test |
|---|---|---|---|
| Claims-officer dashboard queue returned `400 VALIDATION_ERROR`: multi-status filter exceeded a 40-char limit | reviewing the generated screenshots | status param now validated as `STATUS(,STATUS){0,11}` | `claims.test.ts` "regression: multi-status queue filter…" |
| Analytics SQL used wrong table names (`claims` vs `"Claim"`) | live smoke test | query rewritten for the Prisma schema | `test_analytics_api_with_override…` + live `/analytics/*` checks |
| Vulnerable deps (Starlette, Zod 3, PostCSS, Effect) | pip-audit / npm audit | upgraded / overridden | audits in CI |
