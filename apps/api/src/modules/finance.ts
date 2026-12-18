import { Router, raw } from "express";
import { z } from "zod";
import { config } from "../config.js";
import { paymentSandbox, withRetry } from "../integrations/index.js";
import { audit } from "../lib/audit.js";
import { can } from "../lib/auth.js";
import { AppError, Page, ah, conflict, notFound, paged, parse, skipTake } from "../lib/http.js";
import { idempotent } from "../lib/idempotency.js";
import { logger } from "../lib/logger.js";
import { enqueue } from "../lib/queue.js";
import { prisma } from "../lib/prisma.js";
import { dispatchNotifications, notify, transition } from "./workflow.js";

export const finance = Router();
export const webhooks = Router();

finance.get("/settlements", can("settlement:read"), ah(async (req, res) => {
  const p = parse(Page, req.query);
  const where = { ...(p.status ? { status: p.status as never } : {}), ...(p.q ? { claim: { number: { contains: p.q } } } : {}) };
  res.json(await paged(p, prisma.settlement.count({ where }), prisma.settlement.findMany({ where, ...skipTake(p), orderBy: { createdAt: p.sort },
    include: { claim: { select: { id: true, number: true, status: true, customer: { select: { fullName: true } } } }, payments: { orderBy: { createdAt: "desc" } } } })));
}));

/** Start (or retry after failure) a payout. Requires Idempotency-Key; repeated calls never create a second payout. */
finance.post("/settlements/:id/process", can("settlement:process"), idempotent("settlement.process", true), ah(async (req, res) => {
  const out = await prisma.$transaction(async (tx) => {
    const [s] = await tx.$queryRaw<{ id: string; status: string; claimId: string }[]>`SELECT id, status, "claimId" FROM "Settlement" WHERE id = ${req.params.id} FOR UPDATE`;
    if (!s) throw notFound("Settlement");
    if (s.status === "COMPLETED") throw conflict("ALREADY_SETTLED", "Settlement already completed");
    if (s.status === "PROCESSING") throw conflict("ALREADY_PROCESSING", "Payout already in progress");
    await tx.settlement.update({ where: { id: s.id }, data: { status: "PROCESSING", financeOfficerId: req.user!.id } });
    await transition(tx, s.claimId, "SETTLEMENT_PROCESSING", req.user!.id, "payout initiated");
    const attempt = (await tx.payment.count({ where: { settlementId: s.id } })) + 1;
    await audit(tx, req, "settlement.process", "Settlement", s.id, { attempt });
    return { id: s.id, attempt };
  });
  await enqueue("payout", `payout:${out.id}:${out.attempt}`, { settlementId: out.id });
  const s = await prisma.settlement.findUniqueOrThrow({ where: { id: out.id } });
  res.status(202).json({ data: s });
}));

/** Worker job. Safe to run more than once: only a PROCESSING settlement is acted on, and the provider call is keyed by settlement.idempotencyKey. */
export async function executePayout(settlementId: string) {
  const s = await prisma.settlement.findUnique({ where: { id: settlementId }, include: { claim: { include: { customer: true } } } });
  if (!s || s.status !== "PROCESSING") return { skipped: true };
  let result: Awaited<ReturnType<typeof paymentSandbox.createPayout>> | null = null;
  let error: string | null = null;
  try {
    result = await withRetry(() => paymentSandbox.createPayout(s.idempotencyKey, s.amount.toFixed(2)), { attempts: 3, baseMs: 50, name: "payout" });
  } catch (e) { error = (e as Error).message; }
  const succeeded = result?.status === "succeeded";
  await finalizeSettlement(s.id, succeeded, result?.providerRef ?? null, succeeded ? null : (error ?? "declined by provider"));
  if (result) void sendSandboxWebhook(s.idempotencyKey, result.providerRef, result.status);
  return { succeeded };
}

/** Moves PROCESSING -> COMPLETED/FAILED exactly once (conditional update), recording the payment attempt. */
export async function finalizeSettlement(settlementId: string, succeeded: boolean, providerRef: string | null, error: string | null) {
  const ids = await prisma.$transaction(async (tx) => {
    const s = await tx.settlement.findUniqueOrThrow({ where: { id: settlementId }, include: { claim: { include: { customer: true } } } });
    const u = await tx.settlement.updateMany({ where: { id: s.id, status: "PROCESSING" }, data: succeeded ? { status: "COMPLETED", completedAt: new Date() } : { status: "FAILED" } });
    if (!u.count) return [];
    await tx.payment.create({ data: { settlementId: s.id, provider: paymentSandbox.name, providerRef: succeeded ? providerRef : null, status: succeeded ? "SUCCEEDED" : "FAILED", attempts: 1, lastError: error } });
    await transition(tx, s.claimId, succeeded ? "SETTLED" : "SETTLEMENT_PENDING", "system", succeeded ? `paid (sandbox ref ${providerRef})` : `payout failed: ${error}`);
    await tx.auditLog.create({ data: { action: succeeded ? "settlement.completed" : "settlement.failed", entity: "Settlement", entityId: s.id, data: { providerRef, error } } });
    return notify(tx, [s.claim.customer.userId], `Claim ${s.claim.number} ${succeeded ? "paid" : "payout delayed"}`,
      succeeded ? `Settlement of ${s.amount.toFixed(2)} has been issued (SANDBOX — no real money moved).` : "We could not complete your payout and will retry.");
  });
  await dispatchNotifications(ids);
}

async function sendSandboxWebhook(idempotencyKey: string, providerRef: string, status: string) {
  const body = JSON.stringify({ id: `evt_${providerRef}`, type: status === "succeeded" ? "payment.succeeded" : "payment.failed", data: { idempotencyKey, providerRef } });
  try {
    await withRetry(async () => {
      const r = await fetch(`${config.PUBLIC_API_URL}/api/v1/webhooks/payments`, { method: "POST", body, signal: AbortSignal.timeout(3000),
        headers: { "content-type": "application/json", "x-sandbox-signature": paymentSandbox.sign(body) } });
      if (r.status >= 500) throw new Error(`webhook ${r.status}`);
    }, { attempts: 3, name: "sandbox-webhook" });
  } catch (e) { logger.warn({ err: (e as Error).message }, "sandbox webhook delivery failed; reconciliation will catch it"); }
}

// Raw body is required to verify the signature byte-for-byte.
webhooks.post("/payments", raw({ type: "application/json", limit: "100kb" }), ah(async (req, res) => {
  const body = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
  if (!paymentSandbox.verify(body, req.header("x-sandbox-signature"))) throw new AppError(401, "INVALID_SIGNATURE", "Webhook signature verification failed");
  const evt = parse(z.object({ id: z.string().min(3).max(100), type: z.enum(["payment.succeeded", "payment.failed"]), data: z.object({ idempotencyKey: z.string(), providerRef: z.string() }) }), JSON.parse(body));
  try {
    await prisma.integrationEvent.create({ data: { provider: paymentSandbox.name, eventId: evt.id, type: evt.type, payload: evt } });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return res.json({ data: { received: true, duplicate: true } });
    throw e;
  }
  const s = await prisma.settlement.findUnique({ where: { idempotencyKey: evt.data.idempotencyKey } });
  if (s?.status === "PROCESSING") await finalizeSettlement(s.id, evt.type === "payment.succeeded", evt.data.providerRef, evt.type === "payment.failed" ? "provider webhook: failed" : null);
  await prisma.integrationEvent.update({ where: { provider_eventId: { provider: paymentSandbox.name, eventId: evt.id } }, data: { processedAt: new Date() } });
  res.json({ data: { received: true } });
}));

finance.get("/finance/reconciliation", can("settlement:read"), ah(async (_req, res) => {
  const [completedNoPayment, stuckProcessing, totals] = await Promise.all([
    prisma.settlement.findMany({ where: { status: "COMPLETED", payments: { none: { status: "SUCCEEDED" } } }, select: { id: true, amount: true } }),
    prisma.settlement.findMany({ where: { status: "PROCESSING", createdAt: { lt: new Date(Date.now() - 15 * 60_000) } }, select: { id: true, amount: true, createdAt: true } }),
    prisma.settlement.groupBy({ by: ["status"], _sum: { amount: true }, _count: true }),
  ]);
  res.json({ data: { ok: completedNoPayment.length === 0, completedWithoutPayment: completedNoPayment, stuckProcessing, totals } });
}));

finance.get("/finance/report", can("settlement:read"), ah(async (_req, res) => {
  const rows = await prisma.$queryRaw<{ month: string; product: string; count: bigint; total: string }[]>`
    SELECT to_char(s."completedAt", 'YYYY-MM') AS month, p.code AS product, COUNT(*) AS count, SUM(s.amount)::text AS total
    FROM "Settlement" s JOIN "Claim" c ON c.id = s."claimId" JOIN "Policy" pol ON pol.id = c."policyId" JOIN "Product" p ON p.id = pol."productId"
    WHERE s.status = 'COMPLETED' GROUP BY 1, 2 ORDER BY 1 DESC, 2`;
  const premiums = await prisma.policy.aggregate({ _sum: { premium: true }, _count: true });
  res.json({ data: { settlements: rows.map((r) => ({ ...r, count: Number(r.count) })), writtenPremium: premiums._sum.premium, policies: premiums._count } });
}));
