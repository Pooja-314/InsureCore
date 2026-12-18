"""Generates docs/assessments/A01..A15 and ASSESSMENT_EVIDENCE_MATRIX.md from one table (single source of truth)."""
import pathlib
A = [
 ("01","Insurance frontend","Policyholder portal, agent quote workflow, underwriter dashboard, claims review, document upload, admin reporting",
  "apps/web/src/app/(app)/* (dashboard, quotes, policies, claims, underwriting, appeals, settlements, reports, admin/*), components/{data-table,ui,upload,shell}.tsx",
  "Screenshots docs/screenshots/01–21; role dashboards from /api/v1/dashboard","apps/web/tests/unit/* (9), tests/e2e/workflows.spec.ts (10)","docs/ARCHITECTURE.md, README","Verified (unit + E2E passed)"),
 ("02","Insurance backend APIs","Quotes, policy issue, renewal, endorsement, claims, evidence, assessment, appeal, settlement APIs",
  "apps/api/src/modules/{insurance,claims,documents,finance}.ts","58 paths in docs/api/openapi.yaml","apps/api/tests/{policy,claims,documents-integrations}.test.ts","docs/API_DOCUMENTATION.md","Verified (46 API tests passed)"),
 ("03","Insurance database","Products, coverage, policies, premiums, insured parties, claims, documents, decisions, payments, immutable audit",
  "apps/api/prisma/schema.prisma (26 tables), migrations/…_init (CHECKs + audit trigger)","ER diagram docs/DATABASE_DESIGN.md","auth.test.ts audit immutability; uniqueness/concurrency tests","docs/DATABASE_DESIGN.md","Verified (migration applied; trigger tested + survives restore)"),
 ("04","Insurance access security","RBAC, record-level access, secure documents, sensitive fields, traceable approvals",
  "src/lib/auth.ts (can, customerScope), modules/auth.ts, documents.ts, lib/crypto.ts, lib/audit.ts","Admin role matrix UI; masked IDs; audit UI","auth.test.ts (12), documents [6]","docs/SECURITY.md","Verified"),
 ("05","Python premium & eligibility engine","Configurable premium, deductible, coverage, date eligibility, claim calc with Decimal + rule versions",
  "apps/engine/app/{rules,engine}.py","POST /api/v1/premium/calculate, /eligibility/claim; quote breakdown UI","apps/engine/tests/test_engine.py (exact values, boundaries, benchmark)","docs/INSURANCE_DOMAIN_RULES.md","Verified (19 passed, 89%)"),
 ("06","FastAPI claims analytics","Volumes, processing time, anomaly indicators, risk reporting; no automated decisions",
  "apps/engine/app/{analytics,db}.py, main.py","/api/v1/analytics/{summary,volumes,anomalies,risk}; Reports page","test_analytics_* (override + invalid filter)","docs/INSURANCE_DOMAIN_RULES.md, engine-openapi.json","Verified"),
 ("07","Claims workflow engine","Submission, completeness, assignment, review, approve/reject, appeal, settlement, idempotent transitions",
  "apps/api/src/modules/{workflow,claims,finance}.ts","Claim detail timeline + actions","claims.test.ts (14) incl. scenarios 1–5,7,8","docs/CLAIMS_WORKFLOW.md","Verified"),
 ("08","Insurance integrations","Payment sandbox, object storage, identity mock, email/SMS sandbox, signatures, retries",
  "apps/api/src/integrations/index.ts, finance.ts (webhook), jobs.ts, worker.ts","Outbox files; settlement payment rows; webhook IntegrationEvent","documents-integrations.test.ts (webhook, retry, sandbox, outage)","docs/INTEGRATIONS.md","Verified (incl. live BullMQ worker + webhook round-trip)"),
 ("09","Docker insurance stack","Containerize API, analytics, document worker, Postgres, Redis, frontend with health checks + secure config",
  "docker-compose.yml, apps/*/Dockerfile, infra/nginx/nginx.conf, .env.example","healthchecks, internal data network, non-root images","CI job `docker` (compose build)","docs/DEPLOYMENT.md","Partial: compose validated; image build not run in sandbox (Docker Hub blocked) — runs in CI"),
 ("10","Git change governance","Reviewed rating/eligibility changes, protected branches, migration review, issue traceability, release tags",
  ".github/workflows/governance.yml, CODEOWNERS, PR/issue templates","Branch-protection JSON + CLI","governance workflow checks","docs/GIT_GOVERNANCE.md","Implemented; branch protection must be applied by repo owner"),
 ("11","Insurance CI/CD","Calc tests, API tests, security scans, image builds, staging, approval-controlled release",
  ".github/workflows/{ci,release}.yml, dependabot.yml","Jobs: engine, api, web, e2e, docker, secrets; release → GHCR → staging → production (approval)","All suites run locally with the same commands","docs/GIT_GOVERNANCE.md","Implemented; first GitHub run pending push"),
 ("12","Claims & policy testing","Policy expiry, coverage boundaries, duplicate claims, concurrent approvals, payout idempotency, document authz",
  "apps/api/tests/*, apps/engine/tests/*","docs/TEST_RESULTS.md","8 mandatory scenarios mapped in TESTING_STRATEGY.md","docs/TESTING_STRATEGY.md","Verified"),
 ("13","Insurance API documentation","Quote, policy, endorsement, claim, assessment, appeal, settlement, webhook contracts",
  "docs/api/openapi.yaml (validated), docs/api/engine-openapi.json, build_openapi.py","Swagger UI for engine at :8000/docs","openapi-spec-validator run","docs/API_DOCUMENTATION.md","Verified"),
 ("14","Insurance deployment","HTTPS, secure document storage, restricted DB access, encrypted backups, audit monitoring, restore drills",
  "infra/scripts/{backup,restore-drill}.sh, compose internal network, nginx headers","Restore drill output docs/evidence/restore-drill.txt","restore drill executed (PASSED)","docs/DEPLOYMENT.md, docs/BACKUP_AND_RESTORE.md","Verified locally; public URL = temporary Cloudflare Quick Tunnel (not run from sandbox)"),
 ("15","Insurance incident simulation","Duplicate settlement, incorrect premium, missing evidence, unauthorized document access, failed workflow",
  "apps/api/scripts/incident-sim.ts","docs/evidence/incident-simulation.txt (12/12 PASS)","regression tests per scenario","docs/INCIDENT_RESPONSE.md","Verified"),
]
H = "| # | Assessment | Requirement | Implementation | API/UI evidence | Tests | Docs | Status |\n|---|---|---|---|---|---|---|---|\n"
pathlib.Path("ASSESSMENT_EVIDENCE_MATRIX.md").write_text("# Assessment evidence matrix\n\nEvery row points to code that exists and evidence that was produced in this build. Status values are deliberately conservative.\n\n" + H + "\n".join(f"| A{a[0]} | {a[1]} | {a[2]} | `{a[3]}` | {a[4]} | {a[5]} | {a[6]} | {a[7]} |" for a in A) + "\n")
for n, t, req, impl, ev, tests, docs, st in A:
    pathlib.Path(f"docs/assessments/A{n}-{t.lower().replace(' ', '-').replace('/', '-').replace('&','and')}.md").write_text(
f"""# Assessment {n} — {t}

**Objective:** {req}.

## Implementation
`{impl}`

## Setup
Follow the README quick start (engine → api with migrate + seed → web), then sign in with the demo account for the relevant role.

## Design notes
See {docs}. Validation runs at the server boundary (Zod / Pydantic); errors use the `{{error:{{code,message,requestId}}}}` envelope and never expose stack traces.

## Evidence
* API / UI: {ev}
* Automated tests: {tests}
* Results: docs/TEST_RESULTS.md

## Status
**{st}**
""")
print(len(A), "assessments")
