import { defineConfig, devices } from "@playwright/test";

// E2E smoke config. Runs against a LOCAL build only (never prod):
//   npm run build && npm run start   (in another terminal)
//   npx playwright test e2e/toolchain-smoke.spec.ts
// Set PLAYWRIGHT_BASE_URL to override. The pre-existing
// e2e/smoke-critical-journeys.spec.ts is included by testDir.
const baseURL = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000";

export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  fullyParallel: false,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
