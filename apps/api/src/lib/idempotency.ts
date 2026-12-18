import type { NextFunction, Request, Response } from "express";
import { sha256 } from "./crypto.js";
import { AppError } from "./http.js";
import { prisma } from "./prisma.js";

/**
 * Replays the stored response for a repeated Idempotency-Key (same user + scope).
 * Different body with the same key -> 422. Only 2xx responses are stored, so failures can be retried.
 */
export const idempotent = (scope: string, required = false) => async (req: Request, res: Response, next: NextFunction) => {
  const key = req.header("Idempotency-Key");
  if (!key) return required ? next(new AppError(400, "IDEMPOTENCY_KEY_REQUIRED", "Idempotency-Key header is required")) : next();
  if (!/^[\w-]{8,100}$/.test(key)) return next(new AppError(400, "IDEMPOTENCY_KEY_INVALID", "Idempotency-Key must be 8-100 url-safe chars"));
  const fullScope = `${scope}:${req.params.id ?? ""}`;
  const requestHash = sha256(JSON.stringify(req.body ?? {}));
  const existing = await prisma.idempotencyRecord.findUnique({ where: { scope_userId_key: { scope: fullScope, userId: req.user!.id, key } } });
  if (existing) {
    if (existing.requestHash !== requestHash) return next(new AppError(422, "IDEMPOTENCY_KEY_REUSED", "Idempotency-Key was used with a different request"));
    res.setHeader("Idempotent-Replayed", "true");
    return res.status(existing.statusCode).json(existing.responseBody);
  }
  const json = res.json.bind(res);
  res.json = (body: unknown) => {
    if (res.statusCode < 300) {
      prisma.idempotencyRecord
        .create({ data: { scope: fullScope, userId: req.user!.id, key, requestHash, statusCode: res.statusCode, responseBody: body as object } })
        .catch(() => undefined); // concurrent duplicate: the unique constraint keeps the first
    }
    return json(body);
  };
  next();
};
