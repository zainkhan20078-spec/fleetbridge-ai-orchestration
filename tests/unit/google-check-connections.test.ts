/** `npm run check:connections` run as the owner runs it, against the stand-ins. */
import { execFile } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startDemoDatabase } from "../../scripts/demo-db";
import { startAnthropicStandin } from "../helpers/standins/anthropic";
import { startGoogleStandin } from "../helpers/standins/google";
import { startSlackStandin } from "../helpers/standins/slack";

const redirect = pathToFileURL(path.resolve("tests/helpers/standins/redirect.mjs")).href;

let google: Awaited<ReturnType<typeof startGoogleStandin>>;
let slack: Awaited<ReturnType<typeof startSlackStandin>>;
let claude: Awaited<ReturnType<typeof startAnthropicStandin>>;
let database: Awaited<ReturnType<typeof startDemoDatabase>>;
let configured: Record<string, string>;

const NAMES = [
  "DATABASE_URL", "ANTHROPIC_API_KEY", "GOOGLE_SERVICE_ACCOUNT_EMAIL", "GOOGLE_PRIVATE_KEY", "GOOGLE_IMPERSONATED_USER",
  "GOOGLE_SHEET_ID", "GOOGLE_SHEETS_AUDIT_TAB", "SLACK_WEBHOOK_URL", "SLACK_AR_WEBHOOK_URL", "SLACK_DISPATCH_WEBHOOK_URL",
];
// Set but empty, so that nothing is filled in from a developer's .env.
const nothing = Object.fromEntries(NAMES.map((name) => [name, ""]));

beforeAll(async () => {
  google = await startGoogleStandin();
  slack = await startSlackStandin();
  claude = await startAnthropicStandin();
  database = await startDemoDatabase();
  configured = { ...google.env, ...slack.env, ...claude.env, DATABASE_URL: database.url };
});
afterAll(async () => {
  await Promise.all([google.stop(), slack.stop(), claude.stop(), database.stop()]);
});
beforeEach(() => {
  google.clearFaults();
  slack.clearFaults();
  claude.clearFaults();
  google.state.drafts.length = 0;
  google.state.rows.length = 0;
  slack.state.messages.length = 0;
});

const check = (args: string[] = [], env: Record<string, string> = configured) =>
  new Promise<{ code: number; output: string; lines: Record<string, string> }>((resolve) => {
    const routes = { ...google.routes, ...slack.routes, "api.anthropic.com": claude.url };
    execFile(
      process.execPath,
      ["--import", redirect, "--import", "tsx", "scripts/check-connections.ts", ...args],
      { env: { ...process.env, ...nothing, ...env, STANDIN_ROUTES: JSON.stringify(routes) }, timeout: 90_000 },
      (error, stdout, stderr) => {
        const output = stdout + stderr;
        const lines = Object.fromEntries(
          [...stdout.matchAll(/^(Database|Claude|Gmail|Google Sheets|Slack invoices|Slack audit): (.*)$/gm)].map((m) => [m[1], m[2]]),
        );
        // No secret is ever printed.
        for (const secret of [env.ANTHROPIC_API_KEY, env.GOOGLE_PRIVATE_KEY?.slice(60, 100), env.SLACK_AR_WEBHOOK_URL?.slice(-24)]) {
          if (secret) expect(output).not.toContain(secret);
        }
        resolve({ code: typeof error?.code === "number" ? error.code : error ? -1 : 0, output, lines });
      },
    );
  });

describe("check:connections", () => {
  it("says Not set up, and succeeds, when nothing is configured", async () => {
    const { code, lines } = await check([], {});
    expect(Object.keys(lines)).toHaveLength(6);
    expect(Object.values(lines).every((line) => line.startsWith("Not set up"))).toBe(true);
    expect(code).toBe(0);
  });

  it("checks every connection without writing anything", async () => {
    const { code, lines, output } = await check();
    expect(Object.values(lines), output).toEqual(Array(6).fill(expect.stringMatching(/^Works/)));
    expect(code).toBe(0);
    expect([google.state.drafts, google.state.rows, slack.state.messages]).toEqual([[], [], []]);
  });

  it("with --send writes one labelled item each and says what to delete", async () => {
    const { code, lines, output } = await check(["--send"]);
    expect(Object.values(lines), output).toEqual(Array(6).fill(expect.stringMatching(/^Works/)));
    expect(code).toBe(0);
    expect(google.state.drafts).toHaveLength(1);
    expect(google.state.drafts[0].headers.To).toBe(google.user);
    expect(google.state.drafts[0].headers.Subject).toContain("LIVERYLINE CONNECTION TEST");
    expect(google.state.rows).toHaveLength(1);
    expect(google.state.rows[0].cells[0]).toContain("LIVERYLINE CONNECTION TEST");
    expect(slack.state.messages.map((m) => m.channel)).toEqual(["#ar-alerts", "#daily-dispatch-log"]);
    expect(output).toMatch(/delete/i);
  });

  it.each<[string, () => void, string, RegExp]>([
    ["a wrong Claude key", () => claude.fault("auth", 9), "Claude", /ANTHROPIC_API_KEY/],
    ["a wrong Google key", () => google.fault("wrong_key", 9), "Gmail", /key/i],
    ["delegation not authorised", () => google.fault("delegation", 9), "Gmail", /delegation/i],
    ["a sheet not shared", () => google.fault("not_shared", 9), "Google Sheets", /Share the spreadsheet/],
    ["a missing tab", () => google.fault("missing_tab", 9), "Google Sheets", /tab named/],
    ["a revoked webhook", () => slack.fault("revoked", 9), "Slack invoices", /new incoming webhook/],
    ["Slack rate limiting", () => slack.fault("rate_limited", 9), "Slack audit", /Wait/],
    ["Google being down", () => google.fault("down", 9), "Gmail", /temporary problem/],
  ])("reports %s as a problem with what to do", async (_name, arrange, name, advice) => {
    arrange();
    const { code, lines } = await check();
    expect(lines[name]).toMatch(/^Problem: /);
    expect(lines[name]).toMatch(advice);
    expect(code).toBe(1);
  });

  it("reports a half-filled Google setup and an unreachable database", async () => {
    const { code, lines } = await check([], {
      GOOGLE_SERVICE_ACCOUNT_EMAIL: "a@b.example",
      DATABASE_URL: "postgresql://postgres:hunter2secret@127.0.0.1:1/nope",
    });
    expect(lines.Gmail).toMatch(/^Problem: .*GOOGLE_PRIVATE_KEY.*GOOGLE_IMPERSONATED_USER/);
    expect(lines.Database).toMatch(/^Problem: .*DATABASE_URL/);
    expect(JSON.stringify(lines)).not.toContain("hunter2secret");
    expect(code).toBe(1);
  });
});
