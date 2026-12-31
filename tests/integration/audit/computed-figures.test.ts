import "../../helpers/db";
import { eq } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import { db } from "@/db";
import { artifacts } from "@/db/schema";

const reply = vi.hoisted(() => ({
  content: [{ type: "text", text: "" }],
  model: "test-model",
  usage: {},
}));

vi.stubEnv("ANTHROPIC_API_KEY", "test-key");

vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { create: async () => reply };
  },
}));

it("overwrites the model's figures with computed ones", async () => {
  const { ensureSeeded } = await import("@/lib/seed");
  const { buildAuditBatch } = await import("@/lib/audit/batch");
    const { runDailyAudit } = await import("@/lib/audit/workflow");
  await ensureSeeded();
  reply.content[0].text = JSON.stringify({
    tone: { score: 4, grade: "Good", rationale: "Formal and concise throughout." },
    response_time: { grade: "4 stars", average_seconds: 1, rationale: "Mostly prompt replies." },
    anomalies: [],
    kpis: { total_trips: 9999, revenue_estimate: 1, inquiries: 1, drafts_created: 77 },
    executive_summary: "The window closed without material exceptions for the manager.",
    recommendations: [],
    overall_score: 4,
  });

  const batch = await buildAuditBatch();
  const { audit, mode } = await runDailyAudit({ trigger: "manual", batch });

  expect(mode).toBe("live");
  // The three seeded shifts: 8 + 11 + 6 trips.
  expect(audit.kpis).toEqual({
    total_trips: 25,
    revenue_estimate: 5235.5,
    inquiries: batch.inquiries.length + batch.phone_transcripts.length,
    drafts_created: 0,
  });
  expect(audit.response_time.average_seconds).toBe(batch.totals.average_response_seconds);
  expect(batch.totals.average_response_seconds).toBeGreaterThan(1);
});

it("dates the audit by the Las Vegas day when UTC is already on the next one", async () => {
  const { runDailyAudit } = await import("@/lib/audit/workflow");
  // 4:41 PM on Dec 29 in Las Vegas.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-30T00:41:00Z") });
  const { runId } = await runDailyAudit({ trigger: "manual" });
  vi.useRealTimers();

  const rows = await db.select().from(artifacts).where(eq(artifacts.runId, runId));
  expect(rows.map((row) => row.title).sort()).toEqual(["Daily audit summary, Dec 29, 2026", "Daily audit, Dec 29, 2026"]);
  const sheet = JSON.parse(rows.find((row) => row.kind === "sheets_row")!.body);
  expect(sheet.audit_date).toBe("2026-12-29");
  expect(sheet.window_end).toContain("Dec 29, 2026, 4:41 PM");
  expect(rows.find((row) => row.kind === "slack_message")!.body).toMatch(/^Daily audit, Dec 29, 2026:/);
});
