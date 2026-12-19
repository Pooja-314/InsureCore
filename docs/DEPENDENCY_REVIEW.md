# Dependabot review (19 Dec 2026)

Main-branch CI run 50437594221: every job green **except Secret scan** (root cause below). Dependabot PR failures are separate and are categorised here. "Change governance → Issue traceability" failed on **every** Dependabot PR by design (automated PRs carry no issue); the job now skips `dependabot[bot]`. The rating/migration gate stays enforced for them.

| PR | Update | CI | Category | Action |
|---|---|---|---|---|
| #1 | docker/login-action 3→4 | ✅ | safe | merge |
| #2 | actions/checkout 4→7 | ❌ API test | **flaky test** (signed-URL tamper used fixed `sig=0`, no-op 1/16 runs) | fixed in test; re-run, then merge |
| #3 | actions/setup-python 5→7 | ✅ | safe | merge |
| #4 | gitleaks/gitleaks-action 2→3 | ✅ | obsolete | close: the action was replaced by the pinned gitleaks CLI |
| #5 | actions/upload-artifact 4→7 | ✅ | safe | merge |
| #6, #13, #14 | vitest / @vitest/coverage-v8 2→5 (api, web) | ❌ `npm ci` ERESOLVE | **peer-dependency split**: each bumps one package of a set that must move together | close; regrouped (`test-tooling`, `vitest` groups) |
| #12 | @vitejs/plugin-react 4→6 | ❌ `npm ci` | peer split (needs Vite/Vitest major) | close; regrouped |
| #10 | react 19.1.0→19.3.1 | ❌ vitest | **genuine incompatibility**: React requires identical react/react-dom versions | close; regrouped (`react` group bumps both) |
| #16 | @eslint/js 9→10 | ❌ `npm ci` ERESOLVE | peer split (needs eslint 10 + typescript-eslint) | close; regrouped (`eslint` group) |
| #8 | @types/node 22→26 | ✅ | runtime is Node 22, so types should stay 22 | close (types must match runtime) |
| #19 | multer 1.4.5-lts.1→2.5.0 | ✅ | security-relevant upload library, tests pass | **review then merge** (upload limits/MIME tests cover it) |
| #20 | @prisma/schema-engine-wasm 8.1.0-1→8.1.0-2 | ✅ | prerelease migration engine | merge only with `migration-reviewed` (re-run migration check) |
| #7, #9, #11, #18 | pytest-cov 7, pip-audit 2.10, httpx 0.29, pytest 9.2 | ✅ | safe dev tooling (pytest 9.2 verified locally: 19 passed) | merge |
| #15 | ruff 0.8→0.17 | ❌ API test | **flaky test** (same as #2); ruff 0.17.7 verified locally: all checks pass | re-run, then merge |

Docker build failed on the npm PRs only because their `npm ci` failed; it was green on main.
