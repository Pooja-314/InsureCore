import { emailSandbox } from "./integrations/index.js";
import { logger } from "./lib/logger.js";
import { prisma } from "./lib/prisma.js";
import type { JobName } from "./lib/queue.js";
import { executePayout } from "./modules/finance.js";

/** Job handlers shared by the BullMQ worker and inline test mode. Every handler is idempotent. */
export async function runJob(name: JobName, payload: Record<string, string>) {
  if (name === "payout") return executePayout(payload.settlementId);
  if (name === "notify") {
    const n = await prisma.notification.findUnique({ where: { id: payload.notificationId }, include: { user: true } });
    if (!n || n.status === "SENT") return;
    await emailSandbox.send(n.user.email, n.subject, n.body);
    await prisma.notification.update({ where: { id: n.id }, data: { status: "SENT", attempts: { increment: 1 } } });
    return;
  }
  if (name === "expire-policies") {
    const r = await prisma.policy.updateMany({ where: { status: "ACTIVE", expiryDate: { lt: new Date(new Date().toISOString().slice(0, 10)) } }, data: { status: "EXPIRED" } });
    logger.info({ expired: r.count }, "policy expiry sweep");
    return r.count;
  }
}
