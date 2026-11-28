import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3210);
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
    command: `npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: true,
    timeout: 120_000,
    // LLM_BYOK_BASE_URL points "bring your own key" at a closed local port: the tests never reach a real provider.
    env: { NEXT_DIST_DIR: ".next-e2e", LLM_PROVIDER: "mock", ENABLE_TIME_TRAVEL: "true", LLM_BYOK_BASE_URL: "http://127.0.0.1:9/v1" },
  },
});
