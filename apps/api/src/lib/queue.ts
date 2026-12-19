import { Queue } from "bullmq";
import { config } from "../config.js";
import { logger } from "./logger.js";
import { prisma } from "./prisma.js";

export type JobName = "payout" | "notify" | "expire-policies";
let queue: Queue | null = null;
export const connection = () => {
  const u = new URL(config.REDIS_URL);
  return { host: u.hostname, port: Number(u.port || 6379), username: u.username || undefined, password: u.password || undefined,
    tls: u.protocol === "rediss:" ? {} : undefined, maxRetriesPerRequest: null };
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
  await dispatch(name, jobKey, payload);
  return rec;
}

/**
 * Push to Redis. Postgres JobRecord is the source of truth: if Redis is down or was wiped
 * (Render Key Value free is non-persistent), the record stays QUEUED and the reconciler re-dispatches it.
 */
export async function dispatch(name: JobName, jobKey: string, payload: Record<string, string>) {
  if (config.QUEUE_INLINE === "true" && inlineRunner) return void (await inlineRunner(name, payload));
  const add = getQueue().add(name, payload, { jobId: jobKey.replace(/:/g, "_"), attempts: 5, backoff: { type: "exponential", delay: 1000 }, removeOnComplete: 1000, removeOnFail: false });
  add.catch(() => undefined); // a late result after the timeout is harmless: jobId dedupes
  try {
    await Promise.race([add, new Promise((_, rej) => setTimeout(() => rej(new Error("redis enqueue timeout")), 3000))]);
  } catch (e) {
    logger.warn({ jobKey, err: (e as Error).message }, "enqueue deferred to reconciler");
  }
}
export const closeQueue = () => queue?.close();
