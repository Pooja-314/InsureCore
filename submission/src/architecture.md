---
title: InsureCore
subtitle: Software Architecture & System Design
---

# 1. Architecture overview

InsureCore is a modular, service-oriented system with three deployable applications and two stateful backing services:

| Component | Responsibility | Owns data? |
|---|---|---|
| **web** (Next.js 15) | Role-specific UI, client-side validation for fast feedback | No |
| **api** (Express 4 + TypeScript) | Primary business API `/api/v1`: authentication, authorization, all business workflows, persistence | **Yes, sole writer** |
| **worker** (same codebase as api) | BullMQ jobs: payouts, notifications, daily policy expiry | Writes through the same domain functions |
| **engine** (FastAPI) | Premium and eligibility calculations; claims analytics (read-only) | No |
| **PostgreSQL 16** | System of record | — |
| **Redis 7** | Durable job queues | Transient |

# 2. Architectural principles and design decisions

1. **Single writer per record.** Only the API and worker write business data, and the engine never does. This avoids duplicated authoritative state across services.
2. **Defence in depth for integrity.** Each business invariant is enforced twice: in application logic and by a database guarantee (UNIQUE key, CHECK constraint, row lock or trigger).
3. **Server-side authorization only.** The UI hides actions purely for usability. Every route declares a permission, and every query is scoped to the caller's records.
4. **Exact money.** `Decimal` in the engine, `NUMERIC(14,2)` in Postgres, strings on the wire.
5. **Immutability where it matters.** Rule versions, applied migrations and audit rows are never edited.
6. **Retry-safety by construction.** Deterministic keys (dedupe, idempotency, job ids, webhook event ids) make repeating any operation harmless.
7. **Honest integrations.** Each external dependency sits behind an adapter that is clearly labelled real, sandbox or mock.

| Decision | Rationale |
|---|---|
| Express as primary API, FastAPI as bounded engine | Matches the handbook; keeps money/workflow transactions in one place, numeric/analytic work in Python |
| Prisma 7 Rust-free client; WASM schema engine for migrations | Reproducible deploys with no native binary downloads; native CLI still used in CI for drift checks |
| Pessimistic locks for claims and settlements | Low contention, critical correctness, simple to reason about |
| Optimistic `version` for policy endorsements | Rare conflicts; clear "retry" message |
| JWT in memory + rotating refresh cookie | No ambient credential on API calls (CSRF-resistant); theft detection via refresh-token reuse |
| BullMQ + JobRecord table | Durable retries plus admin visibility and controlled recovery |

# 3. High-Level Design (HLD)

```mermaid
flowchart TB
  subgraph Client
    B[Browser]
  end
  subgraph Edge
    CF[Cloudflare edge HTTPS] --> NG[Nginx: headers, rate limit, routing]
  end
  subgraph AppNet["app network"]
    WEB[web: Next.js]
    API[api: Express /api/v1]
    WRK[worker: BullMQ]
    ENG[engine: FastAPI]
  end
  subgraph DataNet["data network (internal, no published ports)"]
    PG[(PostgreSQL)]
    RD[(Redis)]
    VOL[(private documents volume)]
  end
  B --> CF
  NG -->|/| WEB
  NG -->|/api| API
  API --> PG & RD & ENG & VOL
  WRK --> PG & RD & VOL
  ENG -. read-only .-> PG
```

# 4. Low-Level Design (LLD)

**API request pipeline**

```mermaid
flowchart LR
  subgraph S1["1 · Edge middleware"]
    direction TB
    R[Request] --> ID[request-id] --> L[pino-http logging] --> H[helmet + CORS] --> RL[rate limit]
  end
  subgraph S2["2 · Access control"]
    direction TB
    AN[authenticate JWT] --> P["can(permission)"] --> Z[Zod validation] --> S[customerScope]
  end
  subgraph S3["3 · Execution"]
    direction TB
    I[idempotency] --> M[module handler] --> T["transaction: lock, transition, audit"] --> Q[enqueue side effects] --> OUT[JSON envelope]
    M -. throws .-> E[errorHandler: safe error envelope]
  end
  S1 --> S2 --> S3
```

**Core domain functions**

| Function | File | Contract |
|---|---|---|
| `transition(tx, claimId, to, actor, note, data)` | `modules/workflow.ts` | locks the claim row, validates against `TRANSITIONS`, updates status + version, inserts ClaimEvent |
| `evaluateClaim(claim)` | `modules/workflow.ts` | gathers policy + completed settlements, calls the engine's eligibility endpoint |
| `idempotent(scope, required)` | `lib/idempotency.ts` | replays a stored 2xx for the same (scope, user, key); 422 if the body differs |
| `executePayout(settlementId)` | `modules/finance.ts` | no-op unless PROCESSING; provider call keyed by `settlement.idempotencyKey` |
| `finalizeSettlement(id, ok, ref, err)` | `modules/finance.ts` | conditional `PROCESSING → COMPLETED/FAILED`, payment row, claim transition, notification |
| `calculate_premium(...)` | `engine/app/engine.py` | Decimal pipeline with per-step breakdown |
| `check_claim_eligibility(...)` | `engine/app/engine.py` | status, dates, waiting period, exclusions, limit, payable |

# 5. Component architecture

```mermaid
flowchart TB
  subgraph web
    PG1[App Router pages] --> C1[DataTable / UI kit / Upload]
    PG1 --> H1[useAction hook] --> AC[api client: single-flight refresh]
    AU[AuthProvider] --> AC
  end
  subgraph api
    MOD[auth · admin · insurance · claims · documents · finance · misc]
    LIB[lib: auth · http · idempotency · audit · crypto · queue · prisma]
    INT[integrations: engine · storage · payment · email · sms · identity]
    MOD --> LIB & INT
    JOBS[jobs.ts] --> MOD
  end
  subgraph engine
    MAIN[main.py routes] --> ENGI[engine.py] --> RULES[rules.py versions]
    MAIN --> ANA[analytics.py] --> DB[db.py read-only]
  end
  AC --> MOD
  INT --> MAIN
```

# 6. Frontend architecture

* **Routing:** the `(app)` route group carries an auth-guarded layout (sidebar shell, notifications, theme). Public `/login`.
* **State:** server state lives in TanStack Query (cache keys per resource). Mutations go through `useAction`, which adds toasts and cache invalidation. The access token is held only in memory, and a single-flight refresh guarantees one rotation even when several requests receive 401 together.
* **Forms:** React Hook Form + Zod schemas mirror server validation for immediate feedback. The API re-validates everything.
* **Components:** shadcn-style primitives (Button, Card, StatusBadge, Field, Modal on native `<dialog>`, Confirm, Toast), a server-driven `DataTable` (search, status filter, sort, pagination as API query params), and Recharts visualisations.
* **Accessibility:** skip link, labelled controls, `aria-current` navigation, `role=status/alert` live regions, native dialog focus handling, keyboard-operable tables and tabs, light and dark themes.
* **Security headers:** `X-Frame-Options DENY`, `nosniff`, referrer and permissions policy. The same-origin `/api` rewrite keeps the refresh cookie first-party.

# 7. Express backend architecture

Modules are Express routers grouped by bounded context. Cross-cutting concerns live in `lib/`, and external systems sit behind `integrations/`. Each handler follows the same shape: parse → authorize scope → transaction (lock, change, event, audit) → enqueue side effects → envelope.

| Module | Main resources |
|---|---|
| auth | login (lockout), refresh rotation and reuse detection, logout, sessions |
| admin | users, role-permission matrix, audit search, jobs + retry |
| insurance | products, coverages, rule-version activation, customers, quotes, underwriting, policies, endorsements, renewals |
| claims + workflow | claims, assignment, assessment, decisions, appeals, closing |
| documents | uploads, signed URLs, downloads, retention |
| finance | settlements, payouts, webhook, reconciliation, reports |
| misc | notifications, analytics proxy, dashboards |

# 8. FastAPI processing architecture

* `rules.py`: immutable versioned configuration per product (`base_rate`, factor bands, deductible discounts, minimum premium, tax, max sum insured, waiting period, exclusions).
* `engine.py`: pure functions with no I/O, so they're deterministic and trivially testable.
* `analytics.py`: aggregation over claim rows (volumes, status/product mix, processing hours, ratios, workload, anomaly indicators, risk report).
* `db.py`: one parameterised SQL query in a **read-only** transaction, with date/product/status filters.
* `main.py`: Pydantic request models with bounds, service-token dependency, request-id middleware, uniform `RULE_ERROR` responses, `/health` and `/ready`.

# 9. Service communication and data flows

```mermaid
sequenceDiagram
  participant W as Web
  participant A as API
  participant E as Engine
  participant D as PostgreSQL
  participant R as Redis
  participant K as Worker
  W->>A: POST /quotes (JWT, Idempotency-Key)
  A->>D: scoped customer + active rule version
  A->>E: POST /premium/calculate (service token, 5s timeout, 3 retries)
  E-->>A: breakdown + gross (Decimal strings)
  A->>D: INSERT quote + audit (1 transaction)
  A-->>W: 201
  A->>R: enqueue notify (jobId = notify:<id>)
  K->>R: consume
  K->>D: idempotent handler, JobRecord status
```

All synchronous calls carry timeouts. Engine failures surface as `503 ENGINE_UNAVAILABLE` instead of hanging, and asynchronous effects are queued after the transaction commits.

# 10. Database architecture and ER diagram

```mermaid
erDiagram
  Role ||--o{ RolePermission : grants
  Permission ||--o{ RolePermission : ""
  Role ||--o{ User : has
  User ||--o{ RefreshToken : sessions
  User ||--o| Customer : "policyholder"
  User ||--o{ Customer : "agent of"
  Product ||--o{ Coverage : defines
  Product ||--o{ RatingRuleVersion : versions
  Customer ||--o{ Quote : requests
  Quote ||--o| Policy : "issues (UNIQUE)"
  Customer ||--o{ Policy : holds
  Policy ||--o{ InsuredParty : covers
  Policy ||--o{ Endorsement : changes
  Policy ||--o{ Renewal : renews
  Policy ||--o{ Claim : ""
  Claim ||--o{ ClaimEvent : transitions
  Claim ||--o{ Document : evidence
  Claim ||--o{ Assessment : ""
  Claim ||--o{ Appeal : ""
  Claim ||--o| Settlement : "UNIQUE claimId"
  Settlement ||--o{ Payment : attempts
```

| Guarantee | Database mechanism |
|---|---|
| One policy per quote / one renewal per policy | UNIQUE `quoteId`, UNIQUE `renewedFromId` |
| No duplicate claims | UNIQUE `dedupeKey` |
| One settlement per claim, idempotent payouts | UNIQUE `claimId`, UNIQUE `idempotencyKey` |
| Webhook and API replay protection | UNIQUE `(provider,eventId)`, UNIQUE `(scope,userId,key)` |
| Valid money and dates | CHECK constraints |
| Immutable audit | `BEFORE UPDATE OR DELETE` trigger |
| Query performance | indexes on claim status/date, assignee, customer scope, policy expiry, audit entity/actor/time |

# 11. API design

Resource-oriented REST under `/api/v1`, with actions as sub-resources (`/claims/:id/assessment`, `/settlements/:id/process`). Collections take `page`, `pageSize ≤ 100`, `q`, `status`, `sort` and return `meta`. Error envelope: `{error:{code,message,details?,requestId}}` with stable machine codes. `Idempotency-Key` is supported on creation and money endpoints, and **required** for payouts. OpenAPI 3.1 covers all 58 paths, and both specs validate.

# 12. Authentication and authorization architecture

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant D as DB
  B->>A: POST /auth/login
  A->>D: lockout check + bcrypt compare
  A-->>B: access JWT (15m) + httpOnly Strict refresh cookie
  B->>A: GET /claims (Bearer)
  A->>A: verify JWT, can('claim:read'), customerScope
  B->>A: POST /auth/refresh (cookie + X-Requested-With)
  A->>D: hash lookup, revoked → revoke family, else rotate
  A-->>B: new pair
```

Authorization has three layers. **RBAC** (DB-backed matrix, 30-second cache) answers "may this role do X". **Record scope** answers "which records can this user see": policyholder → own, agent → own book, staff → all, with out-of-scope records returning 404. **Workflow guards** cover separation of duties: only the assigned officer, the appeal reviewer must differ from the rejecting officer, and finance handles payouts.

# 13. Claims workflow and state-machine design

```mermaid
stateDiagram-v2
  [*] --> SUBMITTED
  SUBMITTED --> DOCUMENTS_REQUIRED
  DOCUMENTS_REQUIRED --> SUBMITTED
  SUBMITTED --> UNDER_REVIEW
  UNDER_REVIEW --> DOCUMENTS_REQUIRED
  UNDER_REVIEW --> ASSESSMENT_IN_PROGRESS
  ASSESSMENT_IN_PROGRESS --> APPROVED
  ASSESSMENT_IN_PROGRESS --> REJECTED
  APPROVED --> SETTLEMENT_PENDING
  REJECTED --> APPEALED
  APPEALED --> UNDER_REVIEW
  APPEALED --> REJECTED
  SETTLEMENT_PENDING --> SETTLEMENT_PROCESSING
  SETTLEMENT_PROCESSING --> SETTLED
  SETTLEMENT_PROCESSING --> SETTLEMENT_PENDING
  SETTLED --> CLOSED
  REJECTED --> CLOSED
```

Each transition runs inside a transaction that locks the claim row (`SELECT … FOR UPDATE`) and checks the allowed-transition table. It then writes the status, increments `version`, appends a `ClaimEvent` and an audit row. A concurrent second actor waits for the lock, sees the new state and receives `409 INVALID_TRANSITION`.

# 14. Premium and eligibility engine design

```mermaid
flowchart LR
  subgraph A["Validate"]
    direction TB
    IN[inputs + rule version] --> V{version deployed?}
    V -- no --> ERR[422 RULE_ERROR]
  end
  subgraph B["Rate"]
    direction TB
    BASE[base = SI × rate] --> F1[× age band] --> F2[× asset-age band] --> F3[× prior-claims band]
  end
  subgraph C["Adjust & tax"]
    direction TB
    DD[× 1 − deductible discount] --> PR[× term ÷ 365] --> MIN[max with minimum premium] --> TAX[+ GST 18%] --> OUT[net · tax · gross · breakdown]
  end
  A -- "version ok" --> B --> C
```

Every value is a `Decimal`, quantised to 0.01 with `ROUND_HALF_UP`. Versions are immutable keys, so a stored quote can be recomputed exactly. The incident-simulation step uses this to detect a tampered premium. Eligibility checks status, inclusive period dates, waiting period, product and policy exclusions, and remaining limit after completed settlements, then returns the payable amount and reasons.

# 15. Background processing and idempotency

| Job | Key | Idempotency |
|---|---|---|
| payout | `payout:<settlementId>:<attempt>` | acts only on PROCESSING; provider keyed by settlement key; conditional finalisation |
| notify | `notify:<notificationId>` | skips if already SENT |
| expire-policies | scheduler `expire-policies` (daily 00:15) | set-based UPDATE, naturally idempotent |

BullMQ retries 5 times with exponential backoff. `JobRecord` mirrors status, attempts and last error, and admins can re-queue FAILED jobs under a new key. In tests, `QUEUE_INLINE` runs the same handlers synchronously.

# 16. External integration architecture

```mermaid
flowchart LR
  API -->|withRetry: timeout, 3 attempts, exp backoff + jitter| ENG[Engine: real internal]
  API --> ST[Storage adapter: private volume, signed URLs]
  WRK[Worker] --> PAY[Payment SANDBOX: idempotent ledger]
  PAY -. "x-sandbox-signature t=..,v1=HMAC" .-> WH[/webhooks/payments/]
  WH --> IE[(IntegrationEvent UNIQUE)]
  WRK --> EM[Email SANDBOX outbox]
  WRK --> SMS[SMS SANDBOX outbox]
  API --> IDV[Identity MOCK]
```

Only transient failures (timeouts, connection refusals, `RetryableError`) are retried. Business declines are recorded, not retried. Webhooks are verified on the raw body with a 5-minute tolerance and a timing-safe compare, then deduplicated by event id.

# 17. Security architecture

| Layer | Controls |
|---|---|
| Edge | TLS at Cloudflare, Nginx security headers + HSTS, request rate limit, 6 MB body cap |
| Identity | bcrypt, lockout, short-lived JWT (alg/iss/aud pinned), rotating refresh with reuse detection, session revocation |
| Authorization | RBAC matrix, record scope, workflow guards, 404 for foreign records |
| Data | AES-256-GCM national IDs, masking by role, log redaction, read-only engine DB access, internal data network |
| Documents | magic-byte + extension + size validation, random keys, 0600 files, HMAC-signed URLs, audited denials, retention |
| Supply chain | npm audit, pip-audit, Dependabot, gitleaks, CODEOWNERS, governance gates |
| Audit | append-only trigger-protected AuditLog with request ids |

Four vulnerable dependencies found during the build were fixed: Starlette, Zod 3, PostCSS and Effect. All audits now report zero known vulnerabilities.

# 18. Docker and infrastructure architecture

```mermaid
flowchart TB
  subgraph compose["docker compose"]
    NGX[nginx :8080] --> WEBC[web] & APIC[api]
    MIG[migrate one-shot] --> PGC[(postgres + pgdata)]
    APIC --> PGC & RDC[(redis + aof)] & ENGC[engine]
    WRKC[worker] --> PGC & RDC
    APIC & WRKC --> DOCS[(documents volume)]
  end
```

Multi-stage, non-root images with tini as PID 1. Healthchecks gate `depends_on`, so the API waits for a successful migration and healthy Redis and engine. The data network is `internal: true`. Memory limits are set per service, the restart policy is `unless-stopped`, and the compose file uses `:?` guards that refuse to start without secrets.

# 19. Deployment architecture

```mermaid
flowchart TB
  V[Evaluator] -->|HTTPS| CF[Cloudflare edge] --> T[cloudflared: outbound-only] --> N[Nginx :8080]
  N --> App[web · api · worker · engine]
  App --> Data[(Postgres · Redis · documents)]
  BK[backup.sh nightly] --> ENC[(AES-256 encrypted dumps)]
```

Zero-cost constraint: no researched provider offers card-free, always-on hosting for this stack, so the demo uses a temporary Quick Tunnel (no SLA, URL changes each run). Backups are encrypted, checksummed and retained 14 deep. The restore drill was executed and passed.

# 20. Scalability, availability and reliability

* API and worker are stateless, so they scale horizontally. Correctness holds across replicas because it rests on database locks and unique keys, not process memory. Remaining single-instance pieces are the in-memory rate-limit store and the local volume, both with documented replacements.
* The engine is CPU-bound and pure, so it scales with uvicorn workers or replicas.
* Reliability comes from retries with backoff, durable queues, webhook and reconciliation as a second consistency path, graceful shutdown and health-gated startup.

# 21. Error handling and observability

Typed `AppError` with stable codes; Zod and Pydantic validation errors return structured details; Prisma unique violations become 409; unknown errors become a generic 500 with request id. Stack traces never reach clients. Structured JSON logs (pino with redaction, engine JSON, Nginx JSON) are correlated by `x-request-id`. Liveness is `/health`; readiness is `/ready` (DB, Redis, engine). Operational views cover failed jobs, 24-hour audit volume, reconciliation and claims analytics.

# 22. Testing architecture

| Level | Scope | Count (all passing) |
|---|---|---|
| Engine unit/API | exact premiums, versions, boundaries, analytics, benchmark | 19 (89% coverage) |
| API integration | real Postgres + real engine; auth, RBAC, lifecycle, workflow, concurrency, idempotency, documents, webhooks, retries | 46 (82% lines) |
| Web unit | API client refresh/idempotency, DataTable states, login validation | 9 |
| End-to-end | all six roles, claim + evidence, quote breakdown, cross-customer denial | 10 |
| Live incidents | five capstone scenarios on the running stack + worker | 12 checks |

Concurrency is tested with real parallel requests against PostgreSQL: 5 simultaneous approvals, 3 simultaneous duplicate claims, 10 simultaneous payouts.

# 23. Architectural trade-offs and alternatives

| Chosen | Alternative considered | Trade-off |
|---|---|---|
| Rules as reviewed code | DB-editable rules | safer change control, but needs a deploy for new versions |
| Pessimistic locking | optimistic retries everywhere | simpler correctness proof; slight lock wait under contention |
| Sync engine calls | async calculation jobs | immediate UX; mitigated by timeouts, retries, 503 |
| Direct read-only analytics SQL | CDC → warehouse | no duplicated data; would not scale to very large volumes |
| JWT + rotating refresh | server sessions | stateless API; needs refresh-token store and rotation logic |
| Local private storage | S3/R2 | ₹0 and simple; adapter ready for object storage |
| Monorepo | polyrepo | atomic cross-service changes, single CI; larger checkout |
| Quick Tunnel demo | PaaS hosting | meets ₹0/no-card; not permanent |
