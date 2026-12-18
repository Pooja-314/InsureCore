# System design

## Service communication
```mermaid
sequenceDiagram
  participant W as Web (Next.js)
  participant A as API (Express)
  participant E as Engine (FastAPI)
  participant D as PostgreSQL
  participant R as Redis
  participant K as Worker
  W->>A: POST /api/v1/quotes (Bearer JWT, Idempotency-Key)
  A->>D: load customer (scoped), product, active rule version
  A->>E: POST /api/v1/premium/calculate (x-service-token, timeout 5s, retries)
  E-->>A: {rule_version, net, tax, gross, breakdown}
  A->>D: INSERT quote + audit (one transaction)
  A-->>W: 201 {data: quote}
  Note over A,K: async side effects
  A->>R: enqueue notify/payout (deterministic jobId)
  K->>R: consume
  K->>D: idempotent handler + JobRecord status
```

## Authentication and authorization flow
```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant D as DB
  B->>A: POST /auth/login {email,password}
  A->>D: user + lockout check, bcrypt compare
  A-->>B: accessToken (15m, body) + Set-Cookie ic_refresh (httpOnly, Strict, /api/v1/auth)
  B->>A: GET /claims (Authorization: Bearer …)
  A->>A: verify JWT → can('claim:read') → customerScope(user)
  A->>D: SELECT … WHERE customer.userId = me
  B->>A: POST /auth/refresh (cookie + X-Requested-With)
  A->>D: find token hash, if revoked → revoke family (theft), else rotate
  A-->>B: new accessToken + new cookie
```

## Error handling & observability
* Uniform envelope: success `{data, meta?}`; error `{error:{code,message,details?,requestId}}`. Prisma `P2002` maps to 409; JSON parse errors to 400; oversize uploads to 413; unknown errors to a generic 500 (logged with request id, never returned).
* Request IDs: accepted from `x-request-id` (validated) or generated; echoed in responses, logged by pino-http, propagated by Nginx `$request_id`, written to audit rows.
* Structured JSON logs (pino with redaction; engine JSON log format; Nginx JSON access log).
* Health: `/health` (liveness) on api, engine, web, nginx; `/ready` on api checks DB, Redis and engine (503 if DB or Redis is down); engine `/ready` checks DB.
* Metrics for operators: admin dashboard (failed jobs, 24 h audit volume), `/finance/reconciliation`, `/api/v1/analytics/*`.
* Graceful shutdown: API `server.close()` then Prisma and queue close (10 s hard limit); worker `worker.close()`; uvicorn `--timeout-graceful-shutdown`; tini as PID 1; compose `stop_grace_period`.

## Scalability, availability, reliability
* API and worker are stateless (state in Postgres/Redis), so they scale horizontally. Preconditions: Redis-backed rate-limit store and shared object storage (both noted).
* DB-level guarantees (unique keys, locks, conditional updates) keep correctness under concurrency across many replicas.
* The engine is a pure function service plus read-only analytics, so scaling it is trivial (`--workers`).
* BullMQ retries with backoff; failures are recorded and can be re-queued; webhooks and reconciliation give a second path to consistency.
* Limits: `restart: unless-stopped`, memory limits per container, health-gated `depends_on`.

## Architectural trade-offs and alternatives
| Decision | Alternative | Why |
|---|---|---|
| Rule versions as reviewed code in the engine | rules stored in DB, editable in UI | code review, CODEOWNERS and CI make every pricing change traceable; admins can still activate versions |
| Pessimistic row locks for claims/settlements | optimistic versioning + retry | contention is low and correctness is critical; locks give simple, provable serialisation (optimistic `version` is used for policy endorsements) |
| Synchronous engine call for quotes/eligibility | async calculation jobs | user needs the premium immediately; bounded timeout + retries + clear 503 |
| Analytics read directly from Postgres (read-only) | event stream / replicated warehouse | no duplicated authoritative data; adequate at this scale |
| Monorepo with three apps | polyrepo | atomic changes across API + engine + UI, one CI |
| Cloudflare Quick Tunnel for demo | PaaS | the only verified option meeting the strict ₹0 / no-card rule |
