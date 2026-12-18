# External integrations

| Integration | Kind | Implementation | What is real vs simulated |
|---|---|---|---|
| Rating/eligibility/analytics | **Real internal service** | HTTP to FastAPI with service token, 5 s timeout, 3 retries with exponential backoff and jitter; outage returns `503 ENGINE_UNAVAILABLE` | Real |
| Object storage | **Real local adapter** | private volume, random keys, 0600 files, HMAC-signed 5-min URLs | Real storage; no cloud bucket |
| Payment provider | **Local SANDBOX** | `paymentSandbox.createPayout(idempotencyKey, amount)`, provider-side idempotency ledger; deterministic outcomes: cents `.13` = declined, `.99` = transient timeout ×2 then success; emits a Stripe-style signed webhook | **No money moves.** UI and notifications say "SANDBOX" |
| Payment webhook | **Real verification** | `x-sandbox-signature: t=…,v1=hmac_sha256(secret, t.rawBody)`, ±5 min tolerance, timing-safe compare, `IntegrationEvent` dedupe | Real verification logic |
| Email | **SANDBOX** | appended to `outbox/email.jsonl` by the worker (`notify` job) | Not delivered |
| SMS | **SANDBOX** | `outbox/sms.jsonl` adapter (same interface) | Not delivered |
| Identity verification | **MOCK** | file type and size ≥ 1 KB → `MOCK_VERIFIED`/`MOCK_REJECTED` | No authenticity or KYC check |

## Failure handling
* `withRetry` retries only `RetryableError`, timeouts and connection refusals; business declines are not retried.
* Payout failures are recorded (`Payment.status=FAILED`, `lastError`) and the claim returns to `SETTLEMENT_PENDING` for controlled retry.
* BullMQ jobs: 5 attempts, exponential backoff, deterministic job ids; `JobRecord` tracks status; admins re-queue FAILED jobs (`POST /admin/jobs/:id/retry`).
* Webhook delivery failure is logged; `/finance/reconciliation` surfaces settlements stuck in `PROCESSING` for more than 15 minutes.

## Swapping in real providers
Keep the adapter interface (`createPayout`, `sign/verify`, `send`, `put/get/signUrl`). Add the provider SDK behind it, put credentials in env (never in code), and keep the sandbox for tests.
