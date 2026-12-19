/**
 * Synthetic demo dataset. All people, IDs and amounts are fictional.
 * Requires the engine (ENGINE_URL) so every premium/eligibility value is computed by the real rules.
 * Re-runnable: wipes business tables first (never run against production).
 */
import bcrypt from "bcryptjs";
import { config } from "../src/config.js";
import { encryptField, sha256 } from "../src/lib/crypto.js";
import { prisma } from "../src/lib/prisma.js";
import { engineCall, storage } from "../src/integrations/index.js";

// Production refuses unless the operator explicitly opts in for a public demo (ALLOW_DEMO_SEED=true).
if (config.NODE_ENV === "production" && process.env.ALLOW_DEMO_SEED !== "true") throw new Error("Refusing to seed production");
const IF_EMPTY = process.argv.includes("--if-empty"); // boot-time mode: never wipe an existing dataset
export const DEMO_PASSWORD = "InsureCore@2026";

const PERMS: Record<string, string[]> = {
  POLICYHOLDER: ["quote:create", "quote:read", "policy:read", "policy:issue", "endorsement:request", "renewal:request", "claim:submit", "claim:read", "appeal:file", "document:upload", "document:read", "customer:read"],
  AGENT: ["quote:create", "quote:read", "policy:read", "policy:issue", "endorsement:request", "renewal:request", "claim:submit", "claim:read", "document:upload", "document:read", "customer:read", "customer:manage"],
  UNDERWRITER: ["quote:read", "quote:decide", "policy:read", "endorsement:request", "endorsement:decide", "renewal:request", "renewal:decide", "customer:read", "document:read", "analytics:read"],
  CLAIMS_OFFICER: ["claim:read", "claim:assign", "claim:assess", "claim:decide", "appeal:decide", "document:upload", "document:read", "document:delete", "policy:read", "customer:read", "analytics:read"],
  FINANCE_OFFICER: ["settlement:read", "settlement:process", "claim:read", "policy:read", "analytics:read"],
  ADMIN: ["user:manage", "audit:read", "product:manage", "analytics:read", "quote:read", "policy:read", "claim:read", "settlement:read", "customer:read", "document:read", "endorsement:request", "renewal:request", "appeal:decide"],
};
const DESCR: Record<string, string> = { POLICYHOLDER: "Customer who holds policies", AGENT: "Sells and services policies", UNDERWRITER: "Evaluates risk and approves cover",
  CLAIMS_OFFICER: "Investigates and decides claims", FINANCE_OFFICER: "Processes settlements", ADMIN: "Platform administration" };

const d = (offsetDays: number) => new Date(new Date(Date.now() + offsetDays * 86400_000).toISOString().slice(0, 10));
const iso = (x: Date) => x.toISOString().slice(0, 10);
let seq = 1000;
const num = (p: string) => `${p}-2026-${++seq}`;
// Minimal valid PDF so evidence files pass magic-byte validation.
const pdf = (title: string) => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 144]/Contents 4 0 R/Resources<</Font<</F1<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>>>>>>>endobj 4 0 obj<</Length 60>>stream\nBT /F1 12 Tf 20 70 Td (SYNTHETIC: ${title.replace(/[()]/g, "")}) Tj ET\nendstream endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n${" ".repeat(1024)}`);

async function main() {
  if (IF_EMPTY && (await prisma.user.count()) > 0) return console.log("Seed skipped: database already has data");
  // Free-tier engine may be cold (~1 min spin-up): wait before the first rating call.
  for (let i = 0; i < 24; i++) {
    if (await fetch(`${config.ENGINE_URL}/health`, { signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false)) break;
    if (i === 23) throw new Error("engine unreachable; seed aborted before any change");
    await new Promise((r) => setTimeout(r, 5000));
  }
  // Wipe (audit trigger must be bypassed for reseed only).
  await prisma.$executeRawUnsafe(`ALTER TABLE "AuditLog" DISABLE TRIGGER audit_log_no_mutation`);
  const tables = ["StoredObject", "AuditLog", "IdempotencyRecord", "IntegrationEvent", "JobRecord", "Notification", "Payment", "Settlement", "Appeal", "Assessment", "Document", "ClaimEvent", "Claim",
    "Renewal", "Endorsement", "InsuredParty", "Policy", "Quote", "RatingRuleVersion", "Coverage", "Product", "Customer", "RefreshToken", "User", "RolePermission", "Permission", "Role"];
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t}"`).join(",")} RESTART IDENTITY CASCADE`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "AuditLog" ENABLE TRIGGER audit_log_no_mutation`);

  const allPerms = [...new Set(Object.values(PERMS).flat())];
  await prisma.permission.createMany({ data: allPerms.map((key) => ({ key })) });
  const perms = new Map((await prisma.permission.findMany()).map((p) => [p.key, p.id]));
  const roles: Record<string, string> = {};
  for (const [name, keys] of Object.entries(PERMS)) {
    const r = await prisma.role.create({ data: { name: name as never, description: DESCR[name], permissions: { create: keys.map((k) => ({ permissionId: perms.get(k)! })) } } });
    roles[name] = r.id;
  }

  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const mk = (email: string, fullName: string, role: string) => prisma.user.create({ data: { email, fullName, passwordHash: hash, roleId: roles[role] } });
  const [ph1, ph2, ph3, agent, agent2, uw, co, co2, fo, adm] = await Promise.all([
    mk("asha.policyholder@demo.insurecore.test", "Asha Verma", "POLICYHOLDER"), mk("rohan.policyholder@demo.insurecore.test", "Rohan Mehta", "POLICYHOLDER"),
    mk("meera.policyholder@demo.insurecore.test", "Meera Iyer", "POLICYHOLDER"), mk("vikram.agent@demo.insurecore.test", "Vikram Rao", "AGENT"),
    mk("neha.agent@demo.insurecore.test", "Neha Kapoor", "AGENT"), mk("arjun.underwriter@demo.insurecore.test", "Arjun Nair", "UNDERWRITER"),
    mk("kavya.claims@demo.insurecore.test", "Kavya Reddy", "CLAIMS_OFFICER"), mk("dev.claims@demo.insurecore.test", "Dev Malhotra", "CLAIMS_OFFICER"),
    mk("sara.finance@demo.insurecore.test", "Sara Thomas", "FINANCE_OFFICER"), mk("admin@demo.insurecore.test", "Platform Admin", "ADMIN"),
  ]);

  const PRODUCTS = [
    { code: "MOTOR", name: "DriveSecure Motor", description: "Comprehensive private car cover: own damage, theft and third-party liability.", cov: [{ code: "OWN_DAMAGE", name: "Own damage", limit: "1500000", ded: "5000", ex: ["DRUNK_DRIVING", "RACING"] }, { code: "THIRD_PARTY", name: "Third-party liability", limit: "750000", ded: "0", ex: [] }], versions: ["2026.1", "2026.2"] },
    { code: "HEALTH", name: "CarePlus Health", description: "Individual and family floater hospitalisation cover.", cov: [{ code: "HOSPITAL", name: "Hospitalisation", limit: "1000000", ded: "10000", ex: ["COSMETIC"] }], versions: ["2026.1"] },
    { code: "HOME", name: "HomeShield", description: "Building and contents protection against fire, flood and burglary.", cov: [{ code: "BUILDING", name: "Building", limit: "8000000", ded: "10000", ex: ["WAR"] }, { code: "CONTENTS", name: "Contents", limit: "1500000", ded: "5000", ex: [] }], versions: ["2026.1"] },
    { code: "TRAVEL", name: "GlobeTrot Travel", description: "Trip cancellation, medical emergencies and baggage loss abroad.", cov: [{ code: "MEDICAL_ABROAD", name: "Medical abroad", limit: "2000000", ded: "2500", ex: ["ADVENTURE_SPORTS"] }], versions: ["2026.1"] },
  ];
  const products: Record<string, string> = {};
  for (const p of PRODUCTS) {
    const r = await prisma.product.create({ data: { code: p.code, name: p.name, description: p.description,
      coverages: { create: p.cov.map((c) => ({ code: c.code, name: c.name, limitAmount: c.limit, deductible: c.ded, exclusions: c.ex })) },
      ruleVersions: { create: p.versions.map((v, i) => ({ version: v, isActive: i === p.versions.length - 1, changeRef: `GOV-${p.code}-${v}`, approvedBy: "arjun.underwriter@demo.insurecore.test" })) } } });
    products[p.code] = r.id;
  }

  const cust = (u: { id: string } | null, fullName: string, email: string, phone: string, dob: string, nid: string, agentId: string | null) =>
    prisma.customer.create({ data: { userId: u?.id ?? null, fullName, email, phone, dateOfBirth: new Date(dob), nationalIdEnc: encryptField(nid), nationalIdLast4: nid.slice(-4), agentId, kycStatus: "MOCK_VERIFIED" } });
  const c1 = await cust(ph1, "Asha Verma", "asha.policyholder@demo.insurecore.test", "+919800000001", "1990-04-12", "SYNTH1000AV01", agent.id);
  const c2 = await cust(ph2, "Rohan Mehta", "rohan.policyholder@demo.insurecore.test", "+919800000002", "1982-09-30", "SYNTH1000RM02", agent.id);
  const c3 = await cust(ph3, "Meera Iyer", "meera.policyholder@demo.insurecore.test", "+919800000003", "1968-01-21", "SYNTH1000MI03", agent2.id);
  const c4 = await cust(null, "Kabir Singh", "kabir.prospect@demo.insurecore.test", "+919800000004", "2001-07-08", "SYNTH1000KS04", agent.id);
  const c5 = await cust(null, "Lata Bose", "lata.prospect@demo.insurecore.test", "+919800000005", "1955-11-02", "SYNTH1000LB05", agent2.id);

  const age = (dob: Date) => Math.floor((Date.now() - dob.getTime()) / (365.2425 * 86400_000));
  async function quote(c: typeof c1, product: string, si: string, ded: string, status: string, assetAge = 2, priorClaims = 0, version?: string) {
    const inputs = { product, sum_insured: si, deductible: ded, driver_age: age(c.dateOfBirth), asset_age: assetAge, prior_claims: priorClaims, term_days: 365,
      rule_version: version ?? PRODUCTS.find((p) => p.code === product)!.versions.at(-1) };
    const calc = await engineCall<{ rule_version: string; net_premium: string; tax: string; gross_premium: string; breakdown: object[] }>("/api/v1/premium/calculate", inputs);
    return prisma.quote.create({ data: { number: num("QT"), customerId: c.id, productId: products[product], createdById: agent.id, status: status as never, inputs, ruleVersion: calc.rule_version,
      netPremium: calc.net_premium, tax: calc.tax, grossPremium: calc.gross_premium, breakdown: calc.breakdown, sumInsured: si, deductible: ded,
      ...(status !== "DRAFT" && status !== "SUBMITTED" ? { underwriterId: uw.id, decidedAt: d(-60), decisionNote: status === "REJECTED" ? "Risk outside appetite: high prior claim frequency" : "Standard risk, approved", riskScore: priorClaims * 20 } : {}) } });
  }
  async function policy(q: Awaited<ReturnType<typeof quote>>, eff: Date, status = "ACTIVE") {
    const product = PRODUCTS.find((p) => p.code === Object.entries(products).find(([, id]) => id === q.productId)![0])!;
    return prisma.policy.create({ data: { number: num("POL"), quoteId: q.id, customerId: q.customerId, productId: q.productId, status: status as never, effectiveDate: eff,
      expiryDate: new Date(eff.getTime() + 364 * 86400_000), sumInsured: q.sumInsured, deductible: q.deductible, premium: q.grossPremium, ruleVersion: q.ruleVersion,
      exclusions: product.cov.flatMap((c) => c.ex) } });
  }

  // Quotes in every state
  await quote(c4, "MOTOR", "650000", "5000", "DRAFT", 1);
  await quote(c4, "TRAVEL", "500000", "2500", "SUBMITTED");
  await quote(c5, "HEALTH", "800000", "10000", "SUBMITTED", 0, 1);
  await quote(c2, "MOTOR", "900000", "0", "REJECTED", 10, 3);
  const qApproved = await quote(c5, "HOME", "6000000", "10000", "APPROVED", 25);
  void qApproved;

  // Policies: active, expiring soon, expired, old rule version (reproducibility)
  const pMotor = await policy(await quote(c1, "MOTOR", "800000", "5000", "ISSUED", 3, 0, "2026.1"), d(-200));
  const pHealth = await policy(await quote(c1, "HEALTH", "1000000", "10000", "ISSUED", 0), d(-330)); // expiring in ~35 days
  const pHome = await policy(await quote(c2, "HOME", "7500000", "10000", "ISSUED", 12), d(-120));
  const pTravelOld = await policy(await quote(c2, "TRAVEL", "1000000", "2500", "ISSUED"), d(-420), "EXPIRED");
  const pMotor3 = await policy(await quote(c3, "MOTOR", "1200000", "10000", "ISSUED", 6, 1), d(-90));
  const pHealth3 = await policy(await quote(c3, "HEALTH", "1500000", "25000", "ISSUED", 0), d(-250));
  await prisma.insuredParty.createMany({ data: [{ policyId: pHealth.id, fullName: "Ira Verma", relationship: "CHILD", dateOfBirth: new Date("2018-05-05") }, { policyId: pHealth3.id, fullName: "Ravi Iyer", relationship: "SPOUSE", dateOfBirth: new Date("1965-03-03") }] });

  // Endorsements & renewals
  await prisma.endorsement.create({ data: { policyId: pMotor.id, requestedById: ph1.id, type: "SUM_INSURED_CHANGE", changes: { sumInsured: "900000.00" }, premiumDelta: "1950.00" } });
  await prisma.endorsement.create({ data: { policyId: pHome.id, requestedById: agent.id, type: "CONTACT_CHANGE", changes: { phone: "+919811111112" }, status: "APPROVED", reviewedById: uw.id, reviewNote: "Verified", decidedAt: d(-10) } });
  await prisma.renewal.create({ data: { policyId: pHealth.id, requestedById: ph1.id, quotedPremium: "29500.00", ruleVersion: "2026.1" } });

  // Claims in every workflow state, with real engine eligibility
  async function claim(p: typeof pMotor, custId: string, userId: string, cause: string, amount: string, incident: Date, path_: string[], opts: { assignee?: string; docs?: number; approved?: string } = {}) {
    const el = await engineCall<{ eligible: boolean; payable_amount: string; reasons: string[] }>("/api/v1/eligibility/claim", { product: (await prisma.product.findUniqueOrThrow({ where: { id: p.productId } })).code,
      rule_version: p.ruleVersion, policy_status: p.status, effective_date: iso(p.effectiveDate), expiry_date: iso(p.expiryDate), incident_date: iso(incident), claim_amount: amount,
      coverage_limit: p.sumInsured.toFixed(2), deductible: p.deductible.toFixed(2), cause, policy_exclusions: p.exclusions });
    const c = await prisma.claim.create({ data: { number: num("CLM"), policyId: p.id, customerId: custId, cause, incidentDate: incident, description: `Synthetic ${cause.toLowerCase().replace(/_/g, " ")} claim for demonstration.`,
      claimedAmount: amount, dedupeKey: sha256([p.id, iso(incident), cause, amount].join("|")), eligibility: el, status: path_.at(-1) as never, submittedAt: new Date(incident.getTime() + 2 * 86400_000),
      assigneeId: opts.assignee ?? null, approvedAmount: opts.approved ?? null, decidedAt: path_.some((s) => ["APPROVED", "REJECTED"].includes(s)) ? new Date(incident.getTime() + (6 + path_.length) * 86400_000) : null } });
    let prev: string | null = null;
    for (const [i, s] of path_.entries()) {
      await prisma.claimEvent.create({ data: { claimId: c.id, fromStatus: prev as never, toStatus: s as never, actorId: ["SUBMITTED", "DOCUMENTS_REQUIRED", "APPEALED"].includes(s) ? userId : (opts.assignee ?? fo.id), createdAt: new Date(incident.getTime() + (2 + i) * 86400_000), note: s === "REJECTED" ? el.reasons.join("; ") || "Not covered" : null } });
      prev = s;
    }
    for (let i = 0; i < (opts.docs ?? 0); i++) {
      const key = `seed/${c.id}-${i}.pdf`;
      const buf = pdf(`${c.number} evidence ${i + 1}`);
      await storage.put(key, buf);
      await prisma.document.create({ data: { kind: "CLAIM_EVIDENCE", claimId: c.id, uploadedById: userId, originalName: `evidence-${i + 1}.pdf`, storageKey: key, mimeType: "application/pdf", sizeBytes: buf.length, sha256: sha256(buf) } });
    }
    if (path_.includes("ASSESSMENT_IN_PROGRESS")) await prisma.assessment.create({ data: { claimId: c.id, officerId: opts.assignee!, recommendation: el.eligible ? "APPROVE" : "REJECT", notes: "Evidence reviewed against policy schedule and exclusions.", eligibility: el, payableAmount: el.payable_amount } });
    return { c, el };
  }
  const S = ["SUBMITTED"];
  await claim(pMotor, c1.id, ph1.id, "COLLISION", "42000.00", d(-12), [...S, "DOCUMENTS_REQUIRED"]); // missing evidence scenario
  await claim(pHome, c2.id, ph2.id, "WATER_DAMAGE", "185000.00", d(-9), [...S, "DOCUMENTS_REQUIRED", "SUBMITTED"], { docs: 2 }); // ready for assignment
  await claim(pMotor3, c3.id, ph3.id, "THEFT", "310000.00", d(-25), [...S, "DOCUMENTS_REQUIRED", "SUBMITTED", "UNDER_REVIEW"], { assignee: co.id, docs: 3 });
  await claim(pHealth3, c3.id, ph3.id, "HOSPITALISATION", "96000.00", d(-30), [...S, "DOCUMENTS_REQUIRED", "SUBMITTED", "UNDER_REVIEW", "ASSESSMENT_IN_PROGRESS"], { assignee: co.id, docs: 2 });
  const rej = await claim(pMotor, c1.id, ph1.id, "RACING", "120000.00", d(-50), [...S, "DOCUMENTS_REQUIRED", "SUBMITTED", "UNDER_REVIEW", "ASSESSMENT_IN_PROGRESS", "REJECTED"], { assignee: co.id, docs: 1 });
  const app = await claim(pHome, c2.id, ph2.id, "WEAR_AND_TEAR", "60000.00", d(-60), [...S, "DOCUMENTS_REQUIRED", "SUBMITTED", "UNDER_REVIEW", "ASSESSMENT_IN_PROGRESS", "REJECTED", "APPEALED"], { assignee: co.id, docs: 1 });
  await prisma.appeal.create({ data: { claimId: app.c.id, filedById: ph2.id, reason: "The damage was caused by a burst pipe, not gradual wear. Plumber report attached." } });
  void rej;
  const toSettle = [...S, "DOCUMENTS_REQUIRED", "SUBMITTED", "UNDER_REVIEW", "ASSESSMENT_IN_PROGRESS", "APPROVED", "SETTLEMENT_PENDING"];
  const pend = await claim(pHealth, c1.id, ph1.id, "HOSPITALISATION", "54000.00", d(-70), toSettle, { assignee: co2.id, docs: 2, approved: "44000.00" });
  await prisma.settlement.create({ data: { claimId: pend.c.id, amount: "44000.00", idempotencyKey: `settle_${pend.c.id}` } });
  const failAmt = await claim(pMotor3, c3.id, ph3.id, "FLOOD", "75010.13", d(-45), toSettle, { assignee: co2.id, docs: 1, approved: "65010.13" }); // .13 => sandbox decline
  const sf = await prisma.settlement.create({ data: { claimId: failAmt.c.id, amount: "65010.13", status: "FAILED", idempotencyKey: `settle_${failAmt.c.id}` } });
  await prisma.payment.create({ data: { settlementId: sf.id, provider: "sandbox-pay", status: "FAILED", attempts: 1, lastError: "declined by provider" } });
  const done = await claim(pHome, c2.id, ph2.id, "FIRE", "250000.00", d(-100), [...toSettle, "SETTLEMENT_PROCESSING", "SETTLED"], { assignee: co.id, docs: 3, approved: "240000.00" });
  const ss = await prisma.settlement.create({ data: { claimId: done.c.id, amount: "240000.00", status: "COMPLETED", idempotencyKey: `settle_${done.c.id}`, financeOfficerId: fo.id, completedAt: d(-60) } });
  await prisma.payment.create({ data: { settlementId: ss.id, provider: "sandbox-pay", providerRef: "sbx_seed_0001", status: "SUCCEEDED", attempts: 1 } });
  const closed = await claim(pTravelOld, c2.id, ph2.id, "BAGGAGE_LOSS", "32000.00", d(-380), [...toSettle, "SETTLEMENT_PROCESSING", "SETTLED", "CLOSED"], { assignee: co2.id, docs: 1, approved: "29500.00" });
  const sc = await prisma.settlement.create({ data: { claimId: closed.c.id, amount: "29500.00", status: "COMPLETED", idempotencyKey: `settle_${closed.c.id}`, financeOfficerId: fo.id, completedAt: d(-350) } });
  await prisma.payment.create({ data: { settlementId: sc.id, provider: "sandbox-pay", providerRef: "sbx_seed_0002", status: "SUCCEEDED", attempts: 1 } });

  await prisma.jobRecord.create({ data: { queue: "notify", jobKey: "notify:seed-failed", payload: { notificationId: "missing" }, status: "FAILED", attempts: 5, lastError: "sandbox SMTP unreachable (seeded failure scenario)" } });
  await prisma.notification.createMany({ data: [
    { userId: ph1.id, channel: "in_app", subject: "Evidence needed", body: "Upload photos and the repair estimate for your collision claim.", status: "DELIVERED" },
    { userId: ph2.id, channel: "in_app", subject: "Claim paid", body: "Your fire claim settlement was issued (sandbox).", status: "DELIVERED" },
  ] });
  await prisma.auditLog.create({ data: { action: "seed.completed", entity: "System", entityId: "seed", data: { at: new Date().toISOString() } } });
  console.log(`Seeded. Demo password for every account: ${DEMO_PASSWORD}`);
}

main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
