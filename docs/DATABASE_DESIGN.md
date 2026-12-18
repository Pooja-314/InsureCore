# Database design

PostgreSQL 16, managed through Prisma 7 (`apps/api/prisma/schema.prisma`, 26 tables). Migration: `prisma/migrations/20261218182226_init`.

```mermaid
erDiagram
  Role ||--o{ RolePermission : grants
  Permission ||--o{ RolePermission : ""
  Role ||--o{ User : has
  User ||--o{ RefreshToken : sessions
  User ||--o| Customer : "is (policyholder)"
  User ||--o{ Customer : "agent of"
  Product ||--o{ Coverage : defines
  Product ||--o{ RatingRuleVersion : versions
  Customer ||--o{ Quote : requests
  Product ||--o{ Quote : ""
  Quote ||--o| Policy : "issues (UNIQUE quoteId)"
  Customer ||--o{ Policy : holds
  Policy ||--o{ InsuredParty : covers
  Policy ||--o{ Endorsement : changes
  Policy ||--o{ Renewal : renews
  Policy ||--o| Policy : "renewedFrom (UNIQUE)"
  Policy ||--o{ Claim : ""
  Claim ||--o{ ClaimEvent : transitions
  Claim ||--o{ Document : evidence
  Policy ||--o{ Document : ""
  Claim ||--o{ Assessment : ""
  Claim ||--o{ Appeal : ""
  Claim ||--o| Settlement : "UNIQUE claimId"
  Settlement ||--o{ Payment : attempts
  User ||--o{ Notification : ""
  AuditLog { bigint id PK "append-only (trigger)" }
  IntegrationEvent { string provider "UNIQUE(provider,eventId)" }
  IdempotencyRecord { string key "UNIQUE(scope,userId,key)" }
  JobRecord { string jobKey UK }
```

## Integrity decisions
| Concern | Decision |
|---|---|
| Money | `DECIMAL(14,2)` everywhere; CHECK `claimedAmount > 0`, `amount > 0`, `grossPremium >= 0` |
| Policy dates | CHECK `expiryDate > effectiveDate` |
| One policy per quote | `Policy.quoteId` UNIQUE + conditional `UPDATE quote … WHERE status='APPROVED'` |
| One renewal per policy | `Policy.renewedFromId` UNIQUE |
| Duplicate claims | `Claim.dedupeKey` UNIQUE |
| One settlement per claim | `Settlement.claimId` UNIQUE, `idempotencyKey` UNIQUE |
| Webhook replay | `IntegrationEvent (provider, eventId)` UNIQUE |
| API replay | `IdempotencyRecord (scope, userId, key)` UNIQUE |
| Immutable audit | `BEFORE UPDATE OR DELETE` trigger raises `AuditLog is append-only` (verified by a test and after restore) |
| Concurrency | `SELECT … FOR UPDATE` on Claim/Settlement; optimistic `Policy.version` for endorsements |
| Sensitive data | national ID stored as AES-256-GCM ciphertext + last 4 only |

## Indexes (query-driven)
`Claim(status, submittedAt)` for queues · `Claim(assigneeId, status)` for "my queue" · `Claim(customerId)` and `Policy(customerId, status)` for record scoping · `Policy(expiryDate)` for the expiry sweep and expiring dashboards · `Quote(status, createdAt)` for underwriting · `AuditLog(entity, entityId)`, `(actorId, createdAt)`, `(createdAt)` · `Notification(userId, createdAt)` · `RefreshToken(familyId)` for family revocation.

## Avoiding N+1
List endpoints use one `findMany` with `include`/`select` of the needed relations plus one `count`, run in parallel (`paged()`). Dashboards batch their aggregates with `Promise.all`. The finance report is a single grouped SQL query.

## Migrations policy
Migrations are additive. Applied migrations are never edited (the governance workflow blocks `M`/`D` on migration files). Every migration needs the `migration-reviewed` label. CI applies them to a fresh database and runs `prisma migrate diff --exit-code` for drift.
