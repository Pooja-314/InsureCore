import { describe, expect, it } from "vitest";
import { PASSWORD, U, api, as, prisma } from "./helpers.js";

const cookieOf = (r: { headers: Record<string, unknown> }) => ((r.headers["set-cookie"] as string[]) ?? []).find((c) => c.startsWith("ic_refresh="))!.split(";")[0];

describe("authentication", () => {
  it("logs in and returns role + permissions, sets httpOnly strict refresh cookie", async () => {
    const r = await api().post("/api/v1/auth/login").send({ email: U.asha, password: PASSWORD });
    expect(r.status).toBe(200);
    expect(r.body.data.user.role).toBe("POLICYHOLDER");
    expect(r.body.data.user.permissions).toContain("claim:submit");
    const raw = (r.headers["set-cookie"] as unknown as string[]).join(";");
    expect(raw).toMatch(/HttpOnly/);
    expect(raw).toMatch(/SameSite=Strict/);
  });

  it("rejects bad credentials with a generic error and validates input", async () => {
    expect((await api().post("/api/v1/auth/login").send({ email: U.asha, password: "wrong" })).body.error.code).toBe("INVALID_CREDENTIALS");
    expect((await api().post("/api/v1/auth/login").send({ email: "nobody@x.test", password: "wrong" })).body.error.code).toBe("INVALID_CREDENTIALS");
    expect((await api().post("/api/v1/auth/login").send({ email: "not-an-email" })).status).toBe(400);
  });

  it("locks the account after 5 failures", async () => {
    for (let i = 0; i < 5; i++) await api().post("/api/v1/auth/login").send({ email: U.agent2, password: "bad" });
    const r = await api().post("/api/v1/auth/login").send({ email: U.agent2, password: PASSWORD });
    expect(r.status).toBe(423);
    await prisma.user.update({ where: { email: U.agent2 }, data: { lockedUntil: null, failedLogins: 0 } });
  });

  it("rotates refresh tokens and revokes the family on reuse", async () => {
    const login = await api().post("/api/v1/auth/login").send({ email: U.rohan, password: PASSWORD });
    const c1 = cookieOf(login);
    expect((await api().post("/api/v1/auth/refresh").set("cookie", c1)).body.error.code).toBe("CSRF_HEADER_MISSING");
    const r1 = await api().post("/api/v1/auth/refresh").set("cookie", c1).set("x-requested-with", "insurecore");
    expect(r1.status).toBe(200);
    const c2 = cookieOf(r1);
    expect(c2).not.toEqual(c1);
    const reuse = await api().post("/api/v1/auth/refresh").set("cookie", c1).set("x-requested-with", "insurecore");
    expect(reuse.body.error.code).toBe("TOKEN_REUSED");
    // the legitimately rotated token is now revoked too (whole family)
    expect((await api().post("/api/v1/auth/refresh").set("cookie", c2).set("x-requested-with", "insurecore")).status).toBe(401);
  });

  it("logout revokes the session", async () => {
    const c = cookieOf(await api().post("/api/v1/auth/login").send({ email: U.meera, password: PASSWORD }));
    await api().post("/api/v1/auth/logout").set("cookie", c).set("x-requested-with", "insurecore");
    expect((await api().post("/api/v1/auth/refresh").set("cookie", c).set("x-requested-with", "insurecore")).status).toBe(401);
  });

  it("rejects missing or tampered access tokens", async () => {
    expect((await api().get("/api/v1/policies")).status).toBe(401);
    expect((await api().get("/api/v1/policies").set("authorization", "Bearer abc.def.ghi")).body.error.code).toBe("TOKEN_INVALID");
  });
});

describe("authorization (RBAC + record level)", () => {
  it("enforces permissions server-side per role", async () => {
    expect((await (await as(U.asha)).get("/api/v1/admin/users")).status).toBe(403);
    expect((await (await as(U.fo)).post("/api/v1/quotes", { productCode: "MOTOR" })).status).toBe(403);
    expect((await (await as(U.asha)).get("/api/v1/settlements")).status).toBe(403);
    expect((await (await as(U.admin)).get("/api/v1/admin/users")).status).toBe(200);
  });

  it("policyholders only see their own policies; other customers' records are 404", async () => {
    const asha = await as(U.asha);
    const list = await asha.get("/api/v1/policies?pageSize=100");
    expect(list.body.data.every((p: { customer: { fullName: string } }) => p.customer.fullName === "Asha Verma")).toBe(true);
    const rohanPolicy = await prisma.policy.findFirstOrThrow({ where: { customer: { email: U.rohan } } });
    expect((await asha.get(`/api/v1/policies/${rohanPolicy.id}`)).status).toBe(404);
  });

  it("agents only see their own book of customers", async () => {
    const r = await (await as(U.agent)).get("/api/v1/customers?pageSize=100");
    expect(r.body.data.map((c: { fullName: string }) => c.fullName)).not.toContain("Meera Iyer");
  });

  it("masks sensitive fields (national ID always, phone for back office)", async () => {
    const c = await prisma.customer.findFirstOrThrow({ where: { email: U.asha } });
    const r = await (await as(U.co)).get(`/api/v1/customers/${c.id}`);
    expect(r.body.data.nationalId).toBe("XXXX-XXXX-AV01");
    expect(r.body.data.nationalIdEnc).toBeUndefined();
    expect(r.body.data.phone).toMatch(/^•+001$/);
  });

  it("admin role permission changes take effect and are audited; admin cannot remove own user:manage", async () => {
    const admin = await as(U.admin);
    expect((await admin.put("/api/v1/admin/roles/ADMIN/permissions", { permissions: ["audit:read"] })).body.error.code).toBe("LOCKOUT_GUARD");
    const roles = await admin.get("/api/v1/admin/roles");
    const fin = roles.body.data.roles.find((r: { name: string }) => r.name === "FINANCE_OFFICER");
    expect((await admin.put("/api/v1/admin/roles/FINANCE_OFFICER/permissions", { permissions: fin.permissions })).status).toBe(200);
    expect(await prisma.auditLog.count({ where: { action: "role.permissions_update" } })).toBeGreaterThan(0);
  });

  it("audit log is immutable at the database level", async () => {
    await expect(prisma.$executeRawUnsafe(`UPDATE "AuditLog" SET action = 'tampered'`)).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRawUnsafe(`DELETE FROM "AuditLog"`)).rejects.toThrow(/append-only/);
  });
});
