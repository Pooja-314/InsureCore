import crypto from "node:crypto";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { Redis } from "ioredis";
import { config } from "./config.js";
import { authenticate } from "./lib/auth.js";
import { AppError, errorHandler } from "./lib/http.js";
import { logger } from "./lib/logger.js";
import { prisma } from "./lib/prisma.js";
import { admin } from "./modules/admin.js";
import { auth } from "./modules/auth.js";
import { claims } from "./modules/claims.js";
import { documentDownload, documents } from "./modules/documents.js";
import { finance, webhooks } from "./modules/finance.js";
import { insurance } from "./modules/insurance.js";
import { misc } from "./modules/misc.js";

export function createApp() {
  const app = express();
  app.set("trust proxy", config.TRUST_PROXY); // hops of trusted proxies in front of the API
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    const incoming = req.header("x-request-id");
    req.id = incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
    res.setHeader("x-request-id", req.id);
    next();
  });
  app.use(pinoHttp({ logger, genReqId: (req) => (req as express.Request).id, autoLogging: { ignore: (req) => req.url === "/health" } }));
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } } }));
  app.use(cors({ origin: config.CORS_ORIGINS.split(","), credentials: true, allowedHeaders: ["authorization", "content-type", "idempotency-key", "x-requested-with", "x-request-id"] }));
  app.use(cookieParser());

  app.get("/health", (_req, res) => res.json({ status: "ok", service: "api" }));
  app.get("/ready", async (_req, res) => {
    const checks: Record<string, boolean> = {};
    checks.database = await prisma.$queryRaw`SELECT 1`.then(() => true, () => false);
    const r = new Redis(config.REDIS_URL, { lazyConnect: true, connectTimeout: 1000, maxRetriesPerRequest: 0 });
    checks.redis = await r.connect().then(() => r.ping()).then(() => true, () => false).finally(() => r.disconnect());
    checks.engine = await fetch(`${config.ENGINE_URL}/health`, { signal: AbortSignal.timeout(1500) }).then((x) => x.ok, () => false);
    const ok = checks.database && checks.redis;
    res.status(ok ? 200 : 503).json({ status: ok ? "ready" : "not_ready", checks });
  });

  app.use("/api/v1/webhooks", webhooks); // before json parser: needs raw body
  app.use(express.json({ limit: "200kb" }));
  app.use("/api/v1", rateLimit({ windowMs: 60_000, limit: config.NODE_ENV === "test" ? 10_000 : 300, standardHeaders: true, legacyHeaders: false,
    message: { error: { code: "RATE_LIMITED", message: "Too many requests" } } }));
  app.use("/api/v1/auth", auth);
  app.use("/api/v1", documentDownload); // self-authenticates via short-lived HMAC signature
  app.use("/api/v1", authenticate, insurance, claims, documents, finance, misc);
  app.use("/api/v1/admin", authenticate, admin);
  app.use((_req, _res, next) => next(new AppError(404, "ROUTE_NOT_FOUND", "Route not found")));
  app.use(errorHandler);
  return app;
}
