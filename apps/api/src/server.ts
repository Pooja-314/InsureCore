import { createApp } from "./app.js";
import { config } from "./config.js";
import { runJob } from "./jobs.js";
import { logger } from "./lib/logger.js";
import { prisma } from "./lib/prisma.js";
import { closeQueue, setInlineRunner } from "./lib/queue.js";

setInlineRunner(runJob);
const stopWorker = config.RUN_WORKER === "true" ? await (await import("./worker.js")).startWorker() : null;
const server = createApp().listen(config.PORT, () => logger.info(`api listening on :${config.PORT}`));

function shutdown(signal: string) {
  logger.info({ signal }, "shutting down");
  server.close(async () => {
    await Promise.allSettled([stopWorker?.(), closeQueue()]);
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
