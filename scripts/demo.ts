/**
 * `npm run demo`: the app on an in-process Postgres, with no credentials.
 * Data is in memory unless DEMO_DATA_DIR is set. Extra arguments go to `next dev`.
 */
import { spawn, spawnSync } from "node:child_process";
import { startDemoDatabase } from "./demo-db";

// Set to "" rather than deleted: Next fills only undefined variables from .env
// files, so this is what stops a developer's real credentials being loaded.
const BLANKED = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "GOOGLE_SERVICE_ACCOUNT_EMAIL",
  "GOOGLE_PRIVATE_KEY",
  "GOOGLE_IMPERSONATED_USER",
  "GOOGLE_SHEET_ID",
  "SLACK_WEBHOOK_URL",
  "SLACK_AR_WEBHOOK_URL",
  "SLACK_DISPATCH_WEBHOOK_URL",
  "LIMO_ANYWHERE_WEBHOOK_SECRET",
  "CRON_SECRET",
];

async function main(): Promise<void> {
  // A fixed database port lets the browser tests store a run; otherwise any free one.
  const database = await startDemoDatabase(process.env.DEMO_DATA_DIR || undefined, Number(process.env.DEMO_DB_PORT) || 0);
  const port = process.env.PORT || "3000";

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...Object.fromEntries(BLANKED.map((key) => [key, ""])),
    // Taken from the shell only, so a login can be tried without .env affecting the demo.
    CONSOLE_PASSWORD: process.env.CONSOLE_PASSWORD ?? "",
    SESSION_SECRET: process.env.SESSION_SECRET ?? "",
    DATABASE_URL: database.url,
    DATABASE_POOL_MAX: "1",
    DEMO_MODE: "true",
    SEED_DEMO_DATA: process.env.SEED_DEMO_DATA ?? "true",
    PUBLIC_APP_URL: `http://localhost:${port}`,
    PORT: port,
    NODE_ENV: "development",
  };

  const next = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "dev", ...process.argv.slice(2)], {
    env,
    stdio: "inherit",
  });

  const stopTree = () => {
    // On Windows, killing only the CLI would leave its server process running.
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(next.pid), "/T", "/F"]);
    else next.kill("SIGKILL");
  };
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(signal, () => {
      // Windows delivers Ctrl+C to the child itself; kill() there is not graceful.
      if (process.platform !== "win32") next.kill(signal);
      setTimeout(stopTree, 5000).unref();
    });
  }

  next.on("exit", async (code) => {
    await database.stop();
    process.exit(code ?? 0);
  });
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
