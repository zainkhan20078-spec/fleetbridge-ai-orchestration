import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    // A developer's real credentials must never turn a test run into live API calls.
    env: {
      ANTHROPIC_API_KEY: "",
      GOOGLE_SERVICE_ACCOUNT_EMAIL: "",
      GOOGLE_PRIVATE_KEY: "",
      SLACK_WEBHOOK_URL: "",
      SLACK_AR_WEBHOOK_URL: "",
      SLACK_DISPATCH_WEBHOOK_URL: "",
      LIMO_ANYWHERE_WEBHOOK_SECRET: "",
    },
    // PGlite starts a WebAssembly Postgres and applies migrations once per file.
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
});
