import { engineCall } from "../integrations/index.js";
import { conflict, notFound } from "../lib/http.js";
import { enqueue } from "../lib/queue.js";
import { prisma, type ClaimStatus, type Prisma, type Tx } from "../lib/prisma.js";

/** The single source of truth for legal claim state changes. */
export const TRANSITIONS: Record<ClaimStatus, ClaimStatus[]> = {
  DRAFT: ["SUBMITTED"],
  SUBMITTED: ["DOCUMENTS_REQUIRED", "UNDER_REVIEW"],
  DOCUMENTS_REQUIRED: ["SUBMITTED"],
  UNDER_REVIEW: ["DOCUMENTS_REQUIRED", "ASSESSMENT_IN_PROGRESS"],
  ASSESSMENT_IN_PROGRESS: ["APPROVED", "REJECTED"],
  APPROVED: ["SETTLEMENT_PENDING"],
  REJECTED: ["APPEALED", "CLOSED"],
  APPEALED: ["UNDER_REVIEW", "REJECTED"],
  SETTLEMENT_PENDING: ["SETTLEMENT_PROCESSING"],
  SETTLEMENT_PROCESSING: ["SETTLED", "SETTLEMENT_PENDING"],
  SETTLED: ["CLOSED"],
  CLOSED: [],
};

/**
 * Locks the claim row (SELECT ... FOR UPDATE) so concurrent actors serialize; the second
 * one sees the new state and is rejected instead of double-applying. Must run inside a transaction.
 */
export async function transition(tx: Tx, claimId: string, to: ClaimStatus, actorId: string, note?: string, data: Prisma.ClaimUpdateInput = {}) {
  const [row] = await tx.$queryRaw<{ status: ClaimStatus }[]>`SELECT status FROM "Claim" WHERE id = ${claimId} FOR UPDATE`;
  if (!row) throw notFound("Claim");
  if (!TRANSITIONS[row.status].includes(to)) throw conflict("INVALID_TRANSITION", `Cannot move claim from ${row.status} to ${to}`);
  const claim = await tx.claim.update({ where: { id: claimId }, data: { ...data, status: to, version: { increment: 1 } } });
  await tx.claimEvent.create({ data: { claimId, fromStatus: row.status, toStatus: to, actorId, note } });
  return claim;
}

export interface Eligibility { eligible: boolean; reasons: string[]; payable_amount: string; remaining_limit: string; rule_version: string }

/** Runs coverage/date/exclusion/limit checks in the Python engine against live policy data. */
export async function evaluateClaim(claim: { id?: string; policyId: string; incidentDate: Date; claimedAmount: string | Prisma.Decimal; cause: string }) {
  const policy = await prisma.policy.findUniqueOrThrow({ where: { id: claim.policyId }, include: { product: { include: { coverages: true } } } });
  const settled = await prisma.settlement.aggregate({ _sum: { amount: true }, where: { status: "COMPLETED", claim: { policyId: policy.id, id: { not: claim.id ?? "" } } } });
  return engineCall<Eligibility>("/api/v1/eligibility/claim", {
    product: policy.product.code, rule_version: policy.ruleVersion, policy_status: policy.status,
    effective_date: policy.effectiveDate.toISOString().slice(0, 10), expiry_date: policy.expiryDate.toISOString().slice(0, 10),
    incident_date: claim.incidentDate.toISOString().slice(0, 10), claim_amount: claim.claimedAmount.toString(),
    coverage_limit: policy.sumInsured.toFixed(2), deductible: policy.deductible.toFixed(2), cause: claim.cause,
    previous_settled: (settled._sum.amount ?? 0).toString(), policy_exclusions: policy.exclusions,
  });
}

/** Create in-app notification rows in the transaction; delivery (email/SMS sandbox) happens in the worker. */
export async function notify(tx: Tx, userIds: (string | null | undefined)[], subject: string, body: string) {
  const ids: string[] = [];
  for (const userId of new Set(userIds.filter(Boolean) as string[])) {
    for (const channel of ["in_app", "email"]) {
      const n = await tx.notification.create({ data: { userId, channel, subject, body, status: channel === "in_app" ? "DELIVERED" : "QUEUED" } });
      if (channel === "email") ids.push(n.id);
    }
  }
  return ids;
}
export const dispatchNotifications = (ids: string[]) => Promise.all(ids.map((id) => enqueue("notify", `notify:${id}`, { notificationId: id }).catch(() => undefined)));
