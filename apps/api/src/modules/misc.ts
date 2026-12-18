import { Router } from "express";
import { z } from "zod";
import { engineCall } from "../integrations/index.js";
import { can, customerScope } from "../lib/auth.js";
import { Page, ah, notFound, paged, parse, skipTake } from "../lib/http.js";
import { prisma } from "../lib/prisma.js";

export const misc = Router();

misc.get("/notifications", ah(async (req, res) => {
  const p = parse(Page, req.query);
  const where = { userId: req.user!.id, channel: "in_app" };
  res.json(await paged(p, prisma.notification.count({ where }), prisma.notification.findMany({ where, ...skipTake(p), orderBy: { createdAt: "desc" } })));
}));

misc.post("/notifications/:id/read", ah(async (req, res) => {
  const r = await prisma.notification.updateMany({ where: { id: req.params.id, userId: req.user!.id }, data: { readAt: new Date() } });
  if (!r.count) throw notFound("Notification");
  res.json({ data: { read: true } });
}));

const AnalyticsQ = z.object({ date_from: z.string().date().optional(), date_to: z.string().date().optional(),
  product: z.enum(["MOTOR", "HEALTH", "HOME", "TRAVEL"]).optional(), status: z.string().regex(/^[A-Z_]+$/).optional() });

misc.get("/analytics/:kind", can("analytics:read"), ah(async (req, res) => {
  const kind = parse(z.enum(["summary", "volumes", "anomalies", "risk"]), req.params.kind);
  const q = new URLSearchParams(Object.entries(parse(AnalyticsQ, req.query)).filter(([, v]) => v) as [string, string][]);
  res.json({ data: await engineCall(`/api/v1/analytics/${kind}?${q}`) });
}));

/** Role-specific dashboard numbers straight from the system of record. */
misc.get("/dashboard", ah(async (req, res) => {
  const u = req.user!;
  const scope = customerScope(u);
  const soon = new Date(Date.now() + 45 * 86400_000);
  const base = {
    activePolicies: prisma.policy.count({ where: { customer: scope, status: "ACTIVE" } }),
    expiringPolicies: prisma.policy.count({ where: { customer: scope, status: "ACTIVE", expiryDate: { lte: soon } } }),
    openClaims: prisma.claim.count({ where: { customer: scope, status: { notIn: ["CLOSED", "SETTLED", "REJECTED"] } } }),
    quotes: prisma.quote.count({ where: { customer: scope } }),
  };
  const extra: Record<string, Promise<unknown>> = {};
  if (u.role === "POLICYHOLDER") {
    extra.annualPremium = prisma.policy.aggregate({ _sum: { premium: true }, where: { customer: scope, status: "ACTIVE" } }).then((r) => r._sum.premium);
    extra.documentsRequired = prisma.claim.count({ where: { customer: scope, status: "DOCUMENTS_REQUIRED" } });
  }
  if (u.role === "AGENT") {
    extra.customers = prisma.customer.count({ where: scope });
    extra.pendingApplications = prisma.quote.count({ where: { customer: scope, status: "SUBMITTED" } });
    // shortcut: flat 10% commission on written gross premium for demo; real commission schedules are per product/channel.
    extra.commission = prisma.policy.aggregate({ _sum: { premium: true }, where: { customer: scope } }).then((r) => ((Number(r._sum.premium ?? 0)) * 0.1).toFixed(2));
    extra.renewalsDue = prisma.policy.count({ where: { customer: scope, status: "ACTIVE", expiryDate: { lte: soon }, renewedTo: null } });
  }
  if (u.role === "UNDERWRITER" || u.role === "ADMIN") {
    extra.pendingQuotes = prisma.quote.count({ where: { status: "SUBMITTED" } });
    extra.pendingEndorsements = prisma.endorsement.count({ where: { status: "PENDING" } });
    extra.pendingRenewals = prisma.renewal.count({ where: { status: "PENDING" } });
    extra.decidedQuotes = prisma.quote.groupBy({ by: ["status"], _count: true, where: { status: { in: ["APPROVED", "REJECTED", "ISSUED"] } } });
  }
  if (u.role === "CLAIMS_OFFICER" || u.role === "ADMIN") {
    extra.unassigned = prisma.claim.count({ where: { status: "SUBMITTED", assigneeId: null } });
    extra.myQueue = prisma.claim.count({ where: { assigneeId: u.id, status: { in: ["UNDER_REVIEW", "ASSESSMENT_IN_PROGRESS"] } } });
    extra.pendingAppeals = prisma.appeal.count({ where: { status: "PENDING" } });
    extra.claimsByStatus = prisma.claim.groupBy({ by: ["status"], _count: true });
  }
  if (u.role === "FINANCE_OFFICER" || u.role === "ADMIN") {
    extra.settlementsByStatus = prisma.settlement.groupBy({ by: ["status"], _count: true, _sum: { amount: true } });
  }
  if (u.role === "ADMIN") {
    extra.users = prisma.user.count();
    extra.failedJobs = prisma.jobRecord.count({ where: { status: "FAILED" } });
    extra.auditEvents24h = prisma.auditLog.count({ where: { createdAt: { gte: new Date(Date.now() - 86400_000) } } });
  }
  const entries = Object.entries({ ...base, ...extra });
  const values = await Promise.all(entries.map(([, v]) => v));
  res.json({ data: Object.fromEntries(entries.map(([k], i) => [k, values[i]])) });
}));
