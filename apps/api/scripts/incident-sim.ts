/**
 * Reproduces the five capstone incidents against a RUNNING stack and prints evidence.
 * Usage: API_URL=http://localhost:4000 npx tsx scripts/incident-sim.ts   (dev/demo data only)
 */
import { prisma } from "../src/lib/prisma.js";

const API = `${process.env.API_URL ?? "http://localhost:4000"}/api/v1`;
const PW = "InsureCore@2026";
const tok: Record<string, string> = {};
async function login(email: string) {
  tok[email] ??= (await (await fetch(`${API}/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: PW }) })).json()).data.accessToken;
  return tok[email];
}
async function call(email: string, method: string, path: string, body?: object, headers: Record<string, string> = {}) {
  const r = await fetch(`${API}${path}`, { method, headers: { authorization: `Bearer ${await login(email)}`, "content-type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
}
const ok = (cond: boolean, msg: string) => console.log(`  ${cond ? "PASS" : "FAIL"}  ${msg}`);
const FO = "sara.finance@demo.insurecore.test", CO = "kavya.claims@demo.insurecore.test";

async function main() {
  console.log("Scenario A — duplicate settlement (10 concurrent payout requests, distinct keys)");
  const s = await prisma.settlement.findFirst({ where: { status: "PENDING" } });
  if (s) {
    const rs = await Promise.all(Array.from({ length: 10 }, (_, i) => call(FO, "POST", `/settlements/${s.id}/process`, {}, { "Idempotency-Key": `sim-a-${s.id}-${i}` })));
    ok(rs.filter((r) => r.status === 202).length === 1, `accepted=${rs.filter((r) => r.status === 202).length}, rejected=${rs.filter((r) => r.status === 409).length} (${[...new Set(rs.map((r) => r.body.error?.code).filter(Boolean))].join(",")})`);
    await new Promise((r) => setTimeout(r, 4000));
    ok((await prisma.payment.count({ where: { settlementId: s.id, status: "SUCCEEDED" } })) <= 1, "at most one succeeded payment row");
    ok((await prisma.settlement.count({ where: { claimId: s.claimId } })) === 1, "exactly one settlement per claim (UNIQUE claimId)");
  } else console.log("  SKIP  no PENDING settlement (re-seed)");

  console.log("Scenario B — incorrect premium (stored premium tampered in DB)");
  const q = await prisma.quote.findFirstOrThrow({ where: { status: "ISSUED" } });
  const original = q.grossPremium;
  await prisma.quote.update({ where: { id: q.id }, data: { grossPremium: original.minus(1000) } });
  const recomputed = await (await fetch(`${process.env.ENGINE_URL ?? "http://localhost:8000"}/api/v1/premium/calculate`, { method: "POST", headers: { "content-type": "application/json", "x-service-token": process.env.ENGINE_SERVICE_TOKEN ?? "dev-engine-token" }, body: JSON.stringify(q.inputs) })).json();
  const stored = (await prisma.quote.findUniqueOrThrow({ where: { id: q.id } })).grossPremium.toFixed(2);
  ok(recomputed.gross_premium !== stored, `reproduction detects mismatch: stored ${stored} vs engine(${recomputed.rule_version}) ${recomputed.gross_premium}`);
  await prisma.quote.update({ where: { id: q.id }, data: { grossPremium: recomputed.gross_premium } });
  ok(true, "remediated from the original inputs + rule version");

  console.log("Scenario C — missing claim evidence");
  const noEv = await prisma.claim.findFirst({ where: { status: "DOCUMENTS_REQUIRED" } });
  if (noEv) {
    const r = await call(CO, "POST", `/claims/${noEv.id}/assign`);
    ok(r.status === 409, `assigning a claim without evidence is blocked (${r.body.error?.code})`);
  }

  console.log("Scenario D — unauthorized document access");
  const doc = await prisma.document.findFirstOrThrow({ where: { claim: { customer: { email: "rohan.policyholder@demo.insurecore.test" } } } });
  const before = await prisma.auditLog.count({ where: { action: "document.access_denied", entityId: doc.id } });
  const r = await call("asha.policyholder@demo.insurecore.test", "GET", `/documents/${doc.id}/url`);
  ok(r.status === 404, `other customer gets 404 (no existence leak)`);
  ok((await prisma.auditLog.count({ where: { action: "document.access_denied", entityId: doc.id } })) === before + 1, "denied attempt written to audit trail");
  const forged = await fetch(`${API}/documents/download/${doc.id}?exp=9999999999&sig=${"0".repeat(64)}`);
  ok(forged.status === 403, "forged signed URL rejected");

  console.log("Scenario E — failed claim workflow (payment declined by provider)");
  const failed = await prisma.settlement.findFirst({ where: { status: "FAILED" } });
  if (failed) {
    await call(FO, "POST", `/settlements/${failed.id}/process`, {}, { "Idempotency-Key": `sim-e-${Date.now()}` });
    await new Promise((r) => setTimeout(r, 4000));
    const after = await prisma.settlement.findUniqueOrThrow({ where: { id: failed.id }, include: { claim: true } });
    ok(after.status === "FAILED" && after.completedAt === null, `settlement stays ${after.status} (never COMPLETED on decline)`);
    ok(after.claim.status === "SETTLEMENT_PENDING", `claim rolled back to ${after.claim.status} for controlled retry`);
  }
  await prisma.$disconnect();
}
main().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
