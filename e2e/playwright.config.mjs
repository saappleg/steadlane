import { defineConfig, devices } from "@playwright/test";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.E2E_PORT || 4173);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const OUTPUT_DIR = fileURLToPath(new URL("./test-results", import.meta.url));
const REPORT_DIR = fileURLToPath(new URL("./playwright-report", import.meta.url));

export default defineConfig({
  testDir: ".",
  testMatch: "**/*.spec.mjs",
  outputDir: OUTPUT_DIR,
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never", outputFolder: REPORT_DIR }]] : "list",
  use: {
    baseURL: BASE_URL,
    serviceWorkers: "block",
    trace: "retain-on-failure",
    acceptDownloads: true,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "node e2e/mock-server.mjs",
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    url: `${BASE_URL}/api/config`,
    reuseExistingServer: !process.env.CI,
    timeout: 15_000,
    env: { E2E_PORT: String(PORT) },
  },
});
