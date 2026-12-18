---
title: InsureCore
subtitle: Project Overview & Demonstration Guide
---

# 1. Executive summary

InsureCore is an enterprise-style digital insurance platform for **policy, underwriting and claims management**. It covers the full lifecycle: a customer gets a quote, an underwriter approves it, a policy is issued and later endorsed or renewed, a claim is filed with evidence, then assessed, decided, appealed if needed, and settled.

It runs as three services: a **Next.js** frontend, an **Express/TypeScript** business API with a **BullMQ** worker, and a **Python FastAPI** engine for premiums, eligibility and claims analytics. **PostgreSQL** is the single system of record and **Redis** backs the job queue.

Its focus is **financial and access integrity**. Premiums are computed with `Decimal` under immutable, versioned rules and can be reproduced later. Claims follow a row-locked state machine. Settlements and payouts are unique and idempotent. Documents live in private storage behind short-lived signed links, and every decision lands in an append-only audit trail.

| Metric (actual runs) | Result |
|---|---|
| Automated tests | 19 engine · 46 API integration · 9 web unit · 10 Playwright E2E, **all passing** |
| Coverage | Engine 89% · API 82% lines |
| Incident simulation | 12/12 checks pass on the live stack |
| Dependency audits | 0 known vulnerabilities (npm api/web, pip-audit) |
| Restore drill | Encrypted backup restored; row counts and audit trigger verified |

All data is synthetic. Payment, e-mail and SMS run against local sandboxes and identity verification is a clearly-labelled mock, so no real money moves.

# 2. Project overview and objectives

**Objectives**

1. Implement all 15 assessments of the InsureCore handbook with working, tested code.
2. Enforce every business rule and permission **server-side**, backed by database constraints.
3. Make pricing **explainable and reproducible** and claims processing **safe under retries and concurrency**.
4. Provide role-specific, accessible, responsive dashboards built on live API data.
5. Operate at **₹0** cost with honest documentation of limitations.

# 3. Business problem and proposed solution

| Problem in typical insurance operations | InsureCore solution |
|---|---|
| Premiums can't be explained or reproduced after rule changes | Versioned, immutable rules; each quote stores inputs + rule version + step-by-step breakdown |
| Duplicate claims and double payouts when users retry | Dedupe keys, idempotency keys, row locks, UNIQUE settlement per claim, idempotent payout worker |
| Evidence scattered across e-mail and shared drives | Validated uploads to private storage; signed 5-minute download links; audited access |
| Who approved what is unclear | Append-only audit log (DB trigger) with actor, role, request id and IP |
| Customer data over-exposed to staff | RBAC + record-level scope; national IDs encrypted and masked; phone masked for back office |
| Analytics drive unfair automated rejections | Anomaly *indicators* for human investigation only |

# 4. Functional scope

In scope: products and coverage configuration, rating-rule activation, customers, quotes, underwriting decisions, policy issuance and management, endorsements, renewals, policy expiry, claims submission, evidence and documents, completeness checks, assignment, assessment, approval/rejection, appeals, settlements and payouts, reconciliation and financial reports, notifications (in-app + sandbox e-mail), analytics and reporting, audit trail, user/role/permission administration, background job recovery.

Out of scope: real payment rails, real KYC providers, antivirus scanning, multi-currency, multi-tenancy.

# 5. User roles and permissions

| Role | Key permissions | Record scope |
|---|---|---|
| Policyholder | quote:create/read, policy:issue/read, endorsement/renewal:request, claim:submit/read, appeal:file, document:upload/read | own customer record only |
| Insurance agent | the above (except appeal) + customer:manage | customers in own book |
| Underwriter | quote:decide, endorsement:decide, renewal:decide, analytics:read | all |
| Claims officer | claim:assign/assess/decide, appeal:decide, document:delete | all; assess/decide only when assigned |
| Finance officer | settlement:read/process, analytics:read | all settlements |
| Administrator | user:manage, audit:read, product:manage, analytics:read (+ read access) | all |

The role-to-permission matrix lives in the database and is editable by administrators. Changes are audited, and the admin role can't remove its own `user:manage` permission.

# 6. Major application modules

Authentication & user management · Insurance products · Coverage configuration · Quote generation · Premium calculation · Underwriting · Policy issuance · Policy management · Endorsements · Renewals · Claims submission · Evidence & documents · Claims assessment · Appeals · Settlement · Finance management · Notifications · Analytics & reporting · Audit trail · Administrative configuration.

# 7. Technology stack

| Layer | Technologies |
|---|---|
| Frontend | Next.js 15 App Router, React 19, TypeScript, Tailwind CSS v4, shadcn-style components, TanStack Query, React Hook Form, Zod 4, Recharts, lucide icons |
| Business API | Node.js 22, Express 4, TypeScript, Prisma 7 (Rust-free client + PostgreSQL adapter), Zod, bcrypt, JWT, helmet, express-rate-limit, multer, pino |
| Processing service | Python 3.13, FastAPI, Pydantic 2, `decimal`, psycopg 3, pytest, HTTPX |
| Data & jobs | PostgreSQL 16, Redis 7, BullMQ |
| Infrastructure | Docker, Docker Compose, Nginx, GitHub Actions, Cloudflare Quick Tunnel (demo) |
| Testing | pytest, Vitest, Supertest, React Testing Library, Playwright |

# 8. Application features (actual screenshots)

All screenshots were captured by an automated Playwright run against the running application with seeded synthetic data.

![Sign-in with development-only demo accounts](../../docs/screenshots/01-login.png)

![Policyholder dashboard: active and expiring policies, premium, claims needing documents](../../docs/screenshots/02-policyholder-dashboard.png)

![Policy detail: schedule, masked national ID, coverages, insured parties, endorsements, renewals](../../docs/screenshots/04-policy-detail.png)

![Claim submission form with client-side validation (re-validated by the API)](../../docs/screenshots/05-new-claim-form.png)

![Agent dashboard: customers, applications, renewals due, commission](../../docs/screenshots/06-agent-dashboard.png)

![Agent customer book with encrypted and masked national IDs](../../docs/screenshots/07-customers.png)

![Explainable premium breakdown with rule version](../../docs/screenshots/08-quote-breakdown.png)

![Underwriter dashboard with decision history](../../docs/screenshots/09-underwriter-dashboard.png)

![Underwriting workbench: applications, endorsements, renewals](../../docs/screenshots/10-underwriting-workbench.png)

![Claims officer dashboard and queue](../../docs/screenshots/11-claims-officer-dashboard.png)

![Claim review: details, engine eligibility check, evidence, workflow history](../../docs/screenshots/13-claim-review.png)

![Claims analytics from the FastAPI service](../../docs/screenshots/15-analytics.png)

![Finance: settlements, reconciliation and sandbox payouts](../../docs/screenshots/16-settlements.png)

![Administrator: platform metrics](../../docs/screenshots/17-admin-dashboard.png)

![Administrator: users and the role-permission matrix](../../docs/screenshots/18-admin-users-roles.png)

![Administrator: products, coverages and rating rule versions](../../docs/screenshots/19-admin-products-rules.png)

![Administrator: append-only audit trail and background jobs](../../docs/screenshots/20-admin-audit-jobs.png)

![Dark theme](../../docs/screenshots/21-dark-mode.png)

# 9. Important end-to-end workflows

**Quote to policy.** Agent creates a quote → the API calls the engine with the active rule version → the quote is stored with inputs, rule version and breakdown → the agent submits it → the underwriter approves with a note (risk score recorded) → the agent issues the policy. Issuance is a conditional update plus a UNIQUE `quoteId`, so concurrent issue clicks produce exactly one policy.

**Claim to settlement.**

```mermaid
flowchart TB
  A[Submit claim] -->|ownership + eligibility pre-check| B[Documents required]
  B -->|evidence uploaded| C[Submitted]
  C -->|assign| D[Under review]
  D -->|assessment: re-run eligibility| E[Assessment in progress]
  E -->|approve ≤ payable| F[Approved → Settlement pending]
  E -->|reject| G[Rejected]
  G -->|appeal ≤30d, once| H[Appealed]
  H -->|upheld by another officer| D
  F -->|finance: Idempotency-Key| I[Processing]
  I -->|sandbox payout ok| J[Settled → Closed]
  I -->|declined| F
```

**Endorsement.** Policyholder requests a sum-insured change → the engine prices old vs new for the remaining term → the underwriter approves → the policy updates under an optimistic `version` lock.

**Renewal.** Allowed from 60 days before to 30 days after expiry, re-rated on the active version with an updated claims history. Approval creates the successor policy, and `renewedFromId` is UNIQUE.

# 10. Architecture overview

```mermaid
flowchart TB
  U[Browser] --> N[Nginx]
  N -->|/| W[Next.js web]
  N -->|/api/v1| A[Express API]
  A -->|premium / eligibility / analytics| E[FastAPI engine]
  A --> P[(PostgreSQL)]
  E -. read-only .-> P
  A -->|enqueue| R[(Redis)]
  R --> K[BullMQ worker]
  K --> P
  K --> X[Sandbox: payment, email, SMS]
  X -. signed webhook .-> A
```

Express is the primary business API and the only writer of business records. FastAPI is a separately bounded processing service: it computes values the API persists and reads claims for analytics in read-only transactions.

# 11. Database overview

26 normalized tables: identity and access (Role, Permission, RolePermission, User, RefreshToken), parties (Customer, InsuredParty), catalogue (Product, Coverage, RatingRuleVersion), policy lifecycle (Quote, Policy, Endorsement, Renewal), claims (Claim, ClaimEvent, Document, Assessment, Appeal), money (Settlement, Payment), and operations (Notification, JobRecord, AuditLog, IntegrationEvent, IdempotencyRecord).

Integrity is enforced in the database through foreign keys, UNIQUE keys for dedupe and idempotency, CHECK constraints on money and dates, and a trigger that blocks UPDATE/DELETE on AuditLog.

# 12. API overview

58 REST endpoints under `/api/v1`, documented in OpenAPI 3.1 (`docs/api/openapi.yaml`, validated). They share a uniform envelope (`{data, meta}` / `{error:{code,message,requestId}}`), pagination, filtering, sorting, request IDs, `Idempotency-Key` on money and creation endpoints, and a signed payment webhook. The engine exposes its own OpenAPI at `/docs`.

| Area | Endpoints |
|---|---|
| Auth | login, refresh (rotation), logout, me, sessions |
| Insurance | products, coverages, rule-version activation, customers, quotes (+submit, decision, issue), policies, endorsements, renewals |
| Claims | claims (+assign, request-documents, assessment, decision, appeals, close), appeals decisions |
| Documents | upload (claim/policy), signed URL, signed download, retention delete |
| Finance | settlements, process payout, reconciliation, report, payment webhook |
| Platform | dashboard, notifications, analytics proxy, admin users/roles/audit/jobs |

# 13. Installation and execution

**Docker (recommended)**

```bash
git clone https://github.com/Pooja-314/InsureCore.git && cd InsureCore
cp .env.example .env            # replace every value (openssl rand -hex 32)
docker compose up -d --build    # migrate job runs before the API
docker compose run --rm -e NODE_ENV=development api npx tsx prisma/seed.ts
# open http://localhost:8080
```

**Native (what was executed for this submission)**

```bash
cd apps/engine && pip install -r requirements-dev.txt && uvicorn app.main:app --port 8000
cd apps/api && cp .env.example .env && npm ci && npx prisma generate
node prisma/wasm-migrate.mjs deploy && npx tsx prisma/seed.ts && npm run dev
npm run worker                       # second shell
cd apps/web && npm ci && npm run dev # http://localhost:3000
```

**Tests:** `pytest` (engine), `npm test` (api), `npx vitest run` and `npx playwright test` (web), `npx tsx scripts/incident-sim.ts` (live incidents).

# 14. Demo credentials and role-based demonstration

Development-only accounts. The password for all of them is **InsureCore@2026**. The seed refuses to run in production.

| Role | Email | What to demonstrate |
|---|---|---|
| Policyholder | asha.policyholder@demo.insurecore.test | dashboard, policy detail, file a claim, upload evidence, appeal a rejected claim |
| Agent | vikram.agent@demo.insurecore.test | customer book, new quote with breakdown, submit, issue approved quote |
| Underwriter | arjun.underwriter@demo.insurecore.test | approve or reject applications, endorsements, renewals |
| Claims officer | kavya.claims@demo.insurecore.test | queue, assign, assess, approve; a second approval returns 409 |
| Claims officer 2 | dev.claims@demo.insurecore.test | decide the pending appeal (four-eyes) |
| Finance officer | sara.finance@demo.insurecore.test | process a payout, retry the failed `.13` payout, reconciliation |
| Administrator | admin@demo.insurecore.test | users, role matrix, rule-version activation, audit, job retry |

The seed covers every claim state, a missing-evidence claim, approved, rejected and appealed claims, completed, pending and failed settlements, active, expiring and expired policies, pending renewals and endorsements, and a failed background job.

# 15. Deployment information

No permanent hosting provider satisfied the strict ₹0 / no-card requirement for this seven-service stack. Fly.io, Koyeb and Oracle now require a card, and Render was excluded by project constraints. So the stack runs with Docker Compose on any machine, and a **Cloudflare Quick Tunnel** (`cloudflared tunnel --url http://localhost:8080`) provides a temporary HTTPS URL with no account. Per Cloudflare's documentation, quick tunnels are for testing only: they have no uptime guarantee and the URL changes on every restart. They are **not** permanent production hosting.

Postgres and Redis run on an internal network with no published ports, documents sit on a private volume, and encrypted backups have a passing restore drill.

# 16. Limitations and future enhancements

**Limitations (honest):** container images weren't built in the authoring sandbox because Docker Hub was blocked (CI builds them). The repository wasn't pushed from the build session because there was no write access, so it was delivered as a zip with full history. Payment, e-mail and SMS are sandboxes, identity verification is a mock, and there's no antivirus scanning. The rate-limit store is in-memory per instance, and the agent commission is a flat demo rate.

**Future enhancements:** real payment and KYC providers behind the existing adapters; S3-compatible storage with malware scanning; a Redis rate-limit store and horizontal scaling; OpenTelemetry tracing and Prometheus metrics; customer self-service payments and premium instalments; reinsurance and fraud case management; a multi-language UI.
