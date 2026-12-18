import { describe, expect, it } from "vitest";
import { U, as, ids, prisma } from "./helpers.js";

describe("quote → underwriting → policy lifecycle", () => {
  it("agent quotes via engine, underwriter approves, policy issues exactly once", async () => {
    const agent = await as(U.agent);
    const cust = await prisma.customer.findFirstOrThrow({ where: { email: "kabir.prospect@demo.insurecore.test" } });
    const q = await agent.post("/api/v1/quotes", { customerId: cust.id, productCode: "MOTOR", sumInsured: 500000, deductible: 5000, assetAge: 2, priorClaims: 0 });
    expect(q.status).toBe(201);
    expect(q.body.data.ruleVersion).toBe("2026.2");
    expect(Number(q.body.data.grossPremium)).toBeGreaterThan(0);
    expect(q.body.data.breakdown.length).toBeGreaterThan(3);
    const id = q.body.data.id;
    expect((await agent.post(`/api/v1/quotes/${id}/issue`)).body.error.code).toBe("INVALID_STATE");
    expect((await agent.post(`/api/v1/quotes/${id}/submit`)).status).toBe(200);
    expect((await agent.post(`/api/v1/quotes/${id}/decision`, { decision: "APPROVED", note: "ok" })).status).toBe(403);
    const uw = await as(U.uw);
    const dec = await uw.post(`/api/v1/quotes/${id}/decision`, { decision: "APPROVED", note: "Standard risk" });
    expect(dec.body.data.status).toBe("APPROVED");
    expect((await uw.post(`/api/v1/quotes/${id}/decision`, { decision: "REJECTED", note: "again" })).status).toBe(409);
    const [a, b] = await Promise.all([agent.post(`/api/v1/quotes/${id}/issue`), agent.post(`/api/v1/quotes/${id}/issue`)]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect(await prisma.policy.count({ where: { quoteId: id } })).toBe(1);
  });

  it("premium is reproducible from stored inputs and rule version", async () => {
    const q = await prisma.quote.findFirstOrThrow({ where: { ruleVersion: "2026.1", product: { code: "MOTOR" } } });
    const r = await fetch(`${process.env.ENGINE_URL}/api/v1/premium/calculate`, { method: "POST", headers: { "content-type": "application/json", "x-service-token": process.env.ENGINE_SERVICE_TOKEN! }, body: JSON.stringify(q.inputs) });
    expect((await r.json()).gross_premium).toBe(q.grossPremium.toFixed(2));
  });

  it("rejects invalid quote input and engine rule violations", async () => {
    const agent = await as(U.agent);
    const cust = await prisma.customer.findFirstOrThrow({ where: { email: "kabir.prospect@demo.insurecore.test" } });
    expect((await agent.post("/api/v1/quotes", { customerId: cust.id, productCode: "PET", sumInsured: 1, deductible: 0 })).status).toBe(400);
    const r = await agent.post("/api/v1/quotes", { customerId: cust.id, productCode: "MOTOR", sumInsured: 99000000, deductible: 0 });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("ENGINE_REJECTED");
  });

  it("endorsement computes premium delta and applies on approval", async () => {
    const pid = await ids.policyOf(U.asha, "MOTOR");
    const before = await prisma.policy.findUniqueOrThrow({ where: { id: pid } });
    const e = await (await as(U.asha)).post(`/api/v1/policies/${pid}/endorsements`, { type: "SUM_INSURED_CHANGE", changes: { sumInsured: 1000000 } });
    expect(e.status).toBe(201);
    expect(Number(e.body.data.premiumDelta)).toBeGreaterThan(0);
    const d = await (await as(U.uw)).post(`/api/v1/endorsements/${e.body.data.id}/decision`, { decision: "APPROVED", note: "verified valuation" });
    expect(d.status).toBe(200);
    const after = await prisma.policy.findUniqueOrThrow({ where: { id: pid } });
    expect(after.sumInsured.toFixed(2)).toBe("1000000.00");
    expect(after.version).toBe(before.version + 1);
  });

  it("renewal: window enforced, approved renewal creates successor policy once", async () => {
    const asha = await as(U.asha);
    const motor = await ids.policyOf(U.asha, "MOTOR");
    expect((await asha.post(`/api/v1/policies/${motor}/renewals`)).body.error.code).toBe("RENEWAL_WINDOW");
    const health = await ids.policyOf(U.asha, "HEALTH");
    expect((await asha.post(`/api/v1/policies/${health}/renewals`)).body.error.code).toBe("RENEWAL_EXISTS"); // seeded pending renewal
    const pending = await prisma.renewal.findFirstOrThrow({ where: { policyId: health, status: "PENDING" } });
    const r = await (await as(U.uw)).post(`/api/v1/renewals/${pending.id}/decision`, { decision: "APPROVED" });
    expect(r.body.data.newPolicyId).toBeTruthy();
    const np = await prisma.policy.findUniqueOrThrow({ where: { id: r.body.data.newPolicyId } });
    expect(np.renewedFromId).toBe(health);
  });

  it("policy expiry job expires lapsed policies", async () => {
    const p = await prisma.policy.findFirstOrThrow({ where: { status: "ACTIVE", customer: { email: U.meera }, product: { code: "HEALTH" } } });
    await prisma.policy.update({ where: { id: p.id }, data: { effectiveDate: new Date("2025-01-01"), expiryDate: new Date("2025-12-31") } });
    const { runJob } = await import("../src/jobs.js");
    expect(await runJob("expire-policies", {})).toBeGreaterThanOrEqual(1);
    expect((await prisma.policy.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("EXPIRED");
  });
});
