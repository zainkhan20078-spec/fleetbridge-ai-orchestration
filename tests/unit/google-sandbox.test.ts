/**
 * `npm run sandbox` end to end: the real app, started by the script, takes a
 * booking, an overdue invoice and the daily audit, and what arrived at the
 * pretend accounts is checked. Starts `next dev`, so no other dev server may be
 * running in this folder.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDraftsLink } from "../helpers/standins/google";

// Not imported from helpers/fixtures: that pulls in the database module.
const nativeQuote = (payload: Record<string, unknown> = {}) => ({
  event_type: "Quote.Requested",
  event_id: "evt-quote-1",
  payload: {
    passenger_name: "Mr. Marcus Whitcombe",
    passenger_email: "m.whitcombe@meridian.example",
    pickup_datetime: "2027-03-10T18:30:00Z",
    pickup_location: "Harry Reid International Airport, Terminal 3",
    dropoff_location: "Wynn Las Vegas, 3131 S Las Vegas Blvd",
    vehicle_type_requested: "Sedan",
    quoted_fare: 135.6,
    passengers: 2,
    ...payload,
  },
});

const pastDue = (eventId: string, payload: Record<string, unknown> = {}) => ({
  event_type: "Invoice.PastDue",
  event_id: eventId,
  payload: {
    billing_contact_email: "ap@redrock.example",
    corporate_name: "Red Rock Gaming Group",
    invoice_number: "INV-900",
    invoice_id: "ext-900",
    balance_due: 8420.5,
    days_past_due: 47,
    ...payload,
  },
});

const freePort = () =>
  new Promise<number>((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });

let sandbox: ChildProcess;
let output = "";
let app: string;
let page: string;
let cookie = "";
const printed = (label: string) => new RegExp(`${label}:\\s+(\\S+)`).exec(output)![1];

const state = async (): Promise<any> => (await fetch(`${page}/state`)).json();
const post = (path: string, body: string, headers: Record<string, string> = {}) =>
  fetch(`${app}${path}`, { method: "POST", body, headers: { "content-type": "application/json", cookie, ...headers } });
const deliver = async (event: object) => {
  const body = JSON.stringify(event);
  const signature = createHmac("sha256", printed("Webhook secret")).update(body).digest("hex");
  const response = await post("/api/webhooks/limo-anywhere", body, { "x-limo-anywhere-signature": signature });
  expect(response.status, await response.clone().text()).toBe(202);
};
const form = (fields: Record<string, string>) =>
  fetch(`${page}${fields.service || fields.clear ? "/faults" : "/check"}`, {
    method: "POST",
    body: new URLSearchParams(fields),
    redirect: "manual",
  });

beforeAll(async () => {
  const [appPort, pagePort] = [await freePort(), await freePort()];
  app = `http://127.0.0.1:${appPort}`;
  page = `http://127.0.0.1:${pagePort}`;
  sandbox = spawn(process.execPath, ["--import", "tsx", "scripts/sandbox.ts"], {
    env: { ...process.env, PORT: String(appPort), SANDBOX_PORT: String(pagePort), SANDBOX_CLAUDE_DIR: "" },
  });
  sandbox.stdout!.on("data", (chunk) => (output += chunk));
  sandbox.stderr!.on("data", (chunk) => (output += chunk));
  for (let tries = 0; ; tries += 1) {
    if (sandbox.exitCode !== null || tries > 180) throw new Error(`The sandbox did not start:\n${output}`);
    if (await fetch(`${app}/api/health`).then((r) => r.ok, () => false)) break;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  const login = await post("/api/auth/login", JSON.stringify({ password: printed("Console password") }));
  cookie = login.headers.getSetCookie()[0].split(";")[0];
}, 240_000);

afterAll(() => {
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(sandbox.pid), "/T", "/F"]);
  else sandbox.kill("SIGINT");
});

describe("npm run sandbox", () => {
  it("makes the app believe it is live", async () => {
    const health = await (await fetch(`${app}/api/health`)).json();
    expect(Object.values(health.integrations)).toEqual(Array(6).fill(true));
  });

  it("delivers a booking, an invoice reminder and the daily audit", async () => {
    await deliver(nativeQuote());
    await deliver(pastDue("evt-sandbox-invoice"));
    const audit = await post("/api/cron/daily-audit", "", { authorization: `Bearer ${printed("Cron secret")}` });
    expect(audit.status, await audit.clone().text()).toBeLessThan(300);

    const arrived = await state();
    const [booking, reminder] = arrived.drafts;
    expect(booking.headers.To).toBe("m.whitcombe@meridian.example");
    expect(booking.body).toContain("Whitcombe");
    expect(reminder.headers.To).toBe("ap@redrock.example");
    expect(reminder.headers.Cc).toBeTruthy();

    expect(arrived.sheet.rows).toHaveLength(1);
    expect(arrived.sheet.rows[0].cells).toHaveLength(arrived.sheet.header.length);
    const columns = /AUDIT_SHEET_COLUMNS = \[([^\]]+)\]/.exec(readFileSync("src/lib/workflows/module-c.ts", "utf8"))![1];
    expect(arrived.sheet.header).toEqual([...columns.matchAll(/"(\w+)"/g)].map((match) => match[1]));

    expect(arrived.slack.map((m: any) => m.channel)).toEqual(["#ar-alerts", "#daily-dispatch-log"]);
    const buttons = arrived.slack[0].payload.blocks.find((b: any) => b.type === "actions").elements;
    const gmail = buttons.find((b: any) => b.url.includes("mail.google.com")).url;
    expect(openDraftsLink(gmail, arrived.mailbox).ok).toBe(true);
    expect(openDraftsLink("https://mail.google.com/mail/u/0/#drafts?compose=r-1", arrived.mailbox).ok).toBe(false);

    expect(arrived.claude.map((call: any) => call.status)).toEqual([200, 200, 200]);

    const html = await (await fetch(page)).text();
    expect(html).toContain("Pretend accounts: nothing here is real");
    expect(html).toContain("#ar-alerts");
  }, 180_000);

  it("shows the owner what a real fault would show, in the app and in the check", async () => {
    await form({ service: "google", kind: "not_shared", on: "1" });
    await form({ service: "slack", kind: "revoked", on: "1" });
    const audit = await post("/api/cron/daily-audit", "", { authorization: `Bearer ${printed("Cron secret")}` });
    expect(audit.ok).toBe(false);
    const runs = JSON.stringify(await (await fetch(`${app}/api/runs`, { headers: { cookie } })).json());
    expect(runs).toContain("Share the spreadsheet with");

    await form({});
    expect((await state()).check).toMatch(/Google Sheets: Problem: Share the spreadsheet[\s\S]*Slack audit: Problem: .*webhook/);

    await form({ clear: "1" });
    await form({ send: "1" });
    const fixed = (await state()).check as string;
    expect(fixed).not.toContain("Problem");
    expect(fixed).toContain("Exit code: 0");
  }, 180_000);

  it("refuses requests from other web pages and escapes what arrived", async () => {
    const foreign = await fetch(`${page}/faults`, {
      method: "POST",
      headers: { origin: "https://elsewhere.example" },
      body: new URLSearchParams({ clear: "1" }),
    });
    expect(foreign.status).toBe(403);
    await deliver({ ...nativeQuote({ passenger_name: "<script>alert(1)</script>" }), event_id: "evt-sandbox-script" });
    expect(await (await fetch(page)).text()).not.toContain("<script>alert");
  }, 120_000);
});
