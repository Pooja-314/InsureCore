import crypto from "node:crypto";
import { Router, type Request } from "express";
import { z } from "zod";
import { audit } from "../lib/audit.js";
import { can, customerScope } from "../lib/auth.js";
import { sha256 } from "../lib/crypto.js";
import { AppError, Page, ah, conflict, forbidden, notFound, paged, parse, skipTake } from "../lib/http.js";
import { idempotent } from "../lib/idempotency.js";
import { Prisma, prisma } from "../lib/prisma.js";
import { loadPolicy } from "./insurance.js";
import { dispatchNotifications, evaluateClaim, notify, transition, type Eligibility } from "./workflow.js";

export const claims = Router();
const ref = () => `CLM-${new Date().getFullYear()}-${crypto.randomInt(100000, 999999)}`;

export async function loadClaim(id: string, req: Request) {
  const c = await prisma.claim.findFirst({ where: { id, customer: customerScope(req.user!) }, include: { customer: true, policy: { include: { product: true } } } });
  if (!c) throw notFound("Claim");
  return c;
}

claims.post("/claims", can("claim:submit"), idempotent("claim.submit"), ah(async (req, res) => {
  const b = parse(z.object({
    policyId: z.string().min(1), incidentDate: z.coerce.date().max(new Date(), "Incident date cannot be in the future"),
    cause: z.string().regex(/^[A-Z_]{3,40}$/, "cause must be an UPPER_SNAKE code"), description: z.string().min(10).max(2000),
    claimedAmount: z.coerce.number().positive().max(1e11).transform((n) => n.toFixed(2)),
  }), req.body);
  const policy = await loadPolicy(b.policyId, req.user!); // ownership: policyholder owns / agent's book
  const dedupeKey = sha256([policy.id, b.incidentDate.toISOString().slice(0, 10), b.cause, b.claimedAmount].join("|"));
  const dup = await prisma.claim.findUnique({ where: { dedupeKey }, select: { id: true, number: true } });
  if (dup) throw new AppError(409, "DUPLICATE_CLAIM", `A claim for this incident already exists (${dup.number})`, { claimId: dup.id });
  const eligibility = await evaluateClaim({ ...b, policyId: policy.id });
  try {
    const { claim, ids } = await prisma.$transaction(async (tx) => {
      const claim = await tx.claim.create({ data: { number: ref(), policyId: policy.id, customerId: policy.customerId, cause: b.cause, incidentDate: b.incidentDate,
        description: b.description, claimedAmount: b.claimedAmount, dedupeKey, eligibility: eligibility as object, status: "SUBMITTED" } });
      await tx.claimEvent.create({ data: { claimId: claim.id, toStatus: "SUBMITTED", actorId: req.user!.id, note: eligibility.eligible ? "eligibility pre-check passed" : `pre-check flags: ${eligibility.reasons.join("; ")}` } });
      // No evidence attached yet -> completeness check fails -> documents required.
      const c2 = await transition(tx, claim.id, "DOCUMENTS_REQUIRED", req.user!.id, "evidence required before review");
      await audit(tx, req, "claim.submit", "Claim", claim.id, { policyId: policy.id, amount: b.claimedAmount, eligible: eligibility.eligible });
      const ids = await notify(tx, [policy.customer.userId], `Claim ${claim.number} received`, "Please upload supporting evidence so we can start the review.");
      return { claim: c2, ids };
    });
    await dispatchNotifications(ids);
    res.status(201).json({ data: { ...claim, eligibility } });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") throw new AppError(409, "DUPLICATE_CLAIM", "A claim for this incident already exists"); // concurrent duplicate lost the race
    throw e;
  }
}));

claims.get("/claims", can("claim:read"), ah(async (req, res) => {
  const p = parse(Page.extend({ assigned: z.enum(["me", "unassigned"]).optional(), product: z.string().max(20).optional() }), req.query);
  const where: Prisma.ClaimWhereInput = { customer: customerScope(req.user!), ...(p.status ? { status: { in: p.status.split(",") as never[] } } : {}),
    ...(p.q ? { OR: [{ number: { contains: p.q } }, { customer: { fullName: { contains: p.q, mode: "insensitive" } } }] } : {}),
    ...(p.assigned === "me" ? { assigneeId: req.user!.id } : p.assigned === "unassigned" ? { assigneeId: null } : {}),
    ...(p.product ? { policy: { product: { code: p.product } } } : {}) };
  res.json(await paged(p, prisma.claim.count({ where }), prisma.claim.findMany({ where, ...skipTake(p), orderBy: { submittedAt: p.sort },
    include: { customer: { select: { fullName: true } }, policy: { select: { number: true, product: { select: { code: true } } } }, assignee: { select: { fullName: true } },
      _count: { select: { documents: { where: { deletedAt: null } } } } } })));
}));

claims.get("/claims/:id", can("claim:read"), ah(async (req, res) => {
  const c = await loadClaim(req.params.id, req);
  const full = await prisma.claim.findUniqueOrThrow({ where: { id: c.id }, include: {
    events: { orderBy: { createdAt: "asc" } }, assessments: { orderBy: { createdAt: "desc" } }, appeals: { orderBy: { createdAt: "desc" } }, settlement: { include: { payments: true } },
    documents: { where: { deletedAt: null }, select: { id: true, kind: true, originalName: true, mimeType: true, sizeBytes: true, createdAt: true, uploadedById: true, verification: true } },
    policy: { select: { id: true, number: true, effectiveDate: true, expiryDate: true, sumInsured: true, deductible: true, status: true, product: { select: { code: true, name: true } } } },
    customer: { select: { id: true, fullName: true } }, assignee: { select: { id: true, fullName: true } } } });
  res.json({ data: full });
}));

claims.post("/claims/:id/assign", can("claim:assign"), ah(async (req, res) => {
  const b = parse(z.object({ assigneeId: z.string().optional() }), req.body);
  const assigneeId = b.assigneeId ?? req.user!.id;
  const officer = await prisma.user.findFirst({ where: { id: assigneeId, isActive: true, role: { name: "CLAIMS_OFFICER" } } });
  if (!officer) throw new AppError(422, "INVALID_ASSIGNEE", "Assignee must be an active claims officer");
  const claim = await prisma.$transaction(async (tx) => {
    const c = await transition(tx, req.params.id, "UNDER_REVIEW", req.user!.id, `assigned to ${officer.fullName}`, { assignee: { connect: { id: officer.id } } });
    await audit(tx, req, "claim.assign", "Claim", c.id, { assigneeId });
    return c;
  });
  res.json({ data: claim });
}));

async function requireAssignee(req: Request) {
  const c = await prisma.claim.findUnique({ where: { id: req.params.id } });
  if (!c) throw notFound("Claim");
  if (req.user!.role !== "ADMIN" && c.assigneeId !== req.user!.id) throw new AppError(403, "NOT_ASSIGNEE", "Only the assigned officer can act on this claim");
  return c;
}

claims.post("/claims/:id/request-documents", can("claim:assess"), ah(async (req, res) => {
  const b = parse(z.object({ note: z.string().min(5).max(1000) }), req.body);
  const c = await requireAssignee(req);
  const { claim, ids } = await prisma.$transaction(async (tx) => {
    const claim = await transition(tx, c.id, "DOCUMENTS_REQUIRED", req.user!.id, b.note);
    await audit(tx, req, "claim.request_documents", "Claim", c.id, b);
    const cust = await tx.customer.findUniqueOrThrow({ where: { id: c.customerId } });
    return { claim, ids: await notify(tx, [cust.userId], `More documents needed for ${c.number}`, b.note) };
  });
  await dispatchNotifications(ids);
  res.json({ data: claim });
}));

claims.post("/claims/:id/assessment", can("claim:assess"), ah(async (req, res) => {
  const b = parse(z.object({ recommendation: z.enum(["APPROVE", "REJECT"]), notes: z.string().min(10).max(4000) }), req.body);
  const c = await requireAssignee(req);
  const evidence = await prisma.document.count({ where: { claimId: c.id, deletedAt: null, kind: "CLAIM_EVIDENCE" } });
  if (!evidence) throw new AppError(422, "EVIDENCE_MISSING", "At least one evidence document is required before assessment");
  const eligibility = await evaluateClaim(c);
  const out = await prisma.$transaction(async (tx) => {
    const claim = await transition(tx, c.id, "ASSESSMENT_IN_PROGRESS", req.user!.id, `assessment: ${b.recommendation}`, { eligibility: eligibility as object });
    const a = await tx.assessment.create({ data: { claimId: c.id, officerId: req.user!.id, recommendation: b.recommendation, notes: b.notes, eligibility: eligibility as object, payableAmount: eligibility.payable_amount } });
    await audit(tx, req, "claim.assess", "Claim", c.id, { recommendation: b.recommendation, payable: eligibility.payable_amount, eligible: eligibility.eligible });
    return { claim, assessment: a };
  });
  res.status(201).json({ data: out });
}));

claims.post("/claims/:id/decision", can("claim:decide"), ah(async (req, res) => {
  const b = parse(z.object({ decision: z.enum(["APPROVED", "REJECTED"]), reason: z.string().min(5).max(2000),
    approvedAmount: z.coerce.number().positive().transform((n) => n.toFixed(2)).optional() }), req.body);
  const c = await requireAssignee(req);
  const { claim, ids } = await prisma.$transaction(async (tx) => {
    const latest = await tx.assessment.findFirst({ where: { claimId: c.id }, orderBy: { createdAt: "desc" } });
    if (!latest) throw new AppError(422, "ASSESSMENT_MISSING", "Record an assessment first");
    let claim;
    if (b.decision === "APPROVED") {
      const el = latest.eligibility as unknown as Eligibility;
      if (!el.eligible) throw new AppError(422, "NOT_COVERED", `Claim is outside coverage: ${el.reasons.join("; ")}`);
      const amount = new Prisma.Decimal(b.approvedAmount ?? latest.payableAmount);
      if (amount.gt(latest.payableAmount)) throw new AppError(422, "AMOUNT_EXCEEDS_PAYABLE", `Approved amount exceeds payable ${latest.payableAmount}`);
      await transition(tx, c.id, "APPROVED", req.user!.id, b.reason, { approvedAmount: amount, decidedAt: new Date() });
      // Settlement.claimId and idempotencyKey are UNIQUE: a second approval can never create a second settlement.
      await tx.settlement.create({ data: { claimId: c.id, amount, idempotencyKey: `settle_${c.id}` } });
      claim = await transition(tx, c.id, "SETTLEMENT_PENDING", req.user!.id, "settlement created");
    } else {
      claim = await transition(tx, c.id, "REJECTED", req.user!.id, b.reason, { decidedAt: new Date() });
    }
    await audit(tx, req, `claim.${b.decision.toLowerCase()}`, "Claim", c.id, { reason: b.reason, approvedAmount: b.approvedAmount ?? null });
    const cust = await tx.customer.findUniqueOrThrow({ where: { id: c.customerId } });
    return { claim, ids: await notify(tx, [cust.userId], `Claim ${c.number} ${b.decision.toLowerCase()}`, b.reason) };
  });
  await dispatchNotifications(ids);
  res.json({ data: claim });
}));

claims.post("/claims/:id/appeals", can("appeal:file"), ah(async (req, res) => {
  const b = parse(z.object({ reason: z.string().min(20).max(4000) }), req.body);
  const c = await loadClaim(req.params.id, req);
  if (c.status !== "REJECTED") throw conflict("INVALID_TRANSITION", "Only rejected claims can be appealed");
  if (c.decidedAt && Date.now() - c.decidedAt.getTime() > 30 * 86400_000) throw new AppError(422, "APPEAL_WINDOW_CLOSED", "Appeals must be filed within 30 days of the decision");
  if (await prisma.appeal.count({ where: { claimId: c.id } })) throw conflict("APPEAL_EXISTS", "This claim has already been appealed");
  const appeal = await prisma.$transaction(async (tx) => {
    await transition(tx, c.id, "APPEALED", req.user!.id, "appeal filed");
    const a = await tx.appeal.create({ data: { claimId: c.id, filedById: req.user!.id, reason: b.reason } });
    await audit(tx, req, "appeal.file", "Appeal", a.id, { claimId: c.id });
    return a;
  });
  res.status(201).json({ data: appeal });
}));

claims.get("/appeals", can("appeal:decide"), ah(async (req, res) => {
  const p = parse(Page, req.query);
  const where = p.status ? { status: p.status as never } : {};
  res.json(await paged(p, prisma.appeal.count({ where }), prisma.appeal.findMany({ where, ...skipTake(p), orderBy: { createdAt: p.sort },
    include: { claim: { select: { id: true, number: true, claimedAmount: true, customer: { select: { fullName: true } } } } } })));
}));

claims.post("/appeals/:id/decision", can("appeal:decide"), ah(async (req, res) => {
  const b = parse(z.object({ decision: z.enum(["UPHELD", "DISMISSED"]), note: z.string().min(5).max(2000) }), req.body);
  const out = await prisma.$transaction(async (tx) => {
    const a = await tx.appeal.findUnique({ where: { id: req.params.id } });
    if (!a) throw notFound("Appeal");
    const rejection = await tx.claimEvent.findFirst({ where: { claimId: a.claimId, toStatus: "REJECTED" }, orderBy: { createdAt: "desc" } });
    if (rejection?.actorId === req.user!.id) throw forbidden(); // four-eyes: the original decider cannot review the appeal
    const u = await tx.appeal.updateMany({ where: { id: a.id, status: "PENDING" }, data: { status: b.decision === "UPHELD" ? "APPROVED" : "REJECTED", reviewerId: req.user!.id, decision: b.note, decidedAt: new Date() } });
    if (!u.count) throw conflict("INVALID_STATE", "Appeal already decided");
    const claim = await transition(tx, a.claimId, b.decision === "UPHELD" ? "UNDER_REVIEW" : "REJECTED", req.user!.id, `appeal ${b.decision.toLowerCase()}: ${b.note}`);
    await audit(tx, req, `appeal.${b.decision.toLowerCase()}`, "Appeal", a.id, { note: b.note });
    return { appealId: a.id, claimStatus: claim.status };
  });
  res.json({ data: out });
}));

claims.post("/claims/:id/close", can("claim:decide"), ah(async (req, res) => {
  const claim = await prisma.$transaction(async (tx) => {
    const c = await transition(tx, req.params.id, "CLOSED", req.user!.id, "closed");
    await audit(tx, req, "claim.close", "Claim", c.id);
    return c;
  });
  res.json({ data: claim });
}));
