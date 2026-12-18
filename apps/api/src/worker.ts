import { Queue, Worker } from "bullmq";
import { runJob } from "./jobs.js";
import { logger } from "./lib/logger.js";
import { prisma } from "./lib/prisma.js";
import { connection, type JobName } from "./lib/queue.js";

const keyOf = (jobId?: string) => (jobId ?? "").replace(/_/g, ":");

const worker = new Worker("insurecore", async (job) => {
  await prisma.jobRecord.updateMany({ where: { jobKey: keyOf(job.id) }, data: { status: "RUNNING", attempts: { increment: 1 } } });
  const result = await runJob(job.name as JobName, job.data);
  await prisma.jobRecord.updateMany({ where: { jobKey: keyOf(job.id) }, data: { status: "COMPLETED", lastError: null } });
  return result;
}, { connection: connection(), concurrency: 5 });

worker.on("failed", async (job, err) => {
  logger.error({ job: job?.id, err: err.message }, "job failed");
  const final = job && job.attemptsMade >= (job.opts.attempts ?? 1);
  await prisma.jobRecord.updateMany({ where: { jobKey: keyOf(job?.id) }, data: { status: final ? "FAILED" : "QUEUED", lastError: err.message.slice(0, 500) } });
});

// Daily policy-expiry sweep (repeatable job; BullMQ dedupes by scheduler id).
await new Queue("insurecore", { connection: connection() }).upsertJobScheduler("expire-policies", { pattern: "15 0 * * *" }, { name: "expire-policies", data: {} });
logger.info("worker started");

async function shutdown() {
  await worker.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
