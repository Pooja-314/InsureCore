# Architecture

## Principles
1. **One owner per business record.** PostgreSQL behind the Express API is the system of record. The FastAPI engine never writes business data. It computes values (premiums, eligibility) that the API persists, and it reads claims through a read-only transaction for analytics.
2. **Business rules enforced server-side.** The UI hides actions as a convenience only. Every permission, ownership check and state transition is enforced in the API, and the database backs this up with constraints.
3. **Money is exact.** The engine uses Python `Decimal` with `ROUND_HALF_UP`, the database uses `NUMERIC(14,2)`, and JSON carries money as strings.
4. **Every mutation is retry-safe.** We use idempotency keys, unique constraints, row locks and conditional updates (`UPDATE … WHERE status = 'PROCESSING'`).
5. **Rules are versioned and immutable.** A quote stores its inputs and rule version, so it can be recomputed bit-for-bit later.

## High-level architecture

```mermaid
flowchart TB
  subgraph Client
    B[Browser: Next.js app]
  end
  subgraph Edge
    NG[Nginx: TLS offload via tunnel, headers, rate limit]
  end
  subgraph App["app network"]
    WEB[web: Next.js standalone]
    API[api: Express /api/v1]
    WRK[worker: BullMQ]
    ENG[engine: FastAPI]
  end
  subgraph Data["data network (internal, no published ports)"]
    PG[(PostgreSQL 16)]
    RD[(Redis 7)]
    VOL[(documents volume: private)]
  end
  B --> NG --> WEB
  NG --> API
  API --> PG & RD & ENG & VOL
  WRK --> PG & RD & VOL
  ENG -. read-only .-> PG
```

## Low-level architecture (API)

```mermaid
flowchart LR
  REQ[request] --> RID[request-id] --> LOG[pino-http] --> HEL[helmet/CORS] --> RL[rate limit]
  RL --> AUTHN[authenticate JWT] --> PERM["can('perm') (DB role→permission, 30s cache)"]
  PERM --> ZOD[Zod parse] --> SCOPE["record scope (customerScope)"] --> IDEM[idempotency]
  IDEM --> SVC[module handler] --> TX["prisma.$transaction: SELECT … FOR UPDATE · transition · audit"]
  TX --> Q[enqueue job] --> RES[JSON envelope]
  SVC -. error .-> EH["errorHandler: AppError → error envelope with code, message, requestId"]
```

| Module | File | Owns |
|---|---|---|
| auth | `modules/auth.ts` | login, refresh rotation, logout, sessions, lockout |
| admin | `modules/admin.ts` | users, role→permission matrix, audit, jobs, recovery |
| insurance | `modules/insurance.ts` | products, coverage, rule-version activation, customers, quotes, underwriting, policies, endorsements, renewals |
| claims | `modules/claims.ts` + `workflow.ts` | submission, assignment, assessment, decision, appeals, close; state machine |
| documents | `modules/documents.ts` | upload validation, private storage, signed URLs, retention |
| finance | `modules/finance.ts` | settlements, payouts, webhook, reconciliation, reports |
| misc | `modules/misc.ts` | notifications, analytics proxy, dashboards |
| jobs/worker | `jobs.ts`, `worker.ts` | payout, notify, daily policy-expiry sweep |

## Service boundaries and data ownership

| Entity | Owner (writes) | Readers |
|---|---|---|
| Users, roles, permissions, sessions | API | API |
| Products, coverage, rule-version activation | API (admin) | API, engine (no) |
| Rating rule *definitions* | Engine code (`rules.py`, reviewed via CODEOWNERS) | Engine |
| Quotes, policies, endorsements, renewals | API | engine (analytics: policy dates) |
| Claims, events, assessments, appeals | API | engine (read-only analytics) |
| Settlements, payments, integration events | API + worker | engine (settled amounts) |
| Audit log | API (append-only, DB trigger) | admin |

## Technology choices and alternatives
* **Prisma 7 (Rust-free client).** Migrations are applied with Prisma's official WASM schema engine (`prisma/wasm-migrate.mjs`), so deploys don't depend on downloading native binaries. CI also runs the native CLI to check for drift.
* **BullMQ over cron or `setTimeout`.** It gives durable, retryable jobs with backoff, and a `JobRecord` table makes job status visible to admins.
* **Local private volume over S3.** This keeps hosting at zero cost. The storage adapter (`integrations/index.ts`) has `put/get/remove/signUrl`, so an S3-compatible adapter can be swapped in.
* **JWT in memory + rotating httpOnly refresh cookie** rather than server sessions. API calls carry no CSRF-able cookie. The refresh endpoint is protected by `SameSite=Strict` and a required custom header.
