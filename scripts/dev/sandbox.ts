/**
 * `npm run sandbox`: the whole app against pretend Claude, Google and Slack
 * accounts with throwaway keys made at start. The app believes it is live.
 * Its hostnames are redirected, and every other outside host refused, by a
 * preload in the child processes; .env files are hidden from them.
 */
import { execFile, spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Fault } from "../../tests/helpers/standins/anthropic/faults";
import { startAnthropicStandin } from "../../tests/helpers/standins/anthropic/server";
import { type GoogleFault, startGoogleStandin } from "../../tests/helpers/standins/google";
import { type SlackFault, startSlackStandin } from "../../tests/helpers/standins/slack";
import { startDemoDatabase } from "./demo-db";
import { renderMailLink, renderPage } from "./sandbox-page";

const GOOGLE_FAULTS = ["wrong_key", "delegation", "api_disabled", "not_shared", "missing_tab", "rate_limited", "down", "slow"] as const;
const SLACK_FAULTS = ["revoked", "archived", "rate_limited", "down", "slow"] as const;
const CLAUDE_FAULTS = [
  "auth", "model", "rate_limit", "spend_cap", "overloaded", "server_error", "timeout", "drop", "refusal", "max_tokens", "invalid_json",
] as const;
/** A fault stays on until it is switched off. */
const UNTIL_SWITCHED_OFF = 10_000;

/** The header row the owner types when making the sheet; see AUDIT_SHEET_COLUMNS in src/lib/audit/sheet.ts. */
const SHEET_HEADER = [
  "audit_date", "window_start", "window_end", "total_trips", "revenue_estimate", "inquiries", "drafts_created",
  "tone_score", "tone_grade", "response_grade", "avg_response_seconds", "anomalies_critical", "anomalies_elevated",
  "anomalies_watch", "overall_score", "executive_summary", "recommendations", "automation_mode", "run_id",
];

/** The developer's own settings, which must not reach the sandbox. */
const APP_VARIABLES =
  /^(ANTHROPIC|CLAUDE_(?!CODE)|GOOGLE|GMAIL|SLACK|LIMO|DATABASE|CONSOLE|SESSION|CRON|DEMO|SEED|PUBLIC_APP|NEXT_PUBLIC|DISPATCH|PAYMENT|AR_|AUDIT|OPERATIONS|RESERVATIONS)|^(HTTPS?|ALL)_PROXY$|^NODE_OPTIONS$/i;

const root = path.resolve(__dirname, "../..");
const redirect = pathToFileURL(path.join(root, "tests/helpers/standins/redirect.mjs")).href;
const secret = () => randomBytes(18).toString("base64url");

const readForm = (request: IncomingMessage): Promise<URLSearchParams> =>
  new Promise((resolve, reject) => {
    let raw = "";
    request.on("data", (chunk: Buffer) => {
      raw += chunk;
      if (raw.length > 10_000) reject(new Error("too large"));
    });
    request.on("end", () => resolve(new URLSearchParams(raw)));
  });

async function main(): Promise<void> {
  const appPort = Number(process.env.PORT) || 3000;
  const pagePort = Number(process.env.SANDBOX_PORT) || 4010;
  const appUrl = `http://127.0.0.1:${appPort}`;

  const google = await startGoogleStandin({ header: SHEET_HEADER });
  const slack = await startSlackStandin();
  const claude = await startAnthropicStandin({ apiKey: `sk-ant-sandbox-${secret()}` });
  const database = await startDemoDatabase(process.env.DEMO_DATA_DIR || undefined);
  const password = secret();
  const webhookSecret = secret();
  const cronSecret = secret();

  const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !APP_VARIABLES.test(name)));
  const env = {
    ...inherited,
    ...google.env,
    ...slack.env,
    ...claude.env,
    DATABASE_URL: database.url,
    DATABASE_POOL_MAX: "1",
    CONSOLE_PASSWORD: password,
    SESSION_SECRET: secret(),
    CRON_SECRET: cronSecret,
    LIMO_ANYWHERE_WEBHOOK_SECRET: webhookSecret,
    PUBLIC_APP_URL: appUrl,
    SEED_DEMO_DATA: "true",
    PORT: String(appPort),
    NODE_ENV: "development" as const,
    NEXT_TELEMETRY_DISABLED: "1",
    STANDIN_ROUTES: JSON.stringify({ ...google.routes, ...slack.routes, "api.anthropic.com": claude.url }),
    NODE_OPTIONS: `--import=${redirect}`,
  };

  const claudeActive = new Set<string>();
  let lastCheck: string | null = null;

  const setFault = (service: string, kind: string, on: boolean): boolean => {
    const switchOne = <K extends string>(standin: { fault: (k: K, t: number) => void }, kinds: readonly K[]) => {
      if (!(kinds as readonly string[]).includes(kind)) return false;
      standin.fault(kind as K, on ? UNTIL_SWITCHED_OFF : 0);
      return true;
    };
    if (service === "google") return switchOne<GoogleFault>(google, GOOGLE_FAULTS);
    if (service === "slack") return switchOne<SlackFault>(slack, SLACK_FAULTS);
    if (service !== "claude" || !(CLAUDE_FAULTS as readonly string[]).includes(kind)) return false;
    // Claude's faults are a queue, so it is rebuilt from the ones still on.
    if (on) claudeActive.add(kind);
    else claudeActive.delete(kind);
    claude.clearFaults();
    for (const active of claudeActive) claude.fault(active as Fault, UNTIL_SWITCHED_OFF);
    return true;
  };

  const clearFaults = () => {
    google.clearFaults();
    slack.clearFaults();
    claudeActive.clear();
    claude.clearFaults();
  };

  const view = () => ({
    appUrl,
    mailbox: google.user,
    drafts: google.state.drafts,
    sheet: { tab: google.state.tabs[0], header: google.state.header, rows: google.state.rows },
    slack: slack.state.messages,
    claude: claude.log,
    faults: {
      google: { kinds: GOOGLE_FAULTS, active: google.activeFaults() as string[] },
      slack: { kinds: SLACK_FAULTS, active: slack.activeFaults() as string[] },
      claude: { kinds: CLAUDE_FAULTS, active: [...claudeActive] },
    },
    check: lastCheck,
  });

  const runCheck = (send: boolean): Promise<string> =>
    new Promise((resolve) => {
      execFile(
        process.execPath,
        ["--import", "tsx", "scripts/ops/check-connections.ts", ...(send ? ["--send"] : [])],
        { cwd: root, env, timeout: 180_000 },
        (error, stdout, stderr) => resolve(`${stdout}${stderr}Exit code: ${error ? (error.code ?? 1) : 0}`),
      );
    });

  const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const host = request.headers.host ?? "";
    const own = [`127.0.0.1:${pagePort}`, `localhost:${pagePort}`];
    const origin = request.headers.origin;
    // Another web page must not be able to reach this one.
    if (!own.includes(host) || (origin && !own.some((name) => origin === `http://${name}`))) {
      response.writeHead(403).end();
      return;
    }
    const url = new URL(request.url!, `http://${host}`);
    const html = (body: string) => {
      response.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'",
        "referrer-policy": "no-referrer",
      });
      response.end(body);
    };
    const back = () => response.writeHead(303, { location: "/" }).end();

    if (request.method === "GET" && url.pathname === "/") return html(renderPage(view()));
    if (request.method === "GET" && url.pathname === "/mail") {
      return html(renderMailLink(url.searchParams.get("link") ?? "", google.user, google.state.drafts));
    }
    if (request.method === "GET" && url.pathname === "/state") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(view()));
      return;
    }
    if (request.method === "POST" && url.pathname === "/faults") {
      const form = await readForm(request);
      if (form.get("clear")) clearFaults();
      else if (!setFault(form.get("service") ?? "", form.get("kind") ?? "", form.get("on") !== "0")) {
        response.writeHead(400).end("Unknown service or fault.");
        return;
      }
      back();
      return;
    }
    if (request.method === "POST" && url.pathname === "/check") {
      lastCheck = await runCheck((await readForm(request)).get("send") === "1");
      back();
      return;
    }
    response.writeHead(404).end();
  };

  const page = createServer((request, response) => {
    handle(request, response).catch(() => response.writeHead(500).end());
  });
  await new Promise<void>((resolve, reject) => {
    page.once("error", reject);
    page.listen(pagePort, "127.0.0.1", resolve);
  });

  console.log(`
Sandbox: pretend accounts with throwaway keys. Nothing here is real and nothing leaves this computer.
  App:              ${appUrl}
  What arrived:     http://127.0.0.1:${pagePort}
  Console password: ${password}
  Webhook secret:   ${webhookSecret}
  Cron secret:      ${cronSecret}
`);

  const next = spawn(
    process.execPath,
    [require.resolve("next/dist/bin/next"), "dev", "-H", "127.0.0.1", ...process.argv.slice(2)],
    { cwd: root, env, stdio: "inherit" },
  );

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
    await Promise.all([google.stop(), slack.stop(), claude.stop(), database.stop()]);
    page.close();
    process.exit(code ?? 0);
  });
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
