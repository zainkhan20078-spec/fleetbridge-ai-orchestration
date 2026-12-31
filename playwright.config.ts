import { defineConfig, devices } from "@playwright/test";
import { BASE_URL, CONSOLE_PASSWORD, DATABASE_PORT, SESSION_FILE } from "./tests/e2e/env";

export default defineConfig({
  testDir: "tests/e2e",
  // The demo database is one PGlite session, so tests take turns.
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  // Routes compile on first visit in next dev.
  timeout: 90_000,
  expect: { timeout: 20_000 },
  use: { baseURL: BASE_URL, trace: "retain-on-failure" },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    {
      name: "desktop",
      dependencies: ["setup"],
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, storageState: SESSION_FILE },
    },
    {
      name: "mobile",
      dependencies: ["setup"],
      use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 }, storageState: SESSION_FILE },
    },
  ],
  webServer: {
    command: "npm run demo",
    url: `${BASE_URL}/api/health`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: { PORT: new URL(BASE_URL).port, CONSOLE_PASSWORD, DEMO_DB_PORT: String(DATABASE_PORT) },
  },
});
