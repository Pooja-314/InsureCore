import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  css: { postcss: { plugins: [] } },
  test: { environment: "jsdom", include: ["tests/unit/**/*.test.tsx"], setupFiles: ["tests/unit/setup.ts"], coverage: { provider: "v8", include: ["src/lib/**", "src/components/**"], reporter: ["text-summary", "json-summary"] } },
});
