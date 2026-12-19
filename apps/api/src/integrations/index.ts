/**
 * External integration adapters. Every adapter here is a LOCAL SANDBOX or MOCK (no paid keys):
 *  - engine:   real HTTP call to the InsureCore FastAPI engine (internal service)
 *  - storage:  real private filesystem storage + HMAC-signed short-lived download URLs
 *  - payment:  SANDBOX provider (no money moves); deterministic outcomes, signed webhooks
 *  - email/sms: SANDBOX (written to an outbox JSONL file, nothing is delivered)
 *  - identity: MOCK verification (format checks only; not a real KYC provider)
 */
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../config.js";
import { hmac, safeEqual } from "../lib/crypto.js";
import { AppError } from "../lib/http.js";
import { logger } from "../lib/logger.js";
import { prisma } from "../lib/prisma.js";

export class RetryableError extends Error {}

/** Bounded retries with exponential backoff + jitter; only RetryableError (or network errors) are retried. */
export async function withRetry<T>(fn: () => Promise<T>, { attempts = 3, baseMs = 200, name = "op" } = {}): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      const retryable = e instanceof RetryableError || (e as Error).name === "TimeoutError" || (e as { cause?: { code?: string } }).cause?.code === "ECONNREFUSED";
      logger.warn({ name, attempt: i + 1, err: (e as Error).message, retryable }, "integration attempt failed");
      if (!retryable || i === attempts - 1) break;
      await new Promise((r) => setTimeout(r, baseMs * 2 ** i + Math.random() * baseMs));
    }
  }
  throw last;
}

// ---------- Engine (FastAPI) ----------
export async function engineCall<T>(pathname: string, body?: object): Promise<T> {
  return withRetry(async () => {
    const res = await fetch(`${config.ENGINE_URL}${pathname}`, {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json", "x-service-token": config.ENGINE_SERVICE_TOKEN },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(5000),
    });
    const json = await res.json().catch(() => ({}));
    if (res.status >= 500) throw new RetryableError(`engine ${res.status}`);
    if (!res.ok) throw new AppError(422, "ENGINE_REJECTED", json?.error?.message ?? json?.detail?.[0]?.msg ?? "Calculation rejected", json);
    return json as T;
  }, { name: `engine${pathname}` }).catch((e) => {
    if (e instanceof AppError) throw e;
    throw new AppError(503, "ENGINE_UNAVAILABLE", "Calculation service unavailable, please retry");
  });
}

// ---------- Private object storage ----------
const pg = () => config.STORAGE_DRIVER === "postgres";
export const storage = {
  async put(key: string, data: Buffer) {
    if (pg()) {
      const bytes = new Uint8Array(data); // copy into a plain ArrayBuffer for Prisma Bytes
      return void (await prisma.storedObject.upsert({ where: { key }, update: { data: bytes }, create: { key, data: bytes } }));
    }
    const p = path.join(config.STORAGE_DIR, key);
    await fs.mkdir(path.dirname(p), { recursive: true });
    await fs.writeFile(p, data, { mode: 0o600 });
  },
  async get(key: string): Promise<Buffer> {
    if (!pg()) return fs.readFile(path.join(config.STORAGE_DIR, key));
    const o = await prisma.storedObject.findUnique({ where: { key } });
    if (!o) throw new Error(`object ${key} missing`);
    return Buffer.from(o.data);
  },
  async remove(key: string) {
    if (pg()) return void (await prisma.storedObject.deleteMany({ where: { key } }));
    await fs.rm(path.join(config.STORAGE_DIR, key), { force: true });
  },
  signUrl(docId: string, ttlSec = 300) {
    const exp = Math.floor(Date.now() / 1000) + ttlSec;
    return `/api/v1/documents/download/${docId}?exp=${exp}&sig=${hmac(config.DOWNLOAD_URL_SECRET, `${docId}.${exp}`)}`;
  },
  verifyUrl(docId: string, exp: string, sig: string) {
    if (!/^\d+$/.test(exp) || Number(exp) < Date.now() / 1000) return false;
    return safeEqual(hmac(config.DOWNLOAD_URL_SECRET, `${docId}.${exp}`), sig);
  },
};

/** Detect real file type from magic bytes; the client-declared MIME is never trusted alone. */
export function sniffMime(buf: Buffer): string | null {
  if (buf.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (buf[0] === 0x89 && buf.subarray(1, 4).toString("latin1") === "PNG") return "image/png";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  return null;
}

// ---------- Payment SANDBOX ----------
export interface PayoutResult { status: "succeeded" | "declined"; providerRef: string }
const sandboxLedger = new Map<string, PayoutResult>(); // provider-side idempotency
const transientSeen = new Map<string, number>();

export const paymentSandbox = {
  name: "sandbox-pay",
  /** Deterministic test outcomes by amount cents: .13 = declined, .99 = transient failure on first 2 attempts. */
  async createPayout(idempotencyKey: string, amount: string): Promise<PayoutResult> {
    const prior = sandboxLedger.get(idempotencyKey);
    if (prior) return prior;
    const cents = amount.split(".")[1] ?? "00";
    if (cents === "99") {
      const n = (transientSeen.get(idempotencyKey) ?? 0) + 1;
      transientSeen.set(idempotencyKey, n);
      if (n <= 2) throw new RetryableError("sandbox: gateway timeout");
    }
    const result: PayoutResult = { status: cents === "13" ? "declined" : "succeeded", providerRef: `sbx_${crypto.randomUUID()}` };
    sandboxLedger.set(idempotencyKey, result);
    return result;
  },
  /** Stripe-style signature header: t=<unix>,v1=<hmac(t.body)> */
  sign(body: string, t = Math.floor(Date.now() / 1000)) {
    return `t=${t},v1=${hmac(config.PAYMENT_WEBHOOK_SECRET, `${t}.${body}`)}`;
  },
  verify(body: string, header: string | undefined, toleranceSec = 300) {
    const parts = Object.fromEntries((header ?? "").split(",").map((kv) => kv.split("=") as [string, string]));
    if (!parts.t || !parts.v1 || Math.abs(Date.now() / 1000 - Number(parts.t)) > toleranceSec) return false;
    return safeEqual(hmac(config.PAYMENT_WEBHOOK_SECRET, `${parts.t}.${body}`), parts.v1);
  },
};

// ---------- Email / SMS SANDBOX ----------
async function outbox(channel: "email" | "sms", to: string, subject: string, body: string) {
  await fs.mkdir(config.OUTBOX_DIR, { recursive: true });
  await fs.appendFile(path.join(config.OUTBOX_DIR, `${channel}.jsonl`), JSON.stringify({ at: new Date().toISOString(), to, subject, body, sandbox: true }) + "\n");
}
export const emailSandbox = { send: (to: string, subject: string, body: string) => outbox("email", to, subject, body) };
export const smsSandbox = { send: (to: string, body: string) => outbox("sms", to, "", body) };

// ---------- Identity verification MOCK ----------
export const identityMock = {
  /** MOCK: accepts a PDF/PNG/JPEG of 1KB-5MB. No document authenticity is checked. */
  verify(mime: string, size: number): "MOCK_VERIFIED" | "MOCK_REJECTED" {
    return ["application/pdf", "image/png", "image/jpeg"].includes(mime) && size >= 1024 ? "MOCK_VERIFIED" : "MOCK_REJECTED";
  },
};
