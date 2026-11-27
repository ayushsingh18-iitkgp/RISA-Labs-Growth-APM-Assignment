import { defineConfig } from "vitest/config";
import path from "node:path";
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, ".") } },
  test: { environment: "node", testTimeout: 120000, hookTimeout: 120000, fileParallelism: false, include: ["tests/**/*.test.ts"] },
});
