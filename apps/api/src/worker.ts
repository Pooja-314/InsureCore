import { Queue, Worker } from "bullmq";
import { pathToFileURL } from "node:url";
import { runJob } from "./jobs.js";
import { logger } from "./lib/logger.js";
import { prisma } from "./lib/prisma.js";
import { connection, dispatch, type JobName } from "./lib/queue.js";

const keyOf = (jobId?: string) => (jobId ?? "").replace(/_/g, ":");

/**
 * Re-dispatch jobs Redis may have lost (restart of a non-persistent Key Value, or the process
 * spun down mid-job). Handlers are idempotent and jobIds dedupe, so re-dispatching a live job is a no-op.
 */
export async function reconcileJobs(staleMs = 120_000) {
  const stale = await prisma.jobRecord.findMany({ where: { status: { in: ["QUEUED", "RUNNING"] }, updatedAt: { lt: new Date(Date.now() - staleMs) } }, take: 100 });
  for (const j of stale) {
    await prisma.jobRecord.update({ where: { id: j.id }, data: { status: "QUEUED" } }); // bumps updatedAt
    await dispatch(j.queue as JobName, j.jobKey, j.payload as Record<string, string>);
  }
  return stale.length;
}

export async function startWorker() {
  const worker = new Worker("insurecore", async (job) => {
    await prisma.jobRecord.updateMany({ where: { jobKey: keyOf(job.id) }, data: { status: "RUNNING", attempts: { increment: 1 } } });
    const result = await runJob(job.name as JobName, job.data);
    await prisma.jobRecord.updateMany({ where: { jobKey: keyOf(job.id) }, data: { status: "COMPLETED", lastError: null } });
    return result;
  }, { connection: connection(), concurrency: 2 });
  worker.on("error", (err) => logger.warn({ err: err.message }, "worker redis error (auto-reconnecting)"));
  worker.on("failed", async (job, err) => {
    logger.error({ job: job?.id, err: err.message }, "job failed");
    const final = job && job.attemptsMade >= (job.opts.attempts ?? 1);
    await prisma.jobRecord.updateMany({ where: { jobKey: keyOf(job?.id) }, data: { status: final ? "FAILED" : "QUEUED", lastError: err.message.slice(0, 500) } });
  });
  const scheduler = new Queue("insurecore", { connection: connection() });
  scheduler.on("error", () => undefined);
  const tick = async () => {
    try {
      // Re-asserted every tick: a wiped Redis loses the repeatable scheduler too.
      await scheduler.upsertJobScheduler("expire-policies", { pattern: "15 0 * * *" }, { name: "expire-policies", data: {} });
      const n = await reconcileJobs();
      if (n) logger.info({ requeued: n }, "reconciled lost jobs");
    } catch (e) { logger.warn({ err: (e as Error).message }, "reconcile skipped (redis unavailable)"); }
  };
  void tick();
  const timer = setInterval(tick, 60_000);
  logger.info("worker started");
  return async () => { clearInterval(timer); await worker.close(); await scheduler.close(); };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const stop = await startWorker();
  const shutdown = async () => { await stop(); await prisma.$disconnect(); process.exit(0); };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
