# Security

| Control | Implementation |
|---|---|
| Password hashing | bcrypt cost 12 (10 in seed); constant-time dummy compare for unknown users |
| Account lockout | 5 failures → locked 15 min (`423 ACCOUNT_LOCKED`); admin unlock (audited) |
| Rate limiting | login 20/15 min per IP; API 300/min; Nginx 20 r/s burst 40 |
| Access token | JWT HS256, 15 min, issuer/audience/alg pinned, held in memory only |
| Refresh token | 48 random bytes, sha256-stored, httpOnly `SameSite=Strict` cookie scoped to `/api/v1/auth`; **rotated on every use**; reusing a rotated token revokes the whole family |
| CSRF | API auth uses a bearer header (no ambient cookie). Cookie endpoints (`/refresh`, `/logout`) need `X-Requested-With: insurecore`, which browsers can't send cross-site without CORS approval |
| Session management | list and revoke sessions; deactivating or re-roling a user revokes all their sessions |
| RBAC | role→permission matrix in DB (admin-editable, audited, lock-out guard); `can()` middleware on every route |
| Record-level authz | `customerScope()`: policyholder → own customer record, agent → own book, staff → all. Out-of-scope records return **404** to avoid leaking that they exist |
| Separation of duties | only the assigned officer assesses/decides; appeal reviewer ≠ rejecting officer; finance only processes settlements |
| Documents | magic-byte MIME sniffing must match declared type and extension; 5 MB cap; random storage keys; private volume (mode 0600); 5-min HMAC-signed download URLs issued after authz; denials audited; soft delete with 7-year retention |
| Sensitive fields | national ID AES-256-GCM encrypted, always masked; phone masked for back-office roles; pino redacts auth headers/cookies/passwords |
| Input validation | Zod on every body/query/param; Pydantic in the engine; JSON body limit 200 KB |
| SQL injection | Prisma parameterised queries; the only raw SQL uses tagged-template parameters |
| XSS | React escaping; API CSP `default-src 'none'`; `nosniff`, `X-Frame-Options DENY`, HSTS at Nginx |
| Webhooks | HMAC-SHA256 over `t.rawBody`, 5-min tolerance, timing-safe compare, event-id dedupe |
| Service auth | engine requires `x-service-token`; engine DB access is read-only transactions (use a read-only DB role in production) |
| Secrets | never committed; `.env.example` only; production boot refuses placeholder secrets; gitleaks CLI (pinned 8.24.3, checksum-verified) scans the **full git history** on every push/PR and fails on any finding or partial scan; the only exception is the public dev/CI placeholder encryption key, which production refuses to boot with |
| Dependencies | `npm audit` (api, web) and `pip-audit` (engine) in CI; Dependabot weekly. Current result: **0 known vulnerabilities** (see `docs/evidence/`) |
| Audit trail | append-only `AuditLog` (DB trigger) with actor, role, request id, IP |
| Errors | `{error:{code,message,requestId}}`; stack traces never leave the server |

## Dependency findings fixed during this build
* `starlette 0.41.3` (6 PYSEC advisories) → upgraded FastAPI 0.168.3 / Starlette current.
* `zod 3` memory exhaustion advisory → migrated to Zod 4 (API and web).
* `postcss` (XSS / file read, via Next) → npm `overrides` to 8.5.35.
* `effect` ReDoS (via Prisma CLI config) → `overrides` to 3.22.6.

## Known risks and mitigations
| Risk | Mitigation / status |
|---|---|
| In-memory rate-limit store is per instance | fine for one API replica; switch to a Redis store before scaling out (`shortcut:` comment in code) |
| Local document volume | private, not web-served; back it up with the DB; S3-compatible adapter is a drop-in replacement |
| No antivirus scanning | **Not implemented.** Only type/size/magic-byte validation. Don't treat uploads as malware-free |
| Identity verification is a mock | format/size checks only, clearly labelled `MOCK_VERIFIED` |
| Demo credentials are public | dev seed only; seed refuses `NODE_ENV=production` |
