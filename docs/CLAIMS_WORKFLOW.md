# Claims workflow engine

Source of truth: `apps/api/src/modules/workflow.ts` (`TRANSITIONS`, `transition()`).

```mermaid
stateDiagram-v2
  [*] --> SUBMITTED: customer/agent submits (ownership + eligibility pre-check)
  SUBMITTED --> DOCUMENTS_REQUIRED: no evidence yet (automatic)
  DOCUMENTS_REQUIRED --> SUBMITTED: evidence uploaded
  SUBMITTED --> UNDER_REVIEW: assigned to claims officer
  UNDER_REVIEW --> DOCUMENTS_REQUIRED: officer requests more
  UNDER_REVIEW --> ASSESSMENT_IN_PROGRESS: assessment recorded (needs evidence, re-runs eligibility)
  ASSESSMENT_IN_PROGRESS --> APPROVED: eligible and amount <= payable
  ASSESSMENT_IN_PROGRESS --> REJECTED
  APPROVED --> SETTLEMENT_PENDING: settlement row created (same transaction)
  REJECTED --> APPEALED: owner, once, within 30 days
  APPEALED --> UNDER_REVIEW: upheld by a different officer
  APPEALED --> REJECTED: dismissed
  SETTLEMENT_PENDING --> SETTLEMENT_PROCESSING: finance processes (Idempotency-Key)
  SETTLEMENT_PROCESSING --> SETTLED: payout succeeded
  SETTLEMENT_PROCESSING --> SETTLEMENT_PENDING: payout failed (retryable)
  SETTLED --> CLOSED
  REJECTED --> CLOSED
  CLOSED --> [*]
```

## Guarantees and how they're enforced

| Requirement | Mechanism | Test |
|---|---|---|
| Valid transitions only | `TRANSITIONS` table checked under a row lock; anything else returns `409 INVALID_TRANSITION` | `claims.test.ts` [8] |
| Transactional transitions | status change, `ClaimEvent` and `AuditLog` all commit in one `prisma.$transaction` | happy-path event sequence assertion |
| Concurrent approvals | `SELECT … FOR UPDATE` serialises them; the losers see the new status and get 409 | [4]: 5 parallel approvals → 1×200, 4×409 |
| Duplicate claims | `Claim.dedupeKey` UNIQUE = sha256(policy, incident date, cause, amount), plus an `Idempotency-Key` replay | [3]: sequential, 3 concurrent, key replay |
| Duplicate settlements impossible | `Settlement.claimId` UNIQUE and `idempotencyKey` UNIQUE | [4], [5], incident A |
| Idempotent payouts | process endpoint *requires* Idempotency-Key; settlement row lock; the worker acts only on `PROCESSING`; the provider call is keyed by `settlement.idempotencyKey`; finalisation is a conditional update | [5], incident A |
| Failed payment never completes | `finalizeSettlement` writes `FAILED` and moves the claim back to `SETTLEMENT_PENDING` | [7], incident E |
| Separation of duties | only the assigned officer assesses/decides; the appeal reviewer must differ from the rejecting officer | `assessment requires…`, appeal test |
| Expired policy / outside coverage | engine eligibility (dates, status, waiting period, exclusions, limit, prior settlements); approval blocked if not eligible | [1], [2], `AMOUNT_EXCEEDS_PAYABLE` |

## Sequence: approval to payout

```mermaid
sequenceDiagram
  participant CO as Claims officer
  participant API
  participant DB as PostgreSQL
  participant Q as Redis/BullMQ
  participant W as Worker
  participant PAY as Payment sandbox
  CO->>API: POST /claims/:id/decision APPROVED
  API->>DB: BEGIN, SELECT claim FOR UPDATE, check ASSESSMENT_IN_PROGRESS
  API->>DB: status=APPROVED, INSERT settlement(UNIQUE claimId), status=SETTLEMENT_PENDING, events, audit, COMMIT
  Note over CO,API: finance officer
  API->>DB: BEGIN, SELECT settlement FOR UPDATE, PENDING→PROCESSING, claim→SETTLEMENT_PROCESSING, COMMIT
  API->>Q: add job payout:<id>:<attempt> (deterministic jobId)
  W->>PAY: createPayout(idempotencyKey, amount) with retries/backoff
  PAY-->>W: succeeded / declined
  W->>DB: UPDATE settlement SET COMPLETED WHERE status=PROCESSING (once), payment row, claim→SETTLED
  PAY-->>API: signed webhook (dedup by event id) — reconciles if still PROCESSING
```
