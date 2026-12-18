import crypto from "node:crypto";
import { Router, type Request } from "express";
import { z } from "zod";
import { engineCall } from "../integrations/index.js";
import { audit } from "../lib/audit.js";
import { can, customerScope, isStaff, type AuthUser } from "../lib/auth.js";
import { encryptField, maskPhone } from "../lib/crypto.js";
import { AppError, Page, ah, conflict, notFound, paged, parse, skipTake } from "../lib/http.js";
import { idempotent } from "../lib/idempotency.js";
import { Prisma, prisma } from "../lib/prisma.js";

export const insurance = Router();
const Money = z.coerce.number().positive().max(1e11).transform((n) => n.toFixed(2));
const ref = (p: string) => `${p}-${new Date().getFullYear()}-${crypto.randomInt(100000, 999999)}`;
const ageOn = (dob: Date, on = new Date()) => Math.floor((on.getTime() - dob.getTime()) / (365.2425 * 86400_000));
const day = (d: Date) => d.toISOString().slice(0, 10);

interface Premium { rule_version: string; net_premium: string; tax: string; gross_premium: string; breakdown: object[] }

/** Phone is masked for back-office roles that don't need it; national ID is never returned in clear. */
export function presentCustomer<T extends { phone: string; nationalIdEnc?: string; nationalIdLast4: string }>(c: T, u: AuthUser) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { nationalIdEnc, ...rest } = c;
  const seePhone = ["POLICYHOLDER", "AGENT", "ADMIN"].includes(u.role);
  return { ...rest, phone: seePhone ? c.phone : maskPhone(c.phone), nationalId: `XXXX-XXXX-${c.nationalIdLast4}` };
}

export async function loadCustomer(id: string, u: AuthUser) {
  const c = await prisma.customer.findFirst({ where: { id, ...customerScope(u) } });
  if (!c) throw notFound("Customer"); // 404 not 403: don't leak existence
  return c;
}
export async function loadPolicy(id: string, u: AuthUser) {
  const p = await prisma.policy.findFirst({ where: { id, customer: customerScope(u) }, include: { product: true, customer: true } });
  if (!p) throw notFound("Policy");
  return p;
}

// ---------- Products & coverage ----------
insurance.get("/products", ah(async (_req, res) => {
  res.json({ data: await prisma.product.findMany({ where: { isActive: true }, include: { coverages: true, ruleVersions: { orderBy: { createdAt: "desc" } } }, orderBy: { name: "asc" } }) });
}));

insurance.patch("/products/:id", can("product:manage"), ah(async (req, res) => {
  const b = parse(z.object({ name: z.string().min(2).max(80).optional(), description: z.string().max(500).optional(), isActive: z.boolean().optional() }), req.body);
  const p = await prisma.$transaction(async (tx) => {
    const p = await tx.product.update({ where: { id: req.params.id }, data: b });
    await audit(tx, req, "product.update", "Product", p.id, b);
    return p;
  });
  res.json({ data: p });
}));

insurance.patch("/coverages/:id", can("product:manage"), ah(async (req, res) => {
  const b = parse(z.object({ limitAmount: Money.optional(), deductible: z.coerce.number().min(0).transform((n) => n.toFixed(2)).optional(), exclusions: z.array(z.string().regex(/^[A-Z_]{2,40}$/)).max(30).optional() }), req.body);
  const c = await prisma.$transaction(async (tx) => {
    const c = await tx.coverage.update({ where: { id: req.params.id }, data: b });
    await audit(tx, req, "coverage.update", "Coverage", c.id, b);
    return c;
  });
  res.json({ data: c });
}));

insurance.post("/products/:id/rule-versions/:version/activate", can("product:manage"), ah(async (req, res) => {
  const rules = await engineCall<Record<string, { versions: string[] }>>("/api/v1/rules");
  const product = await prisma.product.findUniqueOrThrow({ where: { id: req.params.id } });
  if (!rules[product.code]?.versions.includes(req.params.version)) throw new AppError(422, "UNKNOWN_RULE_VERSION", "Version not deployed in engine");
  await prisma.$transaction(async (tx) => {
    await tx.ratingRuleVersion.updateMany({ where: { productId: product.id }, data: { isActive: false } });
    await tx.ratingRuleVersion.upsert({ where: { productId_version: { productId: product.id, version: req.params.version } }, update: { isActive: true },
      create: { productId: product.id, version: req.params.version, isActive: true, changeRef: "admin-activation", approvedBy: req.user!.email } });
    await audit(tx, req, "rule_version.activate", "Product", product.id, { version: req.params.version });
  });
  res.json({ data: { product: product.code, activeVersion: req.params.version } });
}));

// ---------- Customers ----------
insurance.get("/customers", can("customer:read"), ah(async (req, res) => {
  const p = parse(Page, req.query);
  const where = { ...customerScope(req.user!), ...(p.q ? { OR: [{ fullName: { contains: p.q, mode: "insensitive" as const } }, { email: { contains: p.q, mode: "insensitive" as const } }] } : {}) };
  const out = await paged(p, prisma.customer.count({ where }), prisma.customer.findMany({ where, ...skipTake(p), orderBy: { createdAt: p.sort },
    include: { _count: { select: { policies: true, claims: true, quotes: true } } } }));
  res.json({ ...out, data: out.data.map((c) => presentCustomer(c, req.user!)) });
}));

insurance.get("/customers/:id", can("customer:read"), ah(async (req, res) => {
  res.json({ data: presentCustomer(await loadCustomer(req.params.id, req.user!), req.user!) });
}));

insurance.post("/customers", can("customer:manage"), ah(async (req, res) => {
  const b = parse(z.object({ fullName: z.string().min(2).max(100), email: z.string().email().toLowerCase(), phone: z.string().regex(/^\+?\d{10,15}$/),
    dateOfBirth: z.coerce.date().max(new Date()), nationalId: z.string().regex(/^[A-Z0-9]{8,16}$/) }), req.body);
  const c = await prisma.$transaction(async (tx) => {
    const c = await tx.customer.create({ data: { fullName: b.fullName, email: b.email, phone: b.phone, dateOfBirth: b.dateOfBirth,
      nationalIdEnc: encryptField(b.nationalId), nationalIdLast4: b.nationalId.slice(-4), agentId: req.user!.role === "AGENT" ? req.user!.id : null } });
    await audit(tx, req, "customer.create", "Customer", c.id);
    return c;
  });
  res.status(201).json({ data: presentCustomer(c, req.user!) });
}));

// ---------- Quotes & underwriting ----------
const QuoteIn = z.object({
  customerId: z.string().optional(), productCode: z.enum(["MOTOR", "HEALTH", "HOME", "TRAVEL"]),
  sumInsured: Money, deductible: z.coerce.number().min(0).transform((n) => n.toFixed(2)),
  assetAge: z.coerce.number().int().min(0).max(999).default(0), priorClaims: z.coerce.number().int().min(0).max(99).default(0),
  termDays: z.coerce.number().int().min(1).max(366).default(365),
});

async function resolveCustomer(req: Request, customerId?: string) {
  if (req.user!.role === "POLICYHOLDER") {
    const c = await prisma.customer.findUnique({ where: { userId: req.user!.id } });
    if (!c) throw notFound("Customer profile");
    return c;
  }
  if (!customerId) throw new AppError(400, "VALIDATION_ERROR", "customerId is required");
  return loadCustomer(customerId, req.user!);
}

insurance.post("/quotes", can("quote:create"), idempotent("quote.create"), ah(async (req, res) => {
  const b = parse(QuoteIn, req.body);
  const customer = await resolveCustomer(req, b.customerId);
  const product = await prisma.product.findUnique({ where: { code: b.productCode }, include: { ruleVersions: { where: { isActive: true } } } });
  if (!product?.isActive) throw notFound("Product");
  const ruleVersion = product.ruleVersions[0]?.version;
  const inputs = { product: b.productCode, sum_insured: b.sumInsured, deductible: b.deductible, driver_age: ageOn(customer.dateOfBirth),
    asset_age: b.assetAge, prior_claims: b.priorClaims, term_days: b.termDays, rule_version: ruleVersion };
  const calc = await engineCall<Premium>("/api/v1/premium/calculate", inputs);
  const q = await prisma.$transaction(async (tx) => {
    const q = await tx.quote.create({ data: { number: ref("QT"), customerId: customer.id, productId: product.id, createdById: req.user!.id, inputs,
      ruleVersion: calc.rule_version, netPremium: calc.net_premium, tax: calc.tax, grossPremium: calc.gross_premium, breakdown: calc.breakdown,
      sumInsured: b.sumInsured, deductible: b.deductible } });
    await audit(tx, req, "quote.create", "Quote", q.id, { gross: calc.gross_premium, ruleVersion: calc.rule_version });
    return q;
  });
  res.status(201).json({ data: q });
}));

insurance.get("/quotes", can("quote:read"), ah(async (req, res) => {
  const p = parse(Page, req.query);
  const where = { customer: customerScope(req.user!), ...(p.status ? { status: p.status as never } : {}), ...(p.q ? { number: { contains: p.q } } : {}) };
  res.json(await paged(p, prisma.quote.count({ where }), prisma.quote.findMany({ where, ...skipTake(p), orderBy: { createdAt: p.sort },
    include: { product: { select: { code: true, name: true } }, customer: { select: { id: true, fullName: true } }, policy: { select: { id: true, number: true } } } })));
}));

insurance.get("/quotes/:id", can("quote:read"), ah(async (req, res) => {
  const q = await prisma.quote.findFirst({ where: { id: req.params.id, customer: customerScope(req.user!) }, include: { product: true, customer: { select: { id: true, fullName: true, dateOfBirth: true } }, policy: true } });
  if (!q) throw notFound("Quote");
  res.json({ data: q });
}));

insurance.post("/quotes/:id/submit", can("quote:create"), ah(async (req, res) => {
  const q = await prisma.quote.findFirst({ where: { id: req.params.id, customer: customerScope(req.user!) } });
  if (!q) throw notFound("Quote");
  const r = await prisma.quote.updateMany({ where: { id: q.id, status: "DRAFT" }, data: { status: "SUBMITTED" } });
  if (!r.count) throw conflict("INVALID_STATE", `Quote is ${q.status}`);
  await audit(prisma, req, "quote.submit", "Quote", q.id);
  res.json({ data: { id: q.id, status: "SUBMITTED" } });
}));

insurance.post("/quotes/:id/decision", can("quote:decide"), ah(async (req, res) => {
  const b = parse(z.object({ decision: z.enum(["APPROVED", "REJECTED"]), note: z.string().min(3).max(1000) }), req.body);
  const q = await prisma.quote.findUnique({ where: { id: req.params.id } });
  if (!q) throw notFound("Quote");
  // Risk score = how far rating factors push above baseline (explainable, advisory only).
  const factors = (q.breakdown as { step: string; detail: string }[]).filter((s) => s.step.startsWith("factor:")).map((s) => Number(s.detail.split(" ")[1]));
  const riskScore = Math.min(100, Math.round(factors.reduce((a, f) => a + Math.max(0, f - 1) * 100, 0)));
  const out = await prisma.$transaction(async (tx) => {
    const r = await tx.quote.updateMany({ where: { id: q.id, status: "SUBMITTED" }, data: { status: b.decision, decisionNote: b.note, underwriterId: req.user!.id, riskScore, decidedAt: new Date() } });
    if (!r.count) throw conflict("INVALID_STATE", `Quote is ${q.status}, not SUBMITTED`);
    await audit(tx, req, `quote.${b.decision.toLowerCase()}`, "Quote", q.id, { note: b.note, riskScore });
    return { id: q.id, status: b.decision, riskScore };
  });
  res.json({ data: out });
}));

insurance.post("/quotes/:id/issue", can("policy:issue"), idempotent("policy.issue"), ah(async (req, res) => {
  const b = parse(z.object({ effectiveDate: z.coerce.date().optional(),
    insuredParties: z.array(z.object({ fullName: z.string().min(2).max(100), relationship: z.string().min(2).max(30), dateOfBirth: z.coerce.date() })).max(10).default([]) }), req.body);
  const q = await prisma.quote.findFirst({ where: { id: req.params.id, customer: customerScope(req.user!) }, include: { product: { include: { coverages: true } } } });
  if (!q) throw notFound("Quote");
  if (q.status !== "APPROVED") throw conflict("INVALID_STATE", `Quote must be APPROVED (is ${q.status})`);
  const eff = b.effectiveDate ?? new Date(day(new Date()));
  const termDays = (q.inputs as { term_days: number }).term_days;
  const policy = await prisma.$transaction(async (tx) => {
    const r = await tx.quote.updateMany({ where: { id: q.id, status: "APPROVED" }, data: { status: "ISSUED" } });
    if (!r.count) throw conflict("ALREADY_ISSUED", "Quote already issued");
    const p = await tx.policy.create({ data: { number: ref("POL"), quoteId: q.id, customerId: q.customerId, productId: q.productId, effectiveDate: eff,
      expiryDate: new Date(eff.getTime() + (termDays - 1) * 86400_000), sumInsured: q.sumInsured, deductible: q.deductible, premium: q.grossPremium,
      ruleVersion: q.ruleVersion, exclusions: q.product.coverages.flatMap((c) => c.exclusions), insuredParties: { create: b.insuredParties } } });
    await audit(tx, req, "policy.issue", "Policy", p.id, { quoteId: q.id });
    return p;
  });
  res.status(201).json({ data: policy });
}));

// ---------- Policies ----------
insurance.get("/policies", can("policy:read"), ah(async (req, res) => {
  const p = parse(Page.extend({ expiringDays: z.coerce.number().int().min(1).max(365).optional() }), req.query);
  const where: Prisma.PolicyWhereInput = { customer: customerScope(req.user!), ...(p.status ? { status: p.status as never } : {}), ...(p.q ? { number: { contains: p.q } } : {}),
    ...(p.expiringDays ? { status: "ACTIVE", expiryDate: { lte: new Date(Date.now() + p.expiringDays * 86400_000) } } : {}) };
  res.json(await paged(p, prisma.policy.count({ where }), prisma.policy.findMany({ where, ...skipTake(p), orderBy: { createdAt: p.sort },
    include: { product: { select: { code: true, name: true } }, customer: { select: { id: true, fullName: true } } } })));
}));

insurance.get("/policies/:id", can("policy:read"), ah(async (req, res) => {
  const p = await loadPolicy(req.params.id, req.user!);
  const full = await prisma.policy.findUniqueOrThrow({ where: { id: p.id }, include: { product: { include: { coverages: true } }, insuredParties: true,
    endorsements: { orderBy: { createdAt: "desc" } }, renewals: { orderBy: { createdAt: "desc" } }, claims: { select: { id: true, number: true, status: true, claimedAmount: true } },
    documents: { where: { deletedAt: null }, select: { id: true, kind: true, originalName: true, createdAt: true } }, customer: true } });
  res.json({ data: { ...full, customer: presentCustomer(full.customer, req.user!) } });
}));

// ---------- Endorsements ----------
const EndorsementIn = z.discriminatedUnion("type", [
  z.object({ type: z.literal("SUM_INSURED_CHANGE"), changes: z.object({ sumInsured: Money }) }),
  z.object({ type: z.literal("ADD_INSURED"), changes: z.object({ fullName: z.string().min(2).max(100), relationship: z.string().min(2).max(30), dateOfBirth: z.coerce.date() }) }),
  z.object({ type: z.literal("CONTACT_CHANGE"), changes: z.object({ phone: z.string().regex(/^\+?\d{10,15}$/) }) }),
]);

insurance.post("/policies/:id/endorsements", can("endorsement:request"), ah(async (req, res) => {
  const b = parse(EndorsementIn, req.body);
  const p = await loadPolicy(req.params.id, req.user!);
  if (p.status !== "ACTIVE") throw conflict("POLICY_NOT_ACTIVE", "Only active policies can be endorsed");
  let premiumDelta = "0.00";
  if (b.type === "SUM_INSURED_CHANGE") {
    const remaining = Math.max(1, Math.ceil((p.expiryDate.getTime() - Date.now()) / 86400_000));
    const quoteInputs = p.quoteId ? ((await prisma.quote.findUnique({ where: { id: p.quoteId } }))?.inputs as Record<string, unknown>) : {};
    const base = { product: p.product.code, deductible: p.deductible.toFixed(2), driver_age: ageOn(p.customer.dateOfBirth), asset_age: quoteInputs?.asset_age ?? 0,
      prior_claims: quoteInputs?.prior_claims ?? 0, term_days: Math.min(remaining, 366), rule_version: p.ruleVersion };
    const [now, next] = await Promise.all([engineCall<Premium>("/api/v1/premium/calculate", { ...base, sum_insured: p.sumInsured.toFixed(2) }),
      engineCall<Premium>("/api/v1/premium/calculate", { ...base, sum_insured: b.changes.sumInsured })]);
    premiumDelta = new Prisma.Decimal(next.gross_premium).minus(now.gross_premium).toFixed(2);
  }
  const e = await prisma.$transaction(async (tx) => {
    const e = await tx.endorsement.create({ data: { policyId: p.id, requestedById: req.user!.id, type: b.type, changes: b.changes, premiumDelta } });
    await audit(tx, req, "endorsement.request", "Endorsement", e.id, { policyId: p.id, type: b.type });
    return e;
  });
  res.status(201).json({ data: e });
}));

insurance.get("/endorsements", can("endorsement:request"), ah(async (req, res) => {
  const p = parse(Page, req.query);
  const where = { policy: { customer: customerScope(req.user!) }, ...(p.status ? { status: p.status as never } : {}) };
  res.json(await paged(p, prisma.endorsement.count({ where }), prisma.endorsement.findMany({ where, ...skipTake(p), orderBy: { createdAt: p.sort }, include: { policy: { select: { number: true } } } })));
}));

insurance.post("/endorsements/:id/decision", can("endorsement:decide"), ah(async (req, res) => {
  const b = parse(z.object({ decision: z.enum(["APPROVED", "REJECTED"]), note: z.string().min(3).max(1000) }), req.body);
  const out = await prisma.$transaction(async (tx) => {
    const e = await tx.endorsement.findUnique({ where: { id: req.params.id }, include: { policy: true } });
    if (!e) throw notFound("Endorsement");
    const r = await tx.endorsement.updateMany({ where: { id: e.id, status: "PENDING" }, data: { status: b.decision, reviewNote: b.note, reviewedById: req.user!.id, decidedAt: new Date() } });
    if (!r.count) throw conflict("INVALID_STATE", "Endorsement already decided");
    if (b.decision === "APPROVED") {
      const c = e.changes as Record<string, string>;
      // Optimistic lock on policy.version: concurrent endorsements can't silently overwrite each other.
      const data: Prisma.PolicyUpdateManyMutationInput = { version: { increment: 1 } };
      if (e.type === "SUM_INSURED_CHANGE") Object.assign(data, { sumInsured: c.sumInsured, premium: e.policy.premium.plus(e.premiumDelta) });
      const u = await tx.policy.updateMany({ where: { id: e.policyId, version: e.policy.version }, data });
      if (!u.count) throw conflict("STALE_POLICY", "Policy changed concurrently, retry");
      if (e.type === "ADD_INSURED") await tx.insuredParty.create({ data: { policyId: e.policyId, fullName: c.fullName, relationship: c.relationship, dateOfBirth: new Date(c.dateOfBirth) } });
      if (e.type === "CONTACT_CHANGE") await tx.customer.update({ where: { id: e.policy.customerId }, data: { phone: c.phone } });
    }
    await audit(tx, req, `endorsement.${b.decision.toLowerCase()}`, "Endorsement", e.id, { note: b.note });
    return { id: e.id, status: b.decision };
  });
  res.json({ data: out });
}));

// ---------- Renewals ----------
insurance.post("/policies/:id/renewals", can("renewal:request"), ah(async (req, res) => {
  const p = await loadPolicy(req.params.id, req.user!);
  const daysToExpiry = (p.expiryDate.getTime() - Date.now()) / 86400_000;
  if (daysToExpiry > 60 || daysToExpiry < -30) throw new AppError(422, "RENEWAL_WINDOW", "Renewal allowed from 60 days before to 30 days after expiry");
  if (await prisma.renewal.findFirst({ where: { policyId: p.id, status: { in: ["PENDING", "APPROVED"] } } })) throw conflict("RENEWAL_EXISTS", "A renewal is already pending or approved");
  const qi = p.quoteId ? ((await prisma.quote.findUnique({ where: { id: p.quoteId } }))?.inputs as Record<string, unknown>) : {};
  const active = await prisma.ratingRuleVersion.findFirst({ where: { productId: p.productId, isActive: true } });
  const calc = await engineCall<Premium>("/api/v1/premium/calculate", { product: p.product.code, sum_insured: p.sumInsured.toFixed(2), deductible: p.deductible.toFixed(2),
    driver_age: ageOn(p.customer.dateOfBirth), asset_age: Number(qi?.asset_age ?? 0) + 1, prior_claims: await prisma.claim.count({ where: { policyId: p.id, status: { in: ["SETTLED", "CLOSED"] }, approvedAmount: { not: null } } }),
    term_days: 365, rule_version: active?.version });
  const r = await prisma.$transaction(async (tx) => {
    const r = await tx.renewal.create({ data: { policyId: p.id, requestedById: req.user!.id, quotedPremium: calc.gross_premium, ruleVersion: calc.rule_version } });
    await audit(tx, req, "renewal.request", "Renewal", r.id, { policyId: p.id, premium: calc.gross_premium });
    return r;
  });
  res.status(201).json({ data: { ...r, breakdown: calc.breakdown } });
}));

insurance.get("/renewals", can("renewal:request"), ah(async (req, res) => {
  const p = parse(Page, req.query);
  const where = { policy: { customer: customerScope(req.user!) }, ...(p.status ? { status: p.status as never } : {}) };
  res.json(await paged(p, prisma.renewal.count({ where }), prisma.renewal.findMany({ where, ...skipTake(p), orderBy: { createdAt: p.sort },
    include: { policy: { select: { number: true, expiryDate: true, customer: { select: { fullName: true } } } } } })));
}));

insurance.post("/renewals/:id/decision", can("renewal:decide"), ah(async (req, res) => {
  const b = parse(z.object({ decision: z.enum(["APPROVED", "REJECTED"]) }), req.body);
  const out = await prisma.$transaction(async (tx) => {
    const r = await tx.renewal.findUnique({ where: { id: req.params.id }, include: { policy: true } });
    if (!r) throw notFound("Renewal");
    const u = await tx.renewal.updateMany({ where: { id: r.id, status: "PENDING" }, data: { status: b.decision, decidedAt: new Date() } });
    if (!u.count) throw conflict("INVALID_STATE", "Renewal already decided");
    let newPolicyId: string | null = null;
    if (b.decision === "APPROVED") {
      const eff = new Date(r.policy.expiryDate.getTime() + 86400_000);
      // renewedFromId is UNIQUE: a policy can only ever be renewed once.
      const np = await tx.policy.create({ data: { number: ref("POL"), customerId: r.policy.customerId, productId: r.policy.productId, effectiveDate: eff,
        expiryDate: new Date(eff.getTime() + 364 * 86400_000), sumInsured: r.policy.sumInsured, deductible: r.policy.deductible, premium: r.quotedPremium,
        ruleVersion: r.ruleVersion, exclusions: r.policy.exclusions, renewedFromId: r.policyId } });
      await tx.renewal.update({ where: { id: r.id }, data: { newPolicyId: np.id } });
      newPolicyId = np.id;
    }
    await audit(tx, req, `renewal.${b.decision.toLowerCase()}`, "Renewal", r.id, { newPolicyId });
    return { id: r.id, status: b.decision, newPolicyId };
  });
  res.json({ data: out });
}));

export { isStaff };
