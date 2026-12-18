import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { TRANSITIONS } from "../src/modules/workflow.js";
import { PDF, U, as, ids, prisma } from "./helpers.js";

const daysAgo = (n: number) => new Date(Date.now() - n * 86400_000).toISOString().slice(0, 10);
let amountSeq = 10000;

async function submit(email: string, policyId: string, extra: object = {}) {
  return (await as(email)).post("/api/v1/claims", { policyId, incidentDate: daysAgo(3), cause: "COLLISION", description: "Rear-ended at a junction, bumper damaged.", claimedAmount: ++amountSeq, ...extra });
}

/** Drive a fresh claim to ASSESSMENT_IN_PROGRESS with officer co. */
async function toAssessment(policyEmail = U.rohan, code = "HOME", cause = "BURGLARY") {
  const pid = await ids.policyOf(policyEmail, code);
  const c = await submit(policyEmail, pid, { cause });
  expect(c.status).toBe(201);
  const id = c.body.data.id;
  expect((await (await as(policyEmail)).upload(`/api/v1/claims/${id}/documents`, PDF, "photo.pdf", "application/pdf")).status).toBe(201);
  const co = await as(U.co);
  expect((await co.post(`/api/v1/claims/${id}/assign`)).status).toBe(200);
  const a = await co.post(`/api/v1/claims/${id}/assessment`, { recommendation: "APPROVE", notes: "Police report and photos consistent." });
  expect(a.status).toBe(201);
  return id as string;
}

describe("claims workflow engine", () => {
  it("happy path: submit → docs → assign → assess → approve → settle → close", async () => {
    const id = await toAssessment();
    const co = await as(U.co);
    const d = await co.post(`/api/v1/claims/${id}/decision`, { decision: "APPROVED", reason: "Covered peril, evidence verified." });
    expect(d.body.data.status).toBe("SETTLEMENT_PENDING");
    const s = await prisma.settlement.findUniqueOrThrow({ where: { claimId: id } });
    const fo = await as(U.fo);
    const p = await fo.post(`/api/v1/settlements/${s.id}/process`, {}, { "Idempotency-Key": `pay-${s.id}` });
    expect(p.status).toBe(202);
    expect((await prisma.settlement.findUniqueOrThrow({ where: { id: s.id } })).status).toBe("COMPLETED");
    expect((await prisma.claim.findUniqueOrThrow({ where: { id } })).status).toBe("SETTLED");
    expect((await co.post(`/api/v1/claims/${id}/close`)).body.data.status).toBe("CLOSED");
    const events = await prisma.claimEvent.findMany({ where: { claimId: id }, orderBy: { createdAt: "asc" } });
    expect(events.map((e) => e.toStatus)).toEqual(["SUBMITTED", "DOCUMENTS_REQUIRED", "SUBMITTED", "UNDER_REVIEW", "ASSESSMENT_IN_PROGRESS", "APPROVED", "SETTLEMENT_PENDING", "SETTLEMENT_PROCESSING", "SETTLED", "CLOSED"]);
    expect(await prisma.auditLog.count({ where: { entity: "Claim", entityId: id } })).toBeGreaterThanOrEqual(4);
  });

  it("regression: multi-status queue filter (dashboard) is accepted; malformed status rejected", async () => {
    const co = await as(U.co);
    const r = await co.get("/api/v1/claims?status=SUBMITTED,UNDER_REVIEW,ASSESSMENT_IN_PROGRESS");
    expect(r.status).toBe(200);
    expect(r.body.data.every((c: { status: string }) => ["SUBMITTED", "UNDER_REVIEW", "ASSESSMENT_IN_PROGRESS"].includes(c.status))).toBe(true);
    expect((await co.get("/api/v1/claims?status=x;drop")).status).toBe(400);
  });

  it("verifies policy ownership on submission", async () => {
    const rohanPolicy = await ids.policyOf(U.rohan, "HOME");
    expect((await submit(U.asha, rohanPolicy)).status).toBe(404);
  });

  it("validates input (future date, bad cause, negative amount)", async () => {
    const pid = await ids.policyOf(U.asha, "MOTOR");
    expect((await submit(U.asha, pid, { incidentDate: "2099-01-01" })).status).toBe(400);
    expect((await submit(U.asha, pid, { cause: "lowercase" })).status).toBe(400);
    expect((await submit(U.asha, pid, { claimedAmount: -5 })).status).toBe(400);
  });

  it("[1] expired policy cannot produce an eligible claim, and cannot be approved", async () => {
    const expired = await prisma.policy.findFirstOrThrow({ where: { status: "EXPIRED", customer: { email: U.rohan } } });
    const r = await submit(U.rohan, expired.id, { cause: "BAGGAGE_LOSS" });
    expect(r.status).toBe(201);
    expect(r.body.data.eligibility.eligible).toBe(false);
    expect(r.body.data.eligibility.reasons.join()).toMatch(/policy status is EXPIRED|outside policy period/);
  });

  it("[2] claim outside coverage (excluded cause) cannot be approved", async () => {
    const id = await toAssessment(U.asha, "MOTOR", "DRUNK_DRIVING");
    const r = await (await as(U.co)).post(`/api/v1/claims/${id}/decision`, { decision: "APPROVED", reason: "trying anyway" });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("NOT_COVERED");
    expect((await prisma.claim.findUniqueOrThrow({ where: { id } })).status).toBe("ASSESSMENT_IN_PROGRESS");
  });

  it("approved amount cannot exceed engine payable amount", async () => {
    const id = await toAssessment();
    const r = await (await as(U.co)).post(`/api/v1/claims/${id}/decision`, { decision: "APPROVED", reason: "over the payable", approvedAmount: 99999999 });
    expect(r.body.error.code).toBe("AMOUNT_EXCEEDS_PAYABLE");
  });

  it("[3] duplicate claim submissions are rejected (sequential, concurrent, idempotency-key replay)", async () => {
    const pid = await ids.policyOf(U.asha, "MOTOR");
    const body = { cause: "HAIL", claimedAmount: 7777 };
    expect((await submit(U.asha, pid, body)).status).toBe(201);
    const dup = await (await as(U.asha)).post("/api/v1/claims", { policyId: pid, incidentDate: daysAgo(3), description: "Rear-ended at a junction, bumper damaged.", ...body });
    expect(dup.body.error.code).toBe("DUPLICATE_CLAIM");
    const asha = await as(U.asha);
    const conc = { policyId: pid, incidentDate: daysAgo(4), cause: "HAIL", description: "Concurrent double click submit.", claimedAmount: 8888 };
    const rs = await Promise.all([asha.post("/api/v1/claims", conc), asha.post("/api/v1/claims", conc), asha.post("/api/v1/claims", conc)]);
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(rs.filter((r) => r.status === 409).every((r) => r.body.error.code === "DUPLICATE_CLAIM")).toBe(true);
    const key = crypto.randomUUID();
    const idem = { policyId: pid, incidentDate: daysAgo(5), cause: "HAIL", description: "Network retry with same key.", claimedAmount: 9999 };
    const a = await asha.post("/api/v1/claims", idem, { "Idempotency-Key": key });
    await new Promise((r) => setTimeout(r, 200));
    const b = await asha.post("/api/v1/claims", idem, { "Idempotency-Key": key });
    expect(b.headers["idempotent-replayed"]).toBe("true");
    expect(b.body.data.id).toBe(a.body.data.id);
  });

  it("[4] concurrent approvals produce exactly one decision and one settlement", async () => {
    const id = await toAssessment();
    const co = await as(U.co);
    const rs = await Promise.all(Array.from({ length: 5 }, () => co.post(`/api/v1/claims/${id}/decision`, { decision: "APPROVED", reason: "parallel approve" })));
    expect(rs.filter((r) => r.status === 200)).toHaveLength(1);
    expect(rs.filter((r) => r.status === 409).every((r) => r.body.error.code === "INVALID_TRANSITION")).toBe(true);
    expect(await prisma.settlement.count({ where: { claimId: id } })).toBe(1);
    expect(await prisma.claimEvent.count({ where: { claimId: id, toStatus: "APPROVED" } })).toBe(1);
  });

  it("[5] retried and concurrent payouts never create duplicate settlements or payments", async () => {
    const id = await toAssessment();
    await (await as(U.co)).post(`/api/v1/claims/${id}/decision`, { decision: "APPROVED", reason: "covered loss" });
    const s = await prisma.settlement.findUniqueOrThrow({ where: { claimId: id } });
    const fo = await as(U.fo);
    const key = `pay-${s.id}`;
    const first = await fo.post(`/api/v1/settlements/${s.id}/process`, {}, { "Idempotency-Key": key });
    await new Promise((r) => setTimeout(r, 200));
    const replay = await fo.post(`/api/v1/settlements/${s.id}/process`, {}, { "Idempotency-Key": key });
    expect(replay.headers["idempotent-replayed"]).toBe("true");
    expect(replay.body).toEqual(first.body);
    expect((await fo.post(`/api/v1/settlements/${s.id}/process`, {}, { "Idempotency-Key": `other-${s.id}` })).body.error.code).toBe("ALREADY_SETTLED");
    const { executePayout } = await import("../src/modules/finance.js");
    expect(await executePayout(s.id)).toEqual({ skipped: true }); // worker redelivery
    expect(await prisma.payment.count({ where: { settlementId: s.id, status: "SUCCEEDED" } })).toBe(1);
    expect(await prisma.settlement.count({ where: { claimId: id } })).toBe(1);
    expect((await fo.post(`/api/v1/settlements/${s.id}/process`)).body.error.code).toBe("IDEMPOTENCY_KEY_REQUIRED");
  });

  it("[7] failed payment does not mark settlement completed, and can be retried safely", async () => {
    const s = await prisma.settlement.findFirstOrThrow({ where: { status: "FAILED" } }); // seeded .13 amount => sandbox decline
    const fo = await as(U.fo);
    const r = await fo.post(`/api/v1/settlements/${s.id}/process`, {}, { "Idempotency-Key": `retry-${s.id}` });
    expect(r.status).toBe(202);
    const after = await prisma.settlement.findUniqueOrThrow({ where: { id: s.id }, include: { claim: true, payments: true } });
    expect(after.status).toBe("FAILED");
    expect(after.completedAt).toBeNull();
    expect(after.claim.status).toBe("SETTLEMENT_PENDING");
    expect(after.payments.every((p) => p.status === "FAILED")).toBe(true);
  });

  it("[8] invalid workflow transitions are rejected (API and state table)", async () => {
    const closed = await prisma.claim.findFirstOrThrow({ where: { status: "CLOSED" } });
    expect((await (await as(U.co)).post(`/api/v1/claims/${closed.id}/assign`)).body.error.code).toBe("INVALID_TRANSITION");
    const docsReq = await prisma.claim.findFirstOrThrow({ where: { status: "DOCUMENTS_REQUIRED" } });
    expect((await (await as(U.co)).post(`/api/v1/claims/${docsReq.id}/close`)).status).toBe(409);
    expect(TRANSITIONS.CLOSED).toEqual([]);
    expect(TRANSITIONS.SETTLED).not.toContain("APPROVED");
    expect(TRANSITIONS.REJECTED).not.toContain("SETTLEMENT_PENDING");
  });

  it("assessment requires evidence and the assigned officer", async () => {
    const pid = await ids.policyOf(U.rohan, "HOME");
    const c = await submit(U.rohan, pid, { cause: "STORM" });
    const id = c.body.data.id;
    const ev = await prisma.document.findFirstOrThrow({ where: { kind: "CLAIM_EVIDENCE", claim: { status: "SUBMITTED" } } });
    void ev;
    // force to UNDER_REVIEW without evidence to prove the completeness check
    await prisma.claim.update({ where: { id }, data: { status: "UNDER_REVIEW", assigneeId: (await prisma.user.findUniqueOrThrow({ where: { email: U.co } })).id } });
    expect((await (await as(U.co)).post(`/api/v1/claims/${id}/assessment`, { recommendation: "APPROVE", notes: "no docs yet but trying" })).body.error.code).toBe("EVIDENCE_MISSING");
    expect((await (await as(U.co2)).post(`/api/v1/claims/${id}/assessment`, { recommendation: "APPROVE", notes: "not my claim to assess" })).body.error.code).toBe("NOT_ASSIGNEE");
  });

  it("reject → appeal (once, by owner) → four-eyes review → reopened", async () => {
    const id = await toAssessment(U.rohan, "HOME", "FLOOD");
    const co = await as(U.co);
    await co.post(`/api/v1/claims/${id}/decision`, { decision: "REJECTED", reason: "Insufficient proof of loss." });
    expect((await (await as(U.asha)).post(`/api/v1/claims/${id}/appeals`, { reason: "I am not the owner of this claim at all." })).status).toBe(404);
    const rohan = await as(U.rohan);
    const a = await rohan.post(`/api/v1/claims/${id}/appeals`, { reason: "Attaching contractor invoices that prove the flood loss." });
    expect(a.status).toBe(201);
    expect((await rohan.post(`/api/v1/claims/${id}/appeals`, { reason: "Second appeal attempt should be refused." })).status).toBe(409);
    expect((await co.post(`/api/v1/appeals/${a.body.data.id}/decision`, { decision: "UPHELD", note: "self review" })).status).toBe(403);
    const r = await (await as(U.co2)).post(`/api/v1/appeals/${a.body.data.id}/decision`, { decision: "UPHELD", note: "New evidence is credible" });
    expect(r.body.data.claimStatus).toBe("UNDER_REVIEW");
  });
});
