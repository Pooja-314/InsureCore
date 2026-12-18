# API documentation (Assessment 13)

* **Business API contract (OpenAPI 3.1):** [`docs/api/openapi.yaml`](api/openapi.yaml), 58 paths covering every route (generated from the live route table by `docs/api/build_openapi.py`, validated).
* **Engine contract:** [`docs/api/engine-openapi.json`](api/engine-openapi.json) (exported from FastAPI; interactive at `http://localhost:8000/docs`).
* Base URL `/api/v1`. Auth: `Authorization: Bearer <JWT>`. Money: decimal **strings**. Pagination: `page`, `pageSize ≤ 100`, `q`, `status`, `sort=asc|desc` → `meta {page,pageSize,total,totalPages}`.

## Key contracts
| Contract | Endpoint | Notes |
|---|---|---|
| Quote | `POST /quotes` (`quote:create`, optional Idempotency-Key) | body `{customerId?, productCode, sumInsured, deductible, assetAge, priorClaims, termDays}` → quote with `ruleVersion`, `netPremium`, `tax`, `grossPremium`, `breakdown[]` |
| Underwriting | `POST /quotes/:id/submit`, `POST /quotes/:id/decision {decision, note}` | SUBMITTED only; risk score recorded |
| Policy | `POST /quotes/:id/issue {effectiveDate?, insuredParties[]}` | APPROVED → ISSUED exactly once |
| Endorsement | `POST /policies/:id/endorsements` (`SUM_INSURED_CHANGE`/`ADD_INSURED`/`CONTACT_CHANGE`); `POST /endorsements/:id/decision` | premium delta prorated by the engine; optimistic lock on policy |
| Renewal | `POST /policies/:id/renewals`; `POST /renewals/:id/decision` | window −60/+30 days; successor policy unique |
| Claim | `POST /claims {policyId, incidentDate, cause, description, claimedAmount}` | 201 with `eligibility`; 409 `DUPLICATE_CLAIM`; starts `DOCUMENTS_REQUIRED` |
| Evidence | `POST /claims/:id/documents` multipart `file`, `kind` | PDF/PNG/JPEG ≤ 5 MB, magic-byte checked |
| Assessment | `POST /claims/:id/assign`, `/assessment {recommendation, notes}` | assignee only; evidence required |
| Decision | `POST /claims/:id/decision {decision, reason, approvedAmount?}` | 422 `NOT_COVERED`, `AMOUNT_EXCEEDS_PAYABLE`; 409 `INVALID_TRANSITION` |
| Appeal | `POST /claims/:id/appeals {reason}`; `POST /appeals/:id/decision {UPHELD|DISMISSED, note}` | once, ≤30 days, four-eyes |
| Settlement | `POST /settlements/:id/process` **Idempotency-Key required** | 202; 409 `ALREADY_PROCESSING`/`ALREADY_SETTLED` |
| Webhook | `POST /webhooks/payments` header `x-sandbox-signature: t=…,v1=…` | 401 bad/stale signature; duplicate → `{received:true,duplicate:true}` |

## Example
```http
POST /api/v1/claims
Authorization: Bearer eyJ…
Idempotency-Key: 6f1c2f9e-claim-retry-safe
{"policyId":"cmx…","incidentDate":"2026-12-15","cause":"THEFT","description":"Laptop stolen from parked car.","claimedAmount":24500}

201 Created
{"data":{"id":"cmx…","number":"CLM-2026-482913","status":"DOCUMENTS_REQUIRED","claimedAmount":"24500",
 "eligibility":{"eligible":true,"reasons":[],"payable_amount":"19500.00","remaining_limit":"800000.00","rule_version":"2026.1"}}}
```
Error example: `409 {"error":{"code":"DUPLICATE_CLAIM","message":"A claim for this incident already exists (CLM-2026-1019)","details":{"claimId":"…"},"requestId":"…"}}`

## Error codes
`VALIDATION_ERROR` 400 · `UNAUTHENTICATED`/`TOKEN_INVALID`/`INVALID_CREDENTIALS` 401 · `FORBIDDEN`/`NOT_ASSIGNEE`/`CSRF_HEADER_MISSING`/`INVALID_SIGNATURE` 403 · `NOT_FOUND` 404 · `INVALID_TRANSITION`/`DUPLICATE_CLAIM`/`ALREADY_*`/`CONFLICT` 409 · `FILE_TOO_LARGE` 413 · `UNSUPPORTED_FILE` 415 · `NOT_COVERED`/`EVIDENCE_MISSING`/`ENGINE_REJECTED`/`IDEMPOTENCY_KEY_REUSED` 422 · `ACCOUNT_LOCKED` 423 · `RATE_LIMITED` 429 · `ENGINE_UNAVAILABLE` 503.
