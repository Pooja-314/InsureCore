# Final demo checklist (≈15 min)

- [ ] `docker compose ps` all healthy · `curl localhost:8080/ready` → ready (or native: engine, api, worker, web running)
- [ ] Seed loaded (`Seeded. Demo password…`)
- [ ] **Policyholder (asha)**: dashboard KPIs → policy detail (masked ID, coverages) → New claim → status *Documents required* → upload PDF → *Submitted*
- [ ] **Agent (vikram)**: Customers (masked IDs) → New quote → premium breakdown with rule version → Submit for underwriting
- [ ] **Underwriter (arjun)**: Underwriting workbench → approve quote with note → endorsements / renewals tabs
- [ ] **Agent**: Issue policy (confirmation dialog) → policy created once
- [ ] **Claims officer (kavya)**: queue → assign → assessment (eligibility card) → approve → settlement created; try approving twice → 409
- [ ] **Claims officer (dev)**: appeal review (four-eyes: kavya cannot decide her own rejection's appeal)
- [ ] **Finance (sara)**: Settlements → Process payout → COMPLETED; FAILED (`.13`) settlement → retry stays FAILED; reconciliation ✅
- [ ] **Admin**: users (deactivate → sessions revoked), role matrix toggle, product rule-version activation, audit trail, failed job retry
- [ ] Reports: analytics charts, anomaly indicators labelled "human investigation only"
- [ ] Security: open another customer's claim URL → *Claim not found*; dark mode; keyboard navigation (skip link, dialogs with Esc)
- [ ] Run `npx tsx scripts/incident-sim.ts` live → 12 PASS
- [ ] Optional public link: `cloudflared tunnel --url http://localhost:8080`
