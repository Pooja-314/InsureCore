# GitHub security checklist

- [x] `.gitignore` excludes `.env*` (except `.env.example`), storage, outbox, backups, dumps, keys, build output, generated Prisma client
- [x] No real secrets committed; `apps/api/.env` verified ignored (`git check-ignore`)
- [x] Secret scan run (detect-secrets); all hits are reviewed test/CI/demo-only values, allowlisted in `.gitleaks.toml`
- [x] gitleaks runs on every PR/push (`ci.yml` → `secrets`)
- [x] Dependabot for npm (api, web), pip, GitHub Actions
- [x] `npm audit` / `pip-audit` gates in CI; current result 0 known vulnerabilities
- [x] Workflows use least-privilege `permissions:`
- [x] CODEOWNERS on rating rules, migrations, money paths, workflows
- [x] Production boot refuses placeholder secrets
- [x] Synthetic data only; demo credentials documented as dev-only
- [ ] **Owner action:** enable branch protection on `main` (GIT_GOVERNANCE.md has the JSON/CLI)
- [ ] **Owner action:** create `staging` and `production` environments; add required reviewer to `production`
- [ ] **Owner action:** enable GitHub secret scanning + push protection and Dependabot alerts (Settings → Code security)
- [ ] **Owner action:** create labels `rating-review-approved`, `migration-reviewed`, `rating-change`, `bug`
