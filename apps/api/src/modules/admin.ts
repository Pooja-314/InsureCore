import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import { audit } from "../lib/audit.js";
import { can, invalidatePermissionCache } from "../lib/auth.js";
import { AppError, Page, ah, paged, parse, skipTake } from "../lib/http.js";
import { prisma, RoleName } from "../lib/prisma.js";
import { enqueue, type JobName } from "../lib/queue.js";

export const admin = Router();
const Password = z.string().min(12).max(128).regex(/[A-Z]/).regex(/[a-z]/).regex(/\d/);

admin.get("/users", can("user:manage"), ah(async (req, res) => {
  const p = parse(Page, req.query);
  const where = { ...(p.q ? { OR: [{ email: { contains: p.q, mode: "insensitive" as const } }, { fullName: { contains: p.q, mode: "insensitive" as const } }] } : {}),
    ...(p.status ? { role: { name: p.status as RoleName } } : {}) };
  res.json(await paged(p, prisma.user.count({ where }), prisma.user.findMany({ where, ...skipTake(p), orderBy: { createdAt: p.sort },
    select: { id: true, email: true, fullName: true, isActive: true, lockedUntil: true, createdAt: true, role: { select: { name: true } } } })));
}));

admin.post("/users", can("user:manage"), ah(async (req, res) => {
  const b = parse(z.object({ email: z.string().email().toLowerCase(), fullName: z.string().min(2).max(100), role: z.nativeEnum(RoleName), password: Password }), req.body);
  const role = await prisma.role.findUniqueOrThrow({ where: { name: b.role } });
  const user = await prisma.$transaction(async (tx) => {
    const u = await tx.user.create({ data: { email: b.email, fullName: b.fullName, roleId: role.id, passwordHash: await bcrypt.hash(b.password, 12) }, select: { id: true, email: true, fullName: true } });
    await audit(tx, req, "user.create", "User", u.id, { role: b.role });
    return u;
  });
  res.status(201).json({ data: user });
}));

admin.patch("/users/:id", can("user:manage"), ah(async (req, res) => {
  const b = parse(z.object({ isActive: z.boolean().optional(), role: z.nativeEnum(RoleName).optional(), unlock: z.boolean().optional() }), req.body);
  if (req.params.id === req.user!.id && (b.isActive === false || b.role)) throw new AppError(400, "SELF_MODIFY", "Administrators cannot deactivate or re-role themselves");
  const roleId = b.role ? (await prisma.role.findUniqueOrThrow({ where: { name: b.role } })).id : undefined;
  const u = await prisma.$transaction(async (tx) => {
    const u = await tx.user.update({ where: { id: req.params.id }, data: { isActive: b.isActive, roleId, ...(b.unlock ? { lockedUntil: null, failedLogins: 0 } : {}) }, select: { id: true, isActive: true } });
    if (b.isActive === false || b.role) await tx.refreshToken.updateMany({ where: { userId: u.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await audit(tx, req, "user.update", "User", u.id, b);
    return u;
  });
  res.json({ data: u });
}));

admin.get("/roles", can("user:manage"), ah(async (_req, res) => {
  const [roles, permissions] = await Promise.all([
    prisma.role.findMany({ include: { permissions: { include: { permission: true } } }, orderBy: { name: "asc" } }),
    prisma.permission.findMany({ orderBy: { key: "asc" } }),
  ]);
  res.json({ data: { roles: roles.map((r) => ({ id: r.id, name: r.name, description: r.description, permissions: r.permissions.map((p) => p.permission.key) })), permissions: permissions.map((p) => p.key) } });
}));

admin.put("/roles/:name/permissions", can("user:manage"), ah(async (req, res) => {
  const name = parse(z.nativeEnum(RoleName), req.params.name);
  const { permissions } = parse(z.object({ permissions: z.array(z.string()).max(100) }), req.body);
  if (name === "ADMIN" && !permissions.includes("user:manage")) throw new AppError(400, "LOCKOUT_GUARD", "ADMIN must keep user:manage");
  const role = await prisma.role.findUniqueOrThrow({ where: { name } });
  const perms = await prisma.permission.findMany({ where: { key: { in: permissions } } });
  if (perms.length !== permissions.length) throw new AppError(400, "UNKNOWN_PERMISSION", "Unknown permission key");
  await prisma.$transaction(async (tx) => {
    await tx.rolePermission.deleteMany({ where: { roleId: role.id } });
    await tx.rolePermission.createMany({ data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })) });
    await audit(tx, req, "role.permissions_update", "Role", role.id, { permissions });
  });
  invalidatePermissionCache();
  res.json({ data: { role: name, permissions } });
}));

admin.get("/audit", can("audit:read"), ah(async (req, res) => {
  const p = parse(Page.extend({ entity: z.string().max(40).optional(), entityId: z.string().max(40).optional() }), req.query);
  const where = { ...(p.entity ? { entity: p.entity } : {}), ...(p.entityId ? { entityId: p.entityId } : {}), ...(p.q ? { action: { contains: p.q } } : {}) };
  const out = await paged(p, prisma.auditLog.count({ where }), prisma.auditLog.findMany({ where, ...skipTake(p), orderBy: { createdAt: p.sort } }));
  res.json({ ...out, data: out.data.map((a) => ({ ...a, id: a.id.toString() })) });
}));

admin.get("/jobs", can("audit:read"), ah(async (req, res) => {
  const p = parse(Page, req.query);
  const where = p.status ? { status: p.status as never } : {};
  res.json(await paged(p, prisma.jobRecord.count({ where }), prisma.jobRecord.findMany({ where, ...skipTake(p), orderBy: { createdAt: p.sort } })));
}));

/** Controlled recovery: re-enqueue a FAILED job under a new attempt key (handlers are idempotent). */
admin.post("/jobs/:id/retry", can("user:manage"), ah(async (req, res) => {
  const job = await prisma.jobRecord.findUnique({ where: { id: req.params.id } });
  if (!job) throw new AppError(404, "NOT_FOUND", "Job not found");
  if (job.status !== "FAILED") throw new AppError(409, "INVALID_STATE", "Only FAILED jobs can be retried");
  const rec = await enqueue(job.queue as JobName, `${job.jobKey}:retry${Date.now()}`, job.payload as Record<string, string>);
  await audit(prisma, req, "job.retry", "JobRecord", job.id, { newJob: rec.id });
  res.status(202).json({ data: rec });
}));
