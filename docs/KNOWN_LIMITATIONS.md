# Known limitations (honest list)

1. **Docker images are built in CI, not in the authoring sandbox.** CI run 50437594221 built every image on main. The CI Docker job now also starts the stack and checks `/ready`, seeding and login. Docker Hub was blocked by the sandbox's network policy. The compose file validates, and every service was run and tested natively (same commands the containers run). The CI `docker` job builds the images.
2. **Not pushed to GitHub from the build session.** The session had no write access to `Pooja-314/InsureCore` (Claude GitHub App not installed). The repo is delivered as a zip with full git history and a `v1.0.0` tag; push with `git push -u origin main --tags`.
3. **No permanent public hosting.** No provider meets the strict ₹0 / no-card rule for this stack (see DEPLOYMENT.md). A Cloudflare Quick Tunnel gives a temporary HTTPS demo URL.
4. **Sandbox/mock integrations.** Payment, email, SMS = sandbox; identity verification = mock; no antivirus scanning of uploads.
5. **Rate-limit store is in-memory** (per API instance). Use a Redis store for multiple replicas.
6. **Commission** shown to agents is a flat demo 10% of written premium.
7. **Frontend unit coverage is 46.6%** of lib/components. Page-level behaviour is covered by the Playwright suite instead.
8. **Rule versions are code**, so a new version needs an engine deploy. This is a deliberate choice for review/traceability; admins only *activate* deployed versions.
9. **Single-currency (INR), single-tenant.**
10. **GitHub branch protection and environment approvals** must be enabled by the repository owner in Settings (instructions + CLI in GIT_GOVERNANCE.md).
