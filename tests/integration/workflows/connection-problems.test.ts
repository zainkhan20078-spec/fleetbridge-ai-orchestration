import "../../helpers/db";
import { eq } from "drizzle-orm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { pastDue } from "../../helpers/fixtures";

const standin = await vi.hoisted(async () => {
  const { startAnthropicStandin } = await import("../../helpers/standins/anthropic/server");
  const started = await startAnthropicStandin({ dir: "" });
  for (const [key, value] of Object.entries(started.env)) process.env[key] = value;
  process.env.CLAUDE_MAX_RETRIES = "0";
  return started;
});

const fail = vi.hoisted(() => ({ gmail: null as string | null, sheets: null as string | null, slack: null as string | null, audit: null as string | null }));

const delivered = vi.hoisted(() => (broken: string | null, Failure: new (message: string) => Error) => {
  if (broken) throw new Failure(broken);
  return { mode: "live" as const, reference: "ref", url: null, target: "t" };
});

vi.mock("@/lib/integrations/google/gmail", async (original) => {
  const real = await original<typeof import("@/lib/integrations/google/gmail")>();
  const { GoogleIntegrationError } = await import("@/lib/integrations/google/auth");
  return { ...real, createGmailDraft: async () => delivered(fail.gmail, GoogleIntegrationError) };
});

vi.mock("@/lib/integrations/google/sheets", async (original) => {
  const real = await original<typeof import("@/lib/integrations/google/sheets")>();
  const { GoogleIntegrationError } = await import("@/lib/integrations/google/auth");
  return { ...real, appendAuditRow: async () => delivered(fail.sheets, GoogleIntegrationError) };
});

vi.mock("@/lib/integrations/slack", async (original) => {
  const real = await original<typeof import("@/lib/integrations/slack")>();
  return {
    ...real,
    postSlackMessage: async ({ target }: { target: "ar" | "dispatch" }) => {
      const broken = target === "ar" ? fail.slack : fail.audit;
      if (broken) throw new real.SlackIntegrationError(broken);
      return { mode: "live" as const, reference: "ref", channel: "#c", url: null };
    },
  };
});

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
const SLACK = "Slack delivery to #ar-alerts failed. The channel is archived (channel_is_archived).";
const SHEETS = "Google Sheets append failed. Share the spreadsheet with ops@example.com as Editor.";
const tables = async () => ({ db: (await import("@/db")).db, ...(await import("@/db/schema")) });
const problems = async () => (await import("@/lib/workflows/connections")).getConnectionProblems();

const lastRun = async (module: string) => {
  const { db, workflowRuns } = await tables();
  const rows = await db.select().from(workflowRuns).where(eq(workflowRuns.module, module));
  return rows.sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())[0];
};

const remind = async (id: string) => {
  const { ingestWebhook } = await import("@/lib/events/ingest");
  const body = pastDue(id, { invoice_id: id, invoice_number: id });
  await ingestWebhook({ rawBody: JSON.stringify(body), headers: new Headers(), transport: "simulator" });
  return lastRun("invoice-reminder");
};

const audit = async () => {
  const { runDailyAudit } = await import("@/lib/audit/workflow");
  await runDailyAudit({ trigger: "manual" }).catch(() => {});
  return lastRun("daily-audit");
};

beforeAll(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterAll(() => standin.stop());

beforeEach(async () => {
  Object.assign(fail, { gmail: null, sheets: null, slack: null, audit: null });
  standin.reset();
  const { db, workflowRuns } = await tables();
  await db.delete(workflowRuns);
});

describe("a failed service", () => {
  it("keeps the reason for a Slack alert on the run", async () => {
    fail.slack = SLACK;
    const run = await remind("s-1");
    expect(run).toMatchObject({ status: "succeeded", mode: "live" });
    expect(run.error).toBe(SLACK);
    expect(await problems()).toMatchObject([{ service: "Slack, invoice alerts", advice: SLACK, runId: run.id }]);
  });

  it("keeps one Slack webhook's failure when the other one works", async () => {
    fail.slack = SLACK;
    await remind("s-2");
    await audit();
    expect(await problems()).toMatchObject([{ service: "Slack, invoice alerts" }]);
    fail.audit = SLACK;
    await audit();
    expect((await problems()).map((problem) => problem.service)).toEqual(["Slack, invoice alerts", "Slack, daily audit"]);
    fail.slack = null;
    await remind("s-3");
    expect((await problems()).map((problem) => problem.service)).toEqual(["Slack, daily audit"]);
  });

  it("lets either use clear the other when both share one webhook", async () => {
    const config = (await import("@/lib/config")).SLACK_CONFIG as { arWebhookUrl: string; dispatchWebhookUrl: string };
    const before = { ...config };
    config.arWebhookUrl = config.dispatchWebhookUrl = "https://hooks.slack.test/one";
    fail.slack = SLACK;
    await remind("s-4");
    await audit();
    expect(await problems()).toEqual([]);
    Object.assign(config, before);
  });

  it("records who wrote the text when delivery fails", async () => {
    fail.sheets = SHEETS;
    const run = await audit();
    expect(run).toMatchObject({ status: "failed", mode: "live", model: "claude-sonnet-5-6", error: SHEETS });
    expect(run.inputTokens).toBeGreaterThan(0);
    expect(await problems()).toMatchObject([{ service: "Google Sheets", advice: SHEETS }]);
  });

  it("is listed from the first failure until the next success", async () => {
    fail.sheets = SHEETS;
    const first = await audit();
    const second = await audit();
    const [problem] = await problems();
    expect(problem.runId).toBe(second.id);
    expect(problem.since).toEqual(first.finishedAt);
    fail.sheets = null;
    await audit();
    expect(await problems()).toEqual([]);
  });

  it("is forgotten after a day", async () => {
    fail.sheets = SHEETS;
    await audit();
    const { db, workflowRuns } = await tables();
    const old = new Date(Date.now() - 25 * 60 * 60 * 1000);
    await db.update(workflowRuns).set({ startedAt: old, finishedAt: old });
    expect(await problems()).toEqual([]);
  });

  it("covers Claude when it cannot be reached, not when its answer is turned down", async () => {
    standin.fault("auth");
    await audit();
    expect(await problems()).toMatchObject([{ service: "Claude", advice: expect.stringContaining("ANTHROPIC_API_KEY") }]);
    standin.fault("refusal");
    await audit();
    expect(await problems()).toEqual([]);
  });

  it("does not call a run simulated when a connected service failed it", async () => {
    const { failRun, startRun } = await import("@/lib/workflows/runs");
    const { GoogleIntegrationError } = await import("@/lib/integrations/google/auth");
    const written = { mode: "simulated" as const, model: "deterministic-composer", latencyMs: 0, inputTokens: 0, outputTokens: 0, retries: 0, error: null };
    const run = await startRun({ module: "booking-letter", trigger: "webhook" });
    await failRun(run.id, new GoogleIntegrationError("x"), "s", { meta: written, connections: { Gmail: "x" } });
    expect((await lastRun("booking-letter")).mode).toBe("template");
    const { writer } = await import("@/components/workflows/runs-table");
    expect([writer("template"), writer("none"), writer("simulated")]).toEqual(["Template", "Nothing written", "Simulated"]);
  });
});

describe("on screen", () => {
  const problem = { service: "Gmail" as const, advice: "Check the mailbox.", since: new Date("2026-12-30T18:00:00Z"), runId: "run-1" };

  it("shows the panel only when something is wrong", async () => {
    const { ConnectionAlert } = await import("@/components/shell/connection-alert");
    expect(renderToStaticMarkup(createElement(ConnectionAlert, { problems: [] }))).toBe("");
    const html = renderToStaticMarkup(createElement(ConnectionAlert, { problems: [problem] }));
    for (const words of ["A connection needs attention", "Gmail", "Check the mailbox.", "Since Dec 30, 2026", "Open run", "/workflows/run-1"]) {
      expect(html).toContain(words);
    }
  });

  it("marks the service in the sidebar", async () => {
    const { SidebarNav } = await import("@/components/shell/sidebar-nav");
    const integrations = { anthropic: true, google: true, sheets: true, slackAr: true, slackDispatch: true, limoAnywhereSignature: true };
    const html = renderToStaticMarkup(createElement(SidebarNav, { logo: null, operator: "o", integrations, pendingReview: 0, problems: ["Gmail", "Slack, daily audit"] }));
    expect(html).toMatch(/Gmail<\/dt><dd[^>]*text-lamp[^>]*>Problem</);
    expect(html).toMatch(/Slack<\/dt><dd[^>]*>Problem</);
    expect(html).toMatch(/Claude<\/dt><dd[^>]*>Live</);
  });
});
