import { inspect } from "node:util";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { redirectNetwork } from "../../helpers/standins/redirect.mjs";
import { startSlackStandin } from "../../helpers/standins/slack";

let standin: Awaited<ReturnType<typeof startSlackStandin>>;
let restore: () => void;

beforeAll(async () => {
  standin = await startSlackStandin();
  restore = redirectNetwork(standin.routes);
});

afterAll(async () => {
  restore();
  await standin.stop();
});

beforeEach(() => {
  standin.clearFaults();
  Object.assign(standin.state, { scripted: [], calls: 0, messages: [] });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const load = async (env: Record<string, string> = {}) => {
  const values = { ...standin.env, SLACK_WEBHOOK_URL: "", ...env };
  for (const [key, value] of Object.entries(values)) vi.stubEnv(key, value);
  vi.resetModules();
  return {
    ...(await import("@/lib/integrations/slack")),
    ...(await import("@/lib/audit/slack-summary")),
    ...(await import("@/lib/invoices/reminder/slack-alert")),
  };
};

const post = async (env?: Record<string, string>) => {
  const { postSlackMessage } = await load(env);
  return postSlackMessage({ target: "ar", text: "hello" });
};

const failureOf = async (promise: Promise<unknown>): Promise<Error> => {
  const error = await promise.then(
    () => new Error("did not fail"),
    (reason: Error) => reason,
  );
  const dump = inspect(error, { depth: 8 });
  expect(dump).not.toContain(standin.env.SLACK_AR_WEBHOOK_URL.slice(-24));
  expect(dump).not.toMatch(/SecretToken|hooks\.slack/);
  return error;
};

describe("Slack against a strict stand-in", () => {
  it("sends only what a new incoming webhook honours", async () => {
    await post();
    expect(Object.keys(standin.state.messages[0].payload)).toEqual(["text"]);
  });

  it("accepts a quoted webhook address", async () => {
    await expect(post({ SLACK_AR_WEBHOOK_URL: `"${standin.env.SLACK_AR_WEBHOOK_URL}"` })).resolves.toMatchObject({ mode: "live" });
  });

  it("fits the longest realistic audit within Block Kit limits", async () => {
    const { postSlackMessage, buildAuditSummaryBlocks, anomalyLines } = await load();
    const anomalies = Array.from({ length: 12 }, (_, i) => ({
      severity: "critical" as const,
      category: `Category & <${i}> ${"c".repeat(200)}`,
      detail: "<&> very long detail ".repeat(100),
    }));
    await postSlackMessage({
      target: "dispatch",
      text: "Daily audit",
      blocks: buildAuditSummaryBlocks({
        auditDate: "December 30, 2026",
        totalTrips: 9999,
        revenue: "$9,999,999.00",
        toneScore: "5.0",
        responseGrade: "A".repeat(12),
        anomalies: 12,
        anomalyLines: anomalyLines(anomalies),
        summary: "Tom & Jerry's <Transport> had a long day. ".repeat(300),
        sheetReference: `'${"Tab ".repeat(25)}'!A2:S2`,
      }),
    });
    expect(standin.state.messages).toHaveLength(1);
    // Cutting must not leave half an escaped character behind.
    expect(JSON.stringify(standin.state.messages[0].payload)).not.toMatch(/&(?!amp;|lt;|gt;)/);
  });

  it("fits very long names on the invoice card and drops a button Slack would refuse", async () => {
    const { postSlackMessage, buildReminderAlertBlocks } = await load();
    const card = (draftUrl: string, gmailUrl: string | null) =>
      buildReminderAlertBlocks({
        corporateName: "Very Long Holdings & Sons ".repeat(200),
        invoiceNumber: "INV-".repeat(800),
        balanceDue: "$1.00",
        daysPastDue: 3650,
        escalationLevel: "final",
        draftUrl,
        gmailUrl,
      });
    await postSlackMessage({ target: "ar", text: "t", blocks: card("app.example.com/outbox", null) });
    await postSlackMessage({ target: "ar", text: "t", blocks: card("http://localhost:3000/outbox", "https://mail.google.com/mail/#drafts") });
    expect(standin.state.messages).toHaveLength(2);
  });

  it.each<[string, number, string, RegExp]>([
    ["a removed webhook", 404, "no_service", /create a new (incoming )?webhook.*SLACK_AR_WEBHOOK_URL/i],
    ["a disabled webhook", 403, "no_active_hooks", /create a new (incoming )?webhook/i],
    ["a deleted channel", 404, "channel_not_found", /channel.*create a new (incoming )?webhook/i],
    ["an archived channel", 410, "channel_is_archived", /archived/i],
    ["an admin restriction", 403, "action_prohibited", /admin/i],
    ["a Slack outage", 500, "rollup_error", /check the channel/i],
  ])("says what to do about %s and posts only once", async (_name, status, body, advice) => {
    standin.state.scripted.push({ status, body }, { status, body });
    const error = await failureOf(post());
    expect(error.message).toMatch(advice);
    expect(standin.state.calls).toBe(1);
  });

  it("waits as long as Slack asks after a 429", async () => {
    standin.state.scripted.push({ status: 429, body: "rate_limited", headers: { "retry-after": "1" } });
    const started = Date.now();
    await post();
    expect(Date.now() - started).toBeGreaterThanOrEqual(950);
    expect(standin.state.messages).toHaveLength(1);
  });

  it("does not post twice when Slack is slow to answer", async () => {
    const original = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => original(300));
    standin.state.scripted.push({ delayMs: 800 });
    const error = await failureOf(post());
    await new Promise((resolve) => setTimeout(resolve, 900));
    expect(standin.state.calls).toBe(1);
    expect(error.message).toMatch(/check the channel/i);
  });

  it("does not post twice when the connection drops after sending", async () => {
    standin.state.scripted.push({ drop: true });
    await failureOf(post());
    expect(standin.state.calls).toBe(1);
  });

  it("keeps a malformed webhook address out of the error", async () => {
    const error = await failureOf(post({ SLACK_AR_WEBHOOK_URL: "hooks.slack.com/services/T/B/SecretToken" }));
    expect(error.message).toMatch(/SLACK_AR_WEBHOOK_URL.*https:\/\//);
  });
});
