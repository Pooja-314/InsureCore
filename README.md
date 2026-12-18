# InsureCore — Digital Insurance Policy, Underwriting & Claims Platform

InsureCore is a full-stack insurance platform built on synthetic data. Customers get quotes, buy and manage policies, file claims with evidence, follow decisions, appeal them and receive settlements. Agents, underwriters, claims officers, finance officers and administrators each work in their own role-specific workspace.

> All people, IDs, policies and payments are **synthetic**. Payment, e-mail/SMS and identity verification run as **local sandbox/mock adapters**, so no real money moves and no real messages are sent.

![Claims officer review](docs/screenshots/13-claim-review.png)

## Architecture at a glance

| Service | Tech | Responsibility |
|---|---|---|
| `apps/web` | Next.js 15 App Router, React 19, TypeScript, Tailwind v4, shadcn-style components, TanStack Query, React Hook Form + Zod, Recharts | Role-based UI |
| `apps/api` | Node 22, Express 4, TypeScript, Prisma 7 (PostgreSQL), Zod, BullMQ | **Primary business API** (`/api/v1`) + background worker |
| `apps/engine` | Python 3.13, FastAPI, Pydantic, `Decimal` | Premium, eligibility (versioned rules) and claims analytics, with **read-only** DB access |
| PostgreSQL 16 | | System of record |
| Redis 7 | | BullMQ queues |
| Nginx | | Reverse proxy, security headers, rate limiting |

```mermaid
flowchart LR
  U[Browser] --> N[Nginx]
  N -->|/| W[Next.js web]
  N -->|/api/v1| A[Express API]
  A -->|premium / eligibility / analytics| E[FastAPI engine]
  A --> P[(PostgreSQL)]
  E -. read-only .-> P
  A -->|enqueue| R[(Redis)]
  R --> K[BullMQ worker]
  K --> P
  K --> X[Sandbox adapters: payment, email, SMS]
  X -. signed webhook .-> A
```

## Quick start (Docker)

```bash
git clone https://github.com/Pooja-314/InsureCore.git && cd InsureCore
cp .env.example .env          # replace every value: openssl rand -hex 32
docker compose up -d --build  # migrate job runs automatically before the API
docker compose run --rm -e NODE_ENV=development api npx tsx prisma/seed.ts   # demo data
open http://localhost:8080
```

## Quick start (local, without Docker)

Requires Node 22, Python 3.13, PostgreSQL 16 and Redis 7.

```bash
# 1. engine
cd apps/engine && pip install -r requirements-dev.txt
ENGINE_SERVICE_TOKEN=dev-engine-token DATABASE_URL=postgresql://insurecore:insurecore@localhost:5432/insurecore uvicorn app.main:app --port 8000
# 2. api (new shell)
cd apps/api && cp .env.example .env && npm ci && npx prisma generate
node prisma/wasm-migrate.mjs deploy && npx tsx prisma/seed.ts
npm run dev            # API on :4000
npm run worker         # BullMQ worker (another shell)
# 3. web (new shell)
cd apps/web && npm ci && npm run dev   # http://localhost:3000
```

## Demo accounts (development only, never reuse)

Password for every account: **`InsureCore@2026`**

| Role | Email |
|---|---|
| Policyholder | `asha.policyholder@demo.insurecore.test` (also `rohan.…`, `meera.…`) |
| Insurance agent | `vikram.agent@demo.insurecore.test` |
| Underwriter | `arjun.underwriter@demo.insurecore.test` |
| Claims officer | `kavya.claims@demo.insurecore.test` (second officer: `dev.claims@…`) |
| Finance officer | `sara.finance@demo.insurecore.test` |
| Administrator | `admin@demo.insurecore.test` |

## Tests (results from an actual run, see [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md))

| Suite | Command | Result |
|---|---|---|
| Engine (pytest) | `cd apps/engine && pytest --cov=app` | 19 passed, 89% coverage |
| API integration (Vitest + Supertest, real Postgres + engine) | `cd apps/api && npm test` | 46 passed, 82% lines |
| Web unit (Vitest + RTL) | `cd apps/web && npx vitest run` | 9 passed |
| E2E (Playwright, full stack) | `cd apps/web && npx playwright test` | 10 passed |
| Incident simulation (live stack) | `cd apps/api && npx tsx scripts/incident-sim.ts` | 12/12 checks pass |

## Documentation

* Submission PDFs: [`submission/`](submission/)
* [Assessment evidence matrix](ASSESSMENT_EVIDENCE_MATRIX.md) · [Final submission audit](FINAL_SUBMISSION_AUDIT.md) · [Demo checklist](FINAL_DEMO_CHECKLIST.md)
* [Architecture](docs/ARCHITECTURE.md) · [System design](docs/SYSTEM_DESIGN.md) · [Database](docs/DATABASE_DESIGN.md) · [Security](docs/SECURITY.md) · [API](docs/API_DOCUMENTATION.md)
* [Domain rules](docs/INSURANCE_DOMAIN_RULES.md) · [Claims workflow](docs/CLAIMS_WORKFLOW.md) · [Integrations](docs/INTEGRATIONS.md) · [Deployment](docs/DEPLOYMENT.md)
* [Per-assessment write-ups](docs/assessments/) · [Known limitations](docs/KNOWN_LIMITATIONS.md)
