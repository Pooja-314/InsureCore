import { Queue } from "bullmq";
import { config } from "../config.js";
import { prisma } from "./prisma.js";

export type JobName = "payout" | "notify" | "expire-policies";
let queue: Queue | null = null;
export const connection = () => {
  const u = new URL(config.REDIS_URL);
  return { host: u.hostname, port: Number(u.port || 6379), password: u.password || undefined, maxRetriesPerRequest: null };
};
const getQueue = () => (queue ??= new Queue("insurecore", { connection: connection() }));

// Set by the worker module so QUEUE_INLINE (tests) can run handlers synchronously without Redis.
let inlineRunner: ((name: JobName, payload: Record<string, string>) => Promise<unknown>) | null = null;
export const setInlineRunner = (fn: typeof inlineRunner) => { inlineRunner = fn; };

/**
 * Enqueue with a deterministic jobKey: BullMQ jobId + JobRecord.jobKey are unique,
 * so re-enqueueing the same logical job is a no-op (retry-safe).
 */
export async function enqueue(name: JobName, jobKey: string, payload: Record<string, string>) {
  const rec = await prisma.jobRecord.upsert({ where: { jobKey }, update: {}, create: { queue: name, jobKey, payload } });
  if (config.QUEUE_INLINE === "true" && inlineRunner) {
    await inlineRunner(name, payload);
    return rec;
  }
  await getQueue().add(name, payload, { jobId: jobKey.replace(/:/g, "_"), attempts: 5, backoff: { type: "exponential", delay: 1000 }, removeOnComplete: 1000, removeOnFail: false });
  return rec;
}
export const closeQueue = () => queue?.close();
