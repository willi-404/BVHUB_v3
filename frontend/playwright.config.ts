import { defineConfig, devices } from "@playwright/test"
import { e2ePocketBaseUrl } from "./e2e/test-endpoints"

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  // The real PocketBase suites share E2E_POCKETBASE_URL and must not own it concurrently.
  workers: 1,
  retries: 1,
  reporter: [["html", { outputFolder: "playwright-report", open: "never" }]],
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:18443",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: "corepack pnpm dev --host 127.0.0.1 --port 18443",
        env: { ...process.env, VITE_POCKETBASE_URL: e2ePocketBaseUrl },
        url: "http://127.0.0.1:18443",
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
})
