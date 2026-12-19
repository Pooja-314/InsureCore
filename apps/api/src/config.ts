import "dotenv/config";
import { z } from "zod";

const Env = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  ENGINE_URL: z.string().default("http://localhost:8000"),
  ENGINE_SERVICE_TOKEN: z.string().default(""),
  JWT_ACCESS_SECRET: z.string().min(32),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().default(7),
  ACCESS_TOKEN_TTL: z.string().default("15m"),
  FIELD_ENCRYPTION_KEY: z.string().regex(/^[0-9a-f]{64}$/, "64 hex chars (32 bytes)"),
  DOWNLOAD_URL_SECRET: z.string().min(32),
  PAYMENT_WEBHOOK_SECRET: z.string().min(16),
  CORS_ORIGINS: z.string().default("http://localhost:3000"),
  STORAGE_DIR: z.string().default("./storage"),
  OUTBOX_DIR: z.string().default("./outbox"),
  PUBLIC_API_URL: z.string().default("http://localhost:4000"),
  QUEUE_INLINE: z.enum(["true", "false"]).default("false"),
  // Render free web services have an ephemeral disk: keep document bytes in Postgres there.
  STORAGE_DRIVER: z.enum(["fs", "postgres"]).default("fs"),
  // Run the BullMQ worker inside the API process (Render free tier has no background workers).
  RUN_WORKER: z.enum(["true", "false"]).default("false"),
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(1),
});

const parsed = Env.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}
export const config = parsed.data;
// Refuse to boot production with placeholder secrets copied from .env.example.
const weak = [config.JWT_ACCESS_SECRET, config.DOWNLOAD_URL_SECRET, config.PAYMENT_WEBHOOK_SECRET].some((s) => s.includes("change-me")) || /^0+$/.test(config.FIELD_ENCRYPTION_KEY) || config.FIELD_ENCRYPTION_KEY === "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
if (config.NODE_ENV === "production" && weak) {
  console.error("Refusing to start: placeholder secrets detected. Generate real ones (openssl rand -hex 32).");
  process.exit(1);
}
export const isProd = config.NODE_ENV === "production";
