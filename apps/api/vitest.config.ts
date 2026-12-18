import { defineConfig } from "vitest/config";

const env = {
  NODE_ENV: "test",
  DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgresql://insurecore:insurecore@localhost:5432/insurecore_test",
  ENGINE_URL: process.env.ENGINE_URL ?? "http://localhost:8000",
  ENGINE_SERVICE_TOKEN: process.env.ENGINE_SERVICE_TOKEN ?? "dev-engine-token",
  JWT_ACCESS_SECRET: "test-access-secret-0123456789abcdef0123456789",
  FIELD_ENCRYPTION_KEY: "ffeeddccbbaa99887766554433221100ffeeddccbbaa99887766554433221100",
  DOWNLOAD_URL_SECRET: "test-download-secret-0123456789abcdef01234",
  PAYMENT_WEBHOOK_SECRET: "test-webhook-secret-0123",
  STORAGE_DIR: "./.test-storage",
  OUTBOX_DIR: "./.test-outbox",
  PUBLIC_API_URL: "http://127.0.0.1:9",
  QUEUE_INLINE: "true",
};
Object.assign(process.env, env);

export default defineConfig({
  test: {
    env,
    globalSetup: ["tests/global-setup.ts"],
    setupFiles: ["tests/setup.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
    coverage: { provider: "v8", include: ["src/**"], exclude: ["src/generated/**", "src/server.ts", "src/worker.ts"], reporter: ["text-summary", "json-summary", "lcov"] },
  },
});
