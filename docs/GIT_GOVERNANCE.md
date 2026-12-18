# Git change governance (Assessment 10)

## Branch model
`main` is protected. Work happens on `feat/*`, `fix/*` and `rules/*` branches, merged by PR (squash). Releases are tags `vMAJOR.MINOR.PATCH` that trigger `release.yml`.

## Protected-branch configuration (apply in GitHub → Settings → Branches → `main`)
GitHub can't be configured from this repository's files, so apply these settings manually (free for public repos):
* Require a pull request before merging, with 1 approval
* Require review from Code Owners (`.github/CODEOWNERS` covers `rules.py`, `engine.py`, `prisma/`, `finance.ts`, `workflow.ts`, `.github/`)
* Dismiss stale approvals on new commits
* Require status checks: `Engine…`, `API…`, `Web…`, `End-to-end…`, `Docker image build`, `Secret scan`, `Issue traceability`, `Rating/eligibility & migration review gate`
* Require branches to be up to date; require linear history; block force pushes and deletions
* Environments: `production` → required reviewer (approval-controlled release); `staging` → no reviewer

CLI equivalent (owner token):
```bash
gh api -X PUT repos/Pooja-314/InsureCore/branches/main/protection --input - <<'JSON'
{"required_status_checks":{"strict":true,"contexts":["Engine (calculations + analytics)","API (lint, types, migrations, integration tests)","Web (lint, types, unit tests, build)","Secret scan","Issue traceability","Rating/eligibility & migration review gate"]},
 "enforce_admins":true,"required_pull_request_reviews":{"required_approving_review_count":1,"require_code_owner_reviews":true,"dismiss_stale_reviews":true},
 "restrictions":null,"required_linear_history":true,"allow_force_pushes":false,"allow_deletions":false}
JSON
```

## Reviewed rating and eligibility changes
`governance.yml` fails a PR that touches `apps/engine/app/rules.py` or `engine.py` without the `rating-review-approved` label, and fails any PR that edits or removes an existing rule-version line (versions are immutable). Use the "Rating / eligibility rule change" issue template to record business justification and sample premium impact.

## Migration review
PRs touching `apps/api/prisma/migrations/` need the `migration-reviewed` label. Edits or deletions of committed migrations are rejected. CI applies migrations to a fresh DB and checks for schema drift.

## Issue traceability
Every PR must reference an issue (`Closes #n` / `Refs #n`), checked by CI. Commits use conventional prefixes (`feat:`, `fix:`, `docs:`, `test:`, `ci:`).

## Release tags
`git tag -a v1.0.0 -m "InsureCore 1.0.0" && git push origin v1.0.0` → builds and pushes images to GHCR, staging job, then a **production job that waits for environment approval**, then a GitHub Release with generated notes.
