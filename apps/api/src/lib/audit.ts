import type { Request } from "express";
import { prisma, type Tx } from "./prisma.js";

/** Append an immutable audit event. Pass the transaction so the audit row commits or rolls back with the change. */
export function audit(db: Tx | typeof prisma, req: Request | null, action: string, entity: string, entityId: string, data?: object) {
  return db.auditLog.create({
    data: {
      action, entity, entityId, data: data ?? undefined,
      actorId: req?.user?.id ?? null, actorRole: req?.user?.role ?? null,
      requestId: req?.id ?? null, ip: req?.ip ?? null,
    },
  });
}
