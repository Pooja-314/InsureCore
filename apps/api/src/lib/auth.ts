import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { config } from "../config.js";
import { AppError } from "./http.js";
import { prisma, type RoleName } from "./prisma.js";

export interface AuthUser { id: string; role: RoleName; email: string }
declare module "express-serve-static-core" {
  interface Request { user?: AuthUser; id: string }
}

export const signAccess = (u: AuthUser) =>
  jwt.sign({ sub: u.id, role: u.role, email: u.email }, config.JWT_ACCESS_SECRET, { expiresIn: config.ACCESS_TOKEN_TTL as jwt.SignOptions["expiresIn"], issuer: "insurecore", audience: "insurecore-web" });

export function authenticate(req: Request, _res: Response, next: NextFunction) {
  const h = req.headers.authorization;
  if (!h?.startsWith("Bearer ")) return next(new AppError(401, "UNAUTHENTICATED", "Authentication required"));
  try {
    const p = jwt.verify(h.slice(7), config.JWT_ACCESS_SECRET, { issuer: "insurecore", audience: "insurecore-web", algorithms: ["HS256"] }) as jwt.JwtPayload;
    req.user = { id: p.sub!, role: p.role, email: p.email };
    next();
  } catch {
    next(new AppError(401, "TOKEN_INVALID", "Access token invalid or expired"));
  }
}

// Role→permission map lives in the DB (admin-configurable); cached briefly to avoid a query per request.
let cache: { at: number; map: Map<string, Set<string>> } | null = null;
export async function permissionsFor(role: RoleName): Promise<Set<string>> {
  if (!cache || Date.now() - cache.at > 30_000) {
    const roles = await prisma.role.findMany({ include: { permissions: { include: { permission: true } } } });
    cache = { at: Date.now(), map: new Map(roles.map((r) => [r.name, new Set(r.permissions.map((p) => p.permission.key))])) };
  }
  return cache.map.get(role) ?? new Set();
}
export const invalidatePermissionCache = () => { cache = null; };

export const can = (...perms: string[]) => async (req: Request, _res: Response, next: NextFunction) => {
  try {
    const have = await permissionsFor(req.user!.role);
    if (perms.every((p) => have.has(p))) return next();
    next(new AppError(403, "FORBIDDEN", "Missing permission"));
  } catch (e) { next(e); }
};

const STAFF: RoleName[] = ["UNDERWRITER", "CLAIMS_OFFICER", "FINANCE_OFFICER", "ADMIN"];
export const isStaff = (u: AuthUser) => STAFF.includes(u.role);

/** Record-level scope: policyholders see their own customer record, agents their book, staff everything. */
export function customerScope(u: AuthUser) {
  if (u.role === "POLICYHOLDER") return { userId: u.id };
  if (u.role === "AGENT") return { agentId: u.id };
  return {};
}
