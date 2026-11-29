import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3210);
// Browser tests use their own database in the local Postgres (emptied before the server starts), never your data.
const E2E_DB = "postgresql://postgres:postgres@localhost:5433/qprep_e2e";
process.env.DATABASE_URL = E2E_DB; // for the test's own database checks
process.env.DIRECT_URL = E2E_DB;
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 900_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    { name: "mobile", use: { ...devices["Pixel 7"] } },
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } } },
  ],
  webServer: {
    command: `npx tsx scripts/e2e-db.ts && npx tsx scripts/dev.ts -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: true,
    timeout: 120_000,
    // LLM_BYOK_BASE_URL points "bring your own key" at a closed local port: the tests never reach a real provider.
    env: { DATABASE_URL: E2E_DB, DIRECT_URL: E2E_DB, NEXT_DIST_DIR: ".next-e2e", LLM_PROVIDER: "mock", ENABLE_TIME_TRAVEL: "true", LLM_BYOK_BASE_URL: "http://127.0.0.1:9/v1" },
  },
});
