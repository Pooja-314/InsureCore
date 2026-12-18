import type { NextFunction, Request, RequestHandler, Response } from "express";
import { ZodError, type ZodTypeAny, z } from "zod";
import { logger } from "./logger.js";

export class AppError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}
export const notFound = (what = "Resource") => new AppError(404, "NOT_FOUND", `${what} not found`);
export const forbidden = () => new AppError(403, "FORBIDDEN", "You do not have access to this resource");
export const conflict = (code: string, message: string) => new AppError(409, code, message);

export const ah = (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => fn(req, res).catch(next);

export function parse<T extends ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) throw new AppError(400, "VALIDATION_ERROR", "Invalid request", r.error.flatten());
  return r.data;
}

export const Page = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(100).optional(),
  status: z.string().regex(/^[A-Z_]+(,[A-Z_]+){0,11}$/, "status must be STATUS or STATUS_A,STATUS_B").optional(),
  sort: z.enum(["asc", "desc"]).default("desc"),
});

export async function paged<T>(page: z.infer<typeof Page>, count: Promise<number>, rows: Promise<T[]>) {
  const [total, data] = await Promise.all([count, rows]);
  return { data, meta: { page: page.page, pageSize: page.pageSize, total, totalPages: Math.ceil(total / page.pageSize) } };
}
export const skipTake = (p: z.infer<typeof Page>) => ({ skip: (p.page - 1) * p.pageSize, take: p.pageSize });

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  const requestId = req.id;
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details, requestId } });
  }
  if (err instanceof ZodError) {
    return res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid request", details: err.flatten(), requestId } });
  }
  const e = err as { code?: string; type?: string };
  if (e?.code === "P2002") return res.status(409).json({ error: { code: "CONFLICT", message: "Duplicate record", requestId } });
  if (e?.type === "entity.parse.failed") return res.status(400).json({ error: { code: "BAD_JSON", message: "Malformed JSON", requestId } });
  if (e?.code === "LIMIT_FILE_SIZE") return res.status(413).json({ error: { code: "FILE_TOO_LARGE", message: "File exceeds 5 MB", requestId } });
  logger.error({ err, requestId }, "unhandled error");
  res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Something went wrong", requestId } });
}
