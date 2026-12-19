# Deployment (strict ₹0)

## Hosting research (checked December 2026)
| Option | Card / billing needed? | Verdict |
|---|---|---|
| Fly.io | No free tier for new users; card required | ✗ |
| Koyeb | Card-free Hobby plan removed Feb 2026; card + $29 hold | ✗ |
| Oracle Cloud Always Free | Card verification required | ✗ (explicitly excluded) |
| Google Cloud Run / AWS / Azure | Billing account required | ✗ |
| Render | No card, but excluded by project constraint (existing account limits); free Postgres also expires after 90 days | ✗ |
| Railway | Small trial credit only, not sustainable | ✗ |
| **Self-hosted Docker Compose + Cloudflare Quick Tunnel** | **No account, no card, no domain** | ✓ chosen for public demo |

Sources: Cloudflare Quick Tunnels docs (developers.cloudflare.com/tunnel/get-started/quick-tunnels), Cloudflare changelog 2026-10-02 (Protected Quick Tunnels), render.com/articles/platforms-with-a-real-free-tier-for-developers-in-2026, snapdeploy.dev/state-of-free-hosting, flaviocopes.com/hosting-free-tiers.

**Conclusion:** none of the permanent, always-on hosting options meet the "no card, no billing, no constrained Render/Upstash" rule for a 7-service stack with persistent Postgres. The full application is preserved and runs on any machine with Docker. The verified free *public demonstration* method is a Cloudflare Quick Tunnel in front of Nginx.

## Deployment architecture
```mermaid
flowchart LR
  V[Evaluator browser] -->|HTTPS| CF[Cloudflare edge\n*.trycloudflare.com]
  CF -->|outbound-only tunnel| CFD[cloudflared on host]
  CFD -->|http://localhost:8080| NG[Nginx container]
  NG --> WEB[web] & API[api]
  API --> ENG[engine]
  API & WRK[worker] --> PG[(Postgres)] & RD[(Redis)]
  subgraph host["Demo host (laptop/VM) — no inbound ports opened"]
    CFD; NG; WEB; API; ENG; WRK; PG; RD
  end
```

## Steps
```bash
cp .env.example .env && for k in POSTGRES_PASSWORD REDIS_PASSWORD ENGINE_SERVICE_TOKEN JWT_ACCESS_SECRET DOWNLOAD_URL_SECRET PAYMENT_WEBHOOK_SECRET; do sed -i "s|^$k=.*|$k=$(openssl rand -hex 24)|" .env; done
sed -i "s|^FIELD_ENCRYPTION_KEY=.*|FIELD_ENCRYPTION_KEY=$(openssl rand -hex 32)|" .env
docker compose up -d --build
docker compose run --rm -e NODE_ENV=development api npx tsx prisma/seed.ts
docker compose ps                     # all healthy
curl -s localhost:8080/ready           # {"status":"ready","checks":{...}}
cloudflared tunnel --url http://localhost:8080            # prints https://<random>.trycloudflare.com
# optional: restrict who can open it (Protected Quick Tunnel)
cloudflared tunnel --url http://localhost:8080 --allowed-mail evaluator@example.com
```
Then set `PUBLIC_URL=https://<random>.trycloudflare.com` in `.env` and `docker compose up -d api` (CORS).

## HTTPS
TLS terminates at Cloudflare's edge, and the tunnel is an outbound-only encrypted connection, so the host opens no inbound ports. Nginx adds HSTS and security headers. The refresh cookie is `Secure` when `NODE_ENV=production`.

## Restricted database access
Postgres and Redis sit on the `data` network with `internal: true` and **no published ports**. Only api/worker/engine/migrate can reach them. Redis needs a password. In production, give the engine a read-only role:
```sql
CREATE ROLE analytics_ro LOGIN PASSWORD '<secret>'; GRANT CONNECT ON DATABASE insurecore TO analytics_ro;
GRANT USAGE ON SCHEMA public TO analytics_ro; GRANT SELECT ON "Claim","Policy","Product","User","Settlement" TO analytics_ro;
```
Then set `ANALYTICS_DATABASE_URL` for the engine.

## Secure storage
Documents live on the `documents` named volume, written with mode 0600 under random keys. They're never served statically. Downloads only go through 5-minute HMAC-signed URLs issued after authorization.

## Verification checklist
`docker compose ps` (all healthy) → `/health` and `/ready` via Nginx → log in as each role → run `apps/api/scripts/incident-sim.ts` with `API_URL` set to the tunnel URL.

## Limitations of the tunnel
Quick Tunnels are documented by Cloudflare as testing/development only, with no uptime guarantee and a 200 in-flight request cap. The URL changes on every restart, and access ends when the process or host stops. **This is not permanent production hosting.**

## Environment separation
| Env | How |
|---|---|
| local | `.env` in `apps/api`, native processes, `QUEUE_INLINE=false` |
| test | `vitest.config.ts` env (separate `insurecore_test` DB, inline queue, isolated storage dirs) |
| CI | GitHub Actions service containers, ephemeral secrets |
| staging/production-like | `docker compose` with a `.env` per host; release images tagged on GHCR; `staging` and `production` GitHub environments (approval gate) |

## Render (free plan, reusing existing data stores)
`render.yaml` defines three free web services and **no** databases/Key Value, so it provisions nothing new. It links to the existing `insurecore-db` (`fromDatabase`) and `insurecore-redis` (`fromService type: keyvalue`).

| Constraint (Render free) | How InsureCore handles it |
|---|---|
| No background workers | BullMQ worker runs in the API process (`RUN_WORKER=true`) |
| No pre-deploy command | start command runs `wasm-migrate deploy` (idempotent), then `seed --if-empty`, then the server |
| Ephemeral filesystem, no disks | `STORAGE_DRIVER=postgres`: document bytes in `StoredObject` (bytea); sandbox outbox in `/tmp` (disposable) |
| Free services can't receive private traffic | web→api and api→engine use public HTTPS; Postgres/Redis use internal URLs |
| Key Value non-persistent | Postgres `JobRecord` is the source of truth. Enqueue never blocks more than 3 s; a reconciler re-dispatches stale QUEUED/RUNNING jobs every 60 s and re-creates the expiry scheduler. Handlers are idempotent |
| 512 MB RAM | heap caps in start commands (api 320 MB, web 256 MB); not in `NODE_OPTIONS`, which also caps the build |

### One-time setup
1. Dashboard → **New → Blueprint** → select `Pooja-314/InsureCore`.
2. Set `FIELD_ENCRYPTION_KEY` on `insurecore-api` to the output of `openssl rand -hex 32`. Other secrets are generated (`generateValue`), and the engine token is shared via `envVarKey`.
3. If Render assigns suffixed hostnames, update the three `*.onrender.com` URLs in `render.yaml`.

### Verified locally with the exact Render commands (19 Dec 2026)
* Fresh DB: both migrations applied, demo seed ran, worker started in-process, `/ready` all green. A second boot skips the seed.
* Upload/download through Postgres storage. Payout completed via the in-process worker.
* Redis killed: payout request returned 202 in 3.0 s (no hang), `/ready` = not_ready. Redis restored and wiped: a lost payout job (Postgres-only) was recovered by the reconciler in about 40 s, with exactly one succeeded payment, and the scheduler was recreated.
* Playwright E2E 10/10 through the standalone web build proxying to the API.
* Peak RSS: api+worker 250 MB, web 127 MB, engine 51 MB.

### Not verified (requires the Render account)
The actual Blueprint sync and deploy; `fromDatabase` resolving to the pre-existing DB (if sync fails, set `DATABASE_URL` with `sync: false` and paste the Internal URL); `TRUST_PROXY=3` hop count behind Render's load balancer (affects only rate-limit IP keys).

Free-tier caveats: services sleep after 15 idle minutes (about 1 min cold start, and jobs wait while the API sleeps); 750 instance-hours/month shared by the 3 services; free Postgres has no backups and Render may expire it; demo accounts are public by design (`ALLOW_DEMO_SEED=true`).
