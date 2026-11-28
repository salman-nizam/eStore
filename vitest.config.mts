import { defineConfig } from "vitest/config";
import path from "node:path";

const TEST_URL = process.env.TEST_DATABASE_URL ?? "postgres://store:store@localhost:5432/store_test";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    include: ["src/tests/**/*.test.ts"],
    globalSetup: ["src/tests/global-setup.ts"],
    env: { DATABASE_URL: TEST_URL, NODE_ENV: "test" },
    fileParallelism: false,
    testTimeout: 20000,
  },
});
