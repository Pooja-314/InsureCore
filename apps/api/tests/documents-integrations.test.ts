import { describe, expect, it, vi } from "vitest";
import { RetryableError, paymentSandbox, sniffMime, withRetry } from "../src/integrations/index.js";
import { PDF, U, api, as, prisma } from "./helpers.js";

describe("document security", () => {
  it("[6] unauthorized users cannot access claim documents", async () => {
    const doc = await prisma.document.findFirstOrThrow({ where: { claim: { customer: { email: U.rohan } } } });
    expect((await (await as(U.asha)).get(`/api/v1/documents/${doc.id}/url`)).status).toBe(404);
    expect((await (await as(U.fo)).get(`/api/v1/documents/${doc.id}/url`)).status).toBe(403); // no document:read permission
    expect((await (await as(U.agent2)).get(`/api/v1/documents/${doc.id}/url`)).status).toBe(404); // not their customer
    expect(await prisma.auditLog.count({ where: { action: "document.access_denied", entityId: doc.id } })).toBeGreaterThan(0);
  });

  it("owner gets a short-lived signed URL; tampered or expired signatures fail", async () => {
    const doc = await prisma.document.findFirstOrThrow({ where: { claim: { customer: { email: U.rohan } } } });
    const r = await (await as(U.rohan)).get(`/api/v1/documents/${doc.id}/url`);
    expect(r.status).toBe(200);
    const url: string = r.body.data.url;
    const ok = await api().get(url);
    expect(ok.status).toBe(200);
    expect(ok.headers["content-disposition"]).toMatch(/attachment/);
    // Flip the first hex digit to a guaranteed-different one (a fixed "0" was a no-op 1 in 16 runs).
    const tampered = url.replace(/sig=(.)/, (_m, c: string) => `sig=${c === "0" ? "1" : "0"}`);
    expect((await api().get(tampered)).status).toBe(403);
    expect((await api().get(url.replace(/exp=\d+/, "exp=1000"))).status).toBe(403);
  });

  it("rejects spoofed MIME, wrong extension, oversized and missing files", async () => {
    const claim = await prisma.claim.findFirstOrThrow({ where: { status: "DOCUMENTS_REQUIRED", customer: { email: U.asha } } });
    const asha = await as(U.asha);
    expect((await asha.upload(`/api/v1/claims/${claim.id}/documents`, Buffer.from("MZ executable"), "evil.pdf", "application/pdf")).status).toBe(415);
    expect((await asha.upload(`/api/v1/claims/${claim.id}/documents`, PDF, "doc.exe", "application/pdf")).status).toBe(415);
    expect((await asha.upload(`/api/v1/claims/${claim.id}/documents`, Buffer.concat([PDF, Buffer.alloc(6 * 1024 * 1024)]), "big.pdf", "application/pdf")).status).toBe(413);
    expect((await asha.post(`/api/v1/claims/${claim.id}/documents`)).status).toBe(400);
  });

  it("valid evidence upload moves DOCUMENTS_REQUIRED → SUBMITTED and stores under a random key", async () => {
    const claim = await prisma.claim.findFirstOrThrow({ where: { status: "DOCUMENTS_REQUIRED", customer: { email: U.asha } } });
    const r = await (await as(U.asha)).upload(`/api/v1/claims/${claim.id}/documents`, PDF, "../../etc/passwd photo.pdf", "application/pdf");
    expect(r.status).toBe(201);
    const doc = await prisma.document.findUniqueOrThrow({ where: { id: r.body.data.id } });
    expect(doc.originalName).toBe("passwd_photo.pdf");
    expect(doc.storageKey).not.toContain("passwd");
    expect((await prisma.claim.findUniqueOrThrow({ where: { id: claim.id } })).status).toBe("SUBMITTED");
  });

  it("identity document runs the MOCK verifier and soft-delete keeps retention", async () => {
    const policy = await prisma.policy.findFirstOrThrow({ where: { customer: { email: U.rohan }, status: "ACTIVE" } });
    const r = await (await as(U.rohan)).upload(`/api/v1/policies/${policy.id}/documents`, PDF, "id.pdf", "application/pdf", "IDENTITY");
    expect(r.body.data.verification).toBe("MOCK_VERIFIED");
    const del = await (await as(U.co)).delete(`/api/v1/documents/${r.body.data.id}`);
    expect(del.status).toBe(200);
    const doc = await prisma.document.findUniqueOrThrow({ where: { id: r.body.data.id } });
    expect(doc.deletedAt).not.toBeNull();
    expect(doc.retainUntil!.getTime()).toBeGreaterThan(Date.now() + 6 * 365 * 86400_000);
  });

  it("sniffs magic bytes", () => {
    expect(sniffMime(PDF)).toBe("application/pdf");
    expect(sniffMime(Buffer.from([0xff, 0xd8, 0xff, 0x00]))).toBe("image/jpeg");
    expect(sniffMime(Buffer.from("GIF89a"))).toBeNull();
  });
});

describe("integrations", () => {
  const signed = (body: object) => { const s = JSON.stringify(body); return { s, sig: paymentSandbox.sign(s) }; };

  it("webhook: rejects bad signature and stale timestamp", async () => {
    const { s } = signed({ id: "evt_x", type: "payment.succeeded", data: { idempotencyKey: "k", providerRef: "r" } });
    expect((await api().post("/api/v1/webhooks/payments").set("content-type", "application/json").set("x-sandbox-signature", "t=1,v1=00").send(s)).status).toBe(401);
    const old = paymentSandbox.sign(s, Math.floor(Date.now() / 1000) - 3600);
    expect((await api().post("/api/v1/webhooks/payments").set("content-type", "application/json").set("x-sandbox-signature", old).send(s)).status).toBe(401);
  });

  it("webhook: valid event processed once, duplicate delivery ignored", async () => {
    const evt = { id: `evt_${Date.now()}`, type: "payment.succeeded", data: { idempotencyKey: "unknown", providerRef: "sbx_1" } };
    const { s, sig } = signed(evt);
    const send = () => api().post("/api/v1/webhooks/payments").set("content-type", "application/json").set("x-sandbox-signature", sig).send(s);
    expect((await send()).body.data).toEqual({ received: true });
    expect((await send()).body.data).toEqual({ received: true, duplicate: true });
    expect(await prisma.integrationEvent.count({ where: { eventId: evt.id } })).toBe(1);
  });

  it("webhook completes a PROCESSING settlement (async confirmation path)", async () => {
    const s = await prisma.settlement.findFirstOrThrow({ where: { status: "PENDING" } });
    await prisma.settlement.update({ where: { id: s.id }, data: { status: "PROCESSING" } });
    await prisma.claim.update({ where: { id: s.claimId }, data: { status: "SETTLEMENT_PROCESSING" } });
    const { s: body, sig } = signed({ id: `evt_c_${s.id}`, type: "payment.succeeded", data: { idempotencyKey: s.idempotencyKey, providerRef: `sbx_wh_${s.id}` } });
    await api().post("/api/v1/webhooks/payments").set("content-type", "application/json").set("x-sandbox-signature", sig).send(body);
    expect((await prisma.settlement.findUniqueOrThrow({ where: { id: s.id } })).status).toBe("COMPLETED");
    expect((await prisma.claim.findUniqueOrThrow({ where: { id: s.claimId } })).status).toBe("SETTLED");
  });

  it("retry: bounded attempts with backoff, only for retryable errors", async () => {
    const fn = vi.fn().mockRejectedValueOnce(new RetryableError("t1")).mockRejectedValueOnce(new RetryableError("t2")).mockResolvedValue("ok");
    expect(await withRetry(fn, { attempts: 3, baseMs: 1 })).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(3);
    const perm = vi.fn().mockRejectedValue(new Error("declined"));
    await expect(withRetry(perm, { attempts: 3, baseMs: 1 })).rejects.toThrow("declined");
    expect(perm).toHaveBeenCalledTimes(1);
    const always = vi.fn().mockRejectedValue(new RetryableError("down"));
    await expect(withRetry(always, { attempts: 3, baseMs: 1 })).rejects.toThrow("down");
    expect(always).toHaveBeenCalledTimes(3);
  });

  it("payment sandbox is idempotent per key and recovers from transient failures", async () => {
    const a = await paymentSandbox.createPayout("idem-1", "100.00");
    expect(await paymentSandbox.createPayout("idem-1", "100.00")).toEqual(a);
    await expect(paymentSandbox.createPayout("idem-2", "50.99")).rejects.toThrow(RetryableError);
    const r = await withRetry(() => paymentSandbox.createPayout("idem-2", "50.99"), { attempts: 3, baseMs: 1 });
    expect(r.status).toBe("succeeded");
    expect((await paymentSandbox.createPayout("idem-3", "10.13")).status).toBe("declined");
  });

  it("engine outage returns a safe 503 instead of a stack trace", async () => {
    const { config } = await import("../src/config.js");
    const orig = config.ENGINE_URL;
    config.ENGINE_URL = "http://127.0.0.1:9";
    try {
      const cust = await prisma.customer.findFirstOrThrow({ where: { email: "kabir.prospect@demo.insurecore.test" } });
      const r = await (await as(U.agent)).post("/api/v1/quotes", { customerId: cust.id, productCode: "TRAVEL", sumInsured: 100000, deductible: 0 });
      expect(r.status).toBe(503);
      expect(r.body.error.code).toBe("ENGINE_UNAVAILABLE");
      expect(JSON.stringify(r.body)).not.toMatch(/at .*\.ts/);
    } finally { config.ENGINE_URL = orig; }
  });

  it("health, readiness, request ids, 404 format", async () => {
    expect((await api().get("/health")).body.status).toBe("ok");
    const r = await api().get("/api/v1/nope").set("x-request-id", "test-req-12345");
    expect(r.status).toBe(401); // unknown routes under /api/v1 still require auth first
    expect(r.headers["x-request-id"]).toBe("test-req-12345");
    expect((await api().get("/unknown")).body.error.code).toBe("ROUTE_NOT_FOUND");
  });

  it("failed jobs can be retried by admin (controlled recovery)", async () => {
    const job = await prisma.jobRecord.findFirstOrThrow({ where: { status: "FAILED" } });
    const r = await (await as(U.admin)).post(`/api/v1/admin/jobs/${job.id}/retry`);
    expect(r.status).toBe(202);
    expect((await (await as(U.asha)).post(`/api/v1/admin/jobs/${job.id}/retry`)).status).toBe(403);
  });
});
