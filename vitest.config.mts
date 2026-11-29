import { defineConfig } from "vitest/config";
import path from "node:path";

const TEST_URL = "postgresql://postgres:postgres@localhost:5433/qprep_test";

export default defineConfig({
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
    testTimeout: 20_000,
    hookTimeout: 60_000,
    globalSetup: ["tests/setup/vitest-global.ts"],
    // Tests use their own database (created fresh each run), never your development data.
    env: { DATABASE_URL: TEST_URL, DIRECT_URL: TEST_URL, LLM_PROVIDER: "mock" },
    fileParallelism: false,
  },
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
});
