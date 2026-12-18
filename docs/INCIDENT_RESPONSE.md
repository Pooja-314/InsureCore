# Incident response & simulation (Assessment 15)

Runbook: detect (logs with `x-request-id`, `/ready`, reconciliation endpoint, failed-jobs dashboard) → contain → fix root cause in shared code → add a regression test → write a post-mortem.

Reproduce all scenarios against a running stack:
```bash
cd apps/api && API_URL=http://localhost:4000 npx tsx scripts/incident-sim.ts
```
Actual output: `docs/evidence/incident-simulation.txt` (12/12 PASS).

## A. Duplicate settlement
* **Reproduce:** fire 10 concurrent `POST /settlements/:id/process` with distinct idempotency keys (double-click / retrying client).
* **Expected:** one payout, one settlement, one succeeded payment.
* **Actual (observed):** accepted=1, rejected=9 (`ALREADY_PROCESSING`), one settlement row, at most one succeeded payment.
* **Root cause guarded against:** naïve read-then-write status checks race. **Fix:** `SELECT … FOR UPDATE` on the settlement, UNIQUE `Settlement.claimId` and `idempotencyKey`, worker acts only on `PROCESSING`, finalisation via conditional `updateMany(where status=PROCESSING)`, provider keyed by `idempotencyKey`.
* **Regression tests:** `claims.test.ts` [4], [5]. **Prevention:** keep every money mutation behind lock + unique key; reconciliation endpoint alerts on `COMPLETED` without a payment.

## B. Incorrect premium
* **Reproduce:** tamper with a stored `Quote.grossPremium` (simulating a buggy deploy or manual edit).
* **Detection:** recompute from stored `inputs` + `ruleVersion`. The engine returns 24213.60 against the stored 23213.60, so the mismatch is detected.
* **Root cause class:** rules edited in place, or float arithmetic. **Fix:** immutable rule versions, `Decimal` + `ROUND_HALF_UP`, the quote stores its inputs and rule version, governance CI blocks edits to existing versions.
* **Regression tests:** `test_rule_version_reproducible`, `test_decimal_no_float_drift`, API "premium is reproducible". **Prevention:** the `rating-review-approved` label and CODEOWNERS on `rules.py`.

## C. Missing claim evidence
* **Reproduce:** try to assign/assess a claim without evidence.
* **Expected/actual:** the claim stays `DOCUMENTS_REQUIRED`; assignment returns 409 `INVALID_TRANSITION`; assessment returns 422 `EVIDENCE_MISSING`.
* **Fix:** completeness check in the state machine (submission → `DOCUMENTS_REQUIRED`, evidence upload → `SUBMITTED`) and in assessment. **Tests:** "assessment requires evidence…", documents upload transition test.

## D. Unauthorized document access
* **Reproduce:** policyholder A requests policyholder B's document URL; attacker forges a signed URL.
* **Expected/actual:** 404 (no existence leak), audit `document.access_denied`; forged/expired signature returns 403.
* **Fix:** document authz derives from parent claim/policy scope; short-lived HMAC capability URLs; private storage. **Tests:** [6], signed URL tamper/expiry tests.

## E. Failed claim workflow (payment declined)
* **Reproduce:** process a settlement whose sandbox payout is declined (amount ending `.13`).
* **Expected/actual:** settlement `FAILED`, `completedAt` null, claim back to `SETTLEMENT_PENDING`, failed `Payment` row with error; finance can retry with a new key.
* **Fix:** `finalizeSettlement` records failure atomically and never marks completion without a succeeded provider result. **Tests:** [7], transient-failure retry test, admin job retry test.
