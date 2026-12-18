import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { Router, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { config, isProd } from "../config.js";
import { audit } from "../lib/audit.js";
import { authenticate, permissionsFor, signAccess } from "../lib/auth.js";
import { sha256 } from "../lib/crypto.js";
import { AppError, ah, parse } from "../lib/http.js";
import { prisma } from "../lib/prisma.js";

export const auth = Router();
const COOKIE = "ic_refresh";
const MAX_FAILS = 5;
const LOCK_MIN = 15;

// shortcut: in-memory rate-limit store, per instance; move to a Redis store when running >1 API replica.
const loginLimiter = rateLimit({ windowMs: 15 * 60_000, limit: config.NODE_ENV === "test" ? 1000 : 20, standardHeaders: true, legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many login attempts, try later" } } });

const cookieOpts = { httpOnly: true, secure: isProd, sameSite: "strict" as const, path: "/api/v1/auth" };

async function issueSession(res: Response, user: { id: string; email: string; role: { name: string } }, familyId: string, ua?: string) {
  const raw = crypto.randomBytes(48).toString("base64url");
  const rt = await prisma.refreshToken.create({
    data: { userId: user.id, tokenHash: sha256(raw), familyId, userAgent: ua?.slice(0, 200), expiresAt: new Date(Date.now() + config.REFRESH_TOKEN_TTL_DAYS * 86400_000) },
  });
  res.cookie(COOKIE, raw, { ...cookieOpts, maxAge: config.REFRESH_TOKEN_TTL_DAYS * 86400_000 });
  const role = user.role.name as never;
  return { rt, body: { accessToken: signAccess({ id: user.id, email: user.email, role }), user: { id: user.id, email: user.email, role, permissions: [...await permissionsFor(role)] } } };
}

/** Cookie-authenticated endpoints need a custom header: browsers cannot send it cross-site without CORS approval (CSRF guard). */
function requireCsrfHeader(req: Request) {
  if (req.header("x-requested-with") !== "insurecore") throw new AppError(403, "CSRF_HEADER_MISSING", "Missing X-Requested-With header");
}

auth.post("/login", loginLimiter, ah(async (req, res) => {
  const { email, password } = parse(z.object({ email: z.string().email().toLowerCase(), password: z.string().min(1).max(200) }), req.body);
  const user = await prisma.user.findUnique({ where: { email }, include: { role: true } });
  const invalid = new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  if (!user || !user.isActive) { await bcrypt.compare(password, "$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv"); throw invalid; }
  if (user.lockedUntil && user.lockedUntil > new Date()) throw new AppError(423, "ACCOUNT_LOCKED", "Account temporarily locked after repeated failures");
  if (!(await bcrypt.compare(password, user.passwordHash))) {
    const fails = user.failedLogins + 1;
    await prisma.user.update({ where: { id: user.id }, data: { failedLogins: fails >= MAX_FAILS ? 0 : fails, lockedUntil: fails >= MAX_FAILS ? new Date(Date.now() + LOCK_MIN * 60_000) : null } });
    await audit(prisma, req, fails >= MAX_FAILS ? "auth.locked" : "auth.login_failed", "User", user.id);
    throw invalid;
  }
  await prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null } });
  const { body } = await issueSession(res, user, crypto.randomUUID(), req.headers["user-agent"]);
  await audit(prisma, { ...req, user: { id: user.id, role: user.role.name, email } } as Request, "auth.login", "User", user.id);
  res.json({ data: body });
}));

auth.post("/refresh", ah(async (req, res) => {
  requireCsrfHeader(req);
  const raw = req.cookies?.[COOKIE];
  if (!raw) throw new AppError(401, "NO_SESSION", "No refresh token");
  const token = await prisma.refreshToken.findUnique({ where: { tokenHash: sha256(raw) }, include: { user: { include: { role: true } } } });
  if (!token || token.expiresAt < new Date() || !token.user.isActive) throw new AppError(401, "SESSION_EXPIRED", "Session expired");
  if (token.revokedAt) {
    // Reuse of a rotated token = likely theft: revoke the whole family.
    await prisma.refreshToken.updateMany({ where: { familyId: token.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
    await audit(prisma, null, "auth.refresh_reuse_detected", "User", token.userId, { familyId: token.familyId });
    res.clearCookie(COOKIE, cookieOpts);
    throw new AppError(401, "TOKEN_REUSED", "Session revoked");
  }
  const { rt, body } = await issueSession(res, token.user, token.familyId, req.headers["user-agent"]);
  const rotated = await prisma.refreshToken.updateMany({ where: { id: token.id, revokedAt: null }, data: { revokedAt: new Date(), replacedBy: rt.id } });
  if (rotated.count === 0) throw new AppError(401, "TOKEN_REUSED", "Session revoked"); // lost a concurrent refresh race
  res.json({ data: body });
}));

auth.post("/logout", ah(async (req, res) => {
  requireCsrfHeader(req);
  const raw = req.cookies?.[COOKIE];
  if (raw) {
    const t = await prisma.refreshToken.findUnique({ where: { tokenHash: sha256(raw) } });
    if (t) await prisma.refreshToken.updateMany({ where: { familyId: t.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
  }
  res.clearCookie(COOKIE, cookieOpts);
  res.json({ data: { ok: true } });
}));

auth.get("/me", authenticate, ah(async (req, res) => {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id }, select: { id: true, email: true, fullName: true, role: { select: { name: true } } } });
  res.json({ data: { ...u, role: u.role.name, permissions: [...await permissionsFor(u.role.name)] } });
}));

auth.get("/sessions", authenticate, ah(async (req, res) => {
  const data = await prisma.refreshToken.findMany({ where: { userId: req.user!.id, revokedAt: null, expiresAt: { gt: new Date() } }, select: { id: true, userAgent: true, createdAt: true, expiresAt: true }, orderBy: { createdAt: "desc" } });
  res.json({ data });
}));

auth.delete("/sessions/:id", authenticate, ah(async (req, res) => {
  const r = await prisma.refreshToken.updateMany({ where: { id: req.params.id, userId: req.user!.id, revokedAt: null }, data: { revokedAt: new Date() } });
  if (!r.count) throw new AppError(404, "NOT_FOUND", "Session not found");
  res.json({ data: { revoked: true } });
}));
