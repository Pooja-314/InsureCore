import { describe, expect, it } from "vitest";
import { config } from "../src/config.js";
import { storage } from "../src/integrations/index.js";
import { reconcileJobs } from "../src/worker.js";
import { U, prisma } from "./helpers.js";

describe("Render free-tier resilience", () => {
  it("reconciler re-dispatches jobs lost from a wiped Redis (idempotent handlers)", async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { email: U.asha } });
    const n = await prisma.notification.create({ data: { userId: user.id, channel: "email", subject: "lost job", body: "redis restarted", status: "QUEUED" } });
    const old = new Date(Date.now() - 10 * 60_000);
    await prisma.jobRecord.create({ data: { queue: "notify", jobKey: `notify:${n.id}`, payload: { notificationId: n.id }, status: "RUNNING", createdAt: old, updatedAt: old } });
    expect(await reconcileJobs()).toBeGreaterThanOrEqual(1);
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: n.id } })).status).toBe("SENT");
    expect(await reconcileJobs()).toBe(0); // freshly re-dispatched records are not stale
  });

  it("postgres storage driver round-trips bytes and deletes", async () => {
    const prev = config.STORAGE_DRIVER;
    config.STORAGE_DRIVER = "postgres";
    try {
      const buf = Buffer.from([0x25, 0x50, 0x44, 0x46, 0, 255, 7]);
      await storage.put("t/obj.pdf", buf);
      expect(Buffer.compare(await storage.get("t/obj.pdf"), buf)).toBe(0);
      await storage.remove("t/obj.pdf");
      await expect(storage.get("t/obj.pdf")).rejects.toThrow(/missing/);
    } finally { config.STORAGE_DRIVER = prev; }
  });
});
