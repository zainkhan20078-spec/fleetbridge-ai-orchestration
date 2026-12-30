/**
 * MODULE C — Automated Daily Dispatch Summary & Quality Audit
 *
 * Triggered by cron (`/api/cron/daily-audit`) or manually from the console.
 *   → 24h batch: inquiries, phone transcripts, completed shifts, automation KPIs
 *   → Claude multi-task audit (tone grade, response-time grade, anomalies, KPIs)
 *   → Google Sheets row appended
 *   → executive summary posted to #daily-dispatch-log
 */
import { and, count, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  artifacts,
  communicationLogs,
  dispatchAudits,
  reservations,
  shifts,
  webhookEvents,
} from "@/db/schema";
import { runClaudeJson } from "@/lib/claude/client";
import { fallbackDispatchAudit } from "@/lib/claude/fallbacks";
import {
  buildDailyAuditPrompt,
  buildSystemPrompt,
  dispatchAuditSchema,
  type DispatchAuditOutput,
  type DispatchBatch,
} from "@/lib/claude/prompts";
import { BRAND, SLACK_CONFIG, WORKFLOW_CONFIG } from "@/lib/config";
import { recordArtifact } from "@/lib/artifacts";
import { appendAuditRow } from "@/lib/integrations/google";
import { anomalyLines, buildDispatchAuditBlocks, escapeSlack, postSlackMessage, resolveChannel } from "@/lib/integrations/slack";
import { formatUsd } from "@/lib/pricing";
import { formatDateTime, formatDay, localDateKey } from "@/lib/time";
import {
  attempt,
  failRun,
  finishRun,
  loadKnowledgeContext,
  startRun,
  noteClaude,
  type Connections,
  type RunMode,
} from "@/lib/workflows/shared";
import type { ClaudeMeta } from "@/lib/claude/client";

/** Fixed column contract for the `Daily Dispatch Audit` sheet tab. */
export const AUDIT_SHEET_COLUMNS = [
  "audit_date",
  "window_start",
  "window_end",
  "total_trips",
  "revenue_estimate",
  "inquiries",
  "drafts_created",
  "tone_score",
  "tone_grade",
  "response_grade",
  "avg_response_seconds",
  "anomalies_critical",
  "anomalies_elevated",
  "anomalies_watch",
  "overall_score",
  "executive_summary",
  "recommendations",
  "automation_mode",
  "run_id",
] as const;

/** Guard against spreadsheet formula injection. */
const sheetCell = (value: string | number): string | number => {
  if (typeof value === "number") return value;
  return /^[=+\-@]/.test(value) ? `'${value}` : value;
};

/** Build the last-24h dispatch batch from Postgres. */
export async function buildDispatchBatch(lookbackHours = WORKFLOW_CONFIG.auditLookbackHours): Promise<DispatchBatch> {
  const since = new Date(Date.now() - lookbackHours * 60 * 60 * 1000);
  const until = new Date();
  const arChannel = resolveChannel("ar");

  const [comms, shiftRows, quoteCount, draftCount, arCount, failedCount, shiftTotals, commTotals, invalidCount] = await Promise.all([
    db
      .select()
      .from(communicationLogs)
      .where(gte(communicationLogs.receivedAt, since))
      .orderBy(desc(communicationLogs.receivedAt))
      .limit(150),
    db.select().from(shifts).where(gte(shifts.completedAt, since)).orderBy(desc(shifts.completedAt)).limit(80),
    db
      .select({ value: count() })
      .from(reservations)
      .where(gte(reservations.createdAt, since)),
    db
      .select({ value: count() })
      .from(artifacts)
      .where(and(eq(artifacts.kind, "gmail_draft"), gte(artifacts.createdAt, since))),
    db
      .select({ value: count() })
      .from(artifacts)
      .where(
        and(
          eq(artifacts.kind, "slack_message"),
          eq(artifacts.target, arChannel),
          gte(artifacts.createdAt, since),
        ),
      ),
    db
      .select({ value: count() })
      .from(webhookEvents)
      .where(and(eq(webhookEvents.status, "failed"), gte(webhookEvents.receivedAt, since))),
    db
      .select({
        trips: sql<string>`coalesce(sum(${shifts.tripsCompleted}), 0)`,
        revenue: sql<string>`coalesce(sum(${shifts.totalRevenue}), 0)`,
      })
      .from(shifts)
      .where(gte(shifts.completedAt, since)),
    db
      .select({
        value: count(),
        averageSeconds: sql<string>`coalesce(round(avg(${communicationLogs.responseTimeSeconds})), 0)`,
      })
      .from(communicationLogs)
      .where(and(gte(communicationLogs.receivedAt, since), inArray(communicationLogs.channel, ["email", "phone"]))),
    db
      .select({ value: count() })
      .from(webhookEvents)
      .where(
        and(eq(webhookEvents.status, "failed"), eq(webhookEvents.routing, "invalid"), gte(webhookEvents.receivedAt, since)),
      ),
  ]);

  return {
    windowStart: since.toISOString(),
    windowEnd: until.toISOString(),
    inquiries: comms
      .filter((row) => row.channel === "email")
      .map((row) => ({
        channel: row.channel,
        customer_name: row.customerName,
        subject: row.subject,
        content: row.content,
        response_time_seconds: row.responseTimeSeconds,
        received_at: row.receivedAt.toISOString(),
      })),
    phone_transcripts: comms
      .filter((row) => row.channel === "phone")
      .map((row) => ({
        customer_name: row.customerName,
        subject: row.subject,
        content: row.content,
        response_time_seconds: row.responseTimeSeconds,
        received_at: row.receivedAt.toISOString(),
      })),
    shifts: shiftRows.map((row) => ({
      driver_id: row.driverId,
      driver_name: row.driverName,
      trips_completed: row.tripsCompleted,
      total_revenue: Number.parseFloat(row.totalRevenue),
      incident_flags: row.incidentFlags,
      completed_at: row.completedAt.toISOString(),
    })),
    totals: {
      total_trips: Number(shiftTotals[0].trips),
      revenue: Number(shiftTotals[0].revenue),
      inquiries: commTotals[0].value,
      average_response_seconds: Number(commTotals[0].averageSeconds),
    },
    operational_context: {
      quotes_processed: quoteCount[0]?.value ?? 0,
      drafts_created: draftCount[0]?.value ?? 0,
      ar_escalations: arCount[0]?.value ?? 0,
      failed_events: failedCount[0]?.value ?? 0,
      invalid_events: invalidCount[0]?.value ?? 0,
    },
  };
}

export type ModuleCResult = {
  runId: string;
  status: "succeeded" | "failed";
  mode: RunMode;
  summary: string;
  audit: DispatchAuditOutput;
  batch: DispatchBatch;
};

export async function runModuleC(input: {
  trigger: "cron" | "manual";
  batch?: DispatchBatch;
}): Promise<ModuleCResult> {
  const run = await startRun({ module: "C", trigger: input.trigger, eventId: null });

  const connections: Connections = {};
  let written: ClaudeMeta | undefined;
  try {
    const batch = input.batch ?? (await buildDispatchBatch());
    const knowledge = await loadKnowledgeContext();
    const system = buildSystemPrompt(knowledge);
    const prompt = buildDailyAuditPrompt(batch);

    const { data: composed, meta } = await runClaudeJson<DispatchAuditOutput>({
      system,
      prompt,
      schema: dispatchAuditSchema,
      fallback: () => fallbackDispatchAudit(batch),
      maxTokens: 2000,
    });
    written = meta;
    noteClaude(connections, meta);

    // The model never does arithmetic: its figures are replaced with the computed ones.
    const audit: DispatchAuditOutput = {
      ...composed,
      response_time: { ...composed.response_time, average_seconds: batch.totals.average_response_seconds },
      kpis: {
        total_trips: batch.totals.total_trips,
        revenue_estimate: batch.totals.revenue,
        inquiries: batch.totals.inquiries,
        drafts_created: batch.operational_context.drafts_created,
      },
    };

    const auditedAt = new Date();
    const auditDay = formatDay(auditedAt);
    const critical = audit.anomalies.filter((item) => item.severity === "critical").length;
    const elevated = audit.anomalies.filter((item) => item.severity === "elevated").length;
    const watch = audit.anomalies.filter((item) => item.severity === "watch").length;

    const row: Array<string | number> = [
      localDateKey(auditedAt),
      formatDateTime(new Date(batch.windowStart)),
      formatDateTime(new Date(batch.windowEnd)),
      audit.kpis.total_trips,
      Math.round(audit.kpis.revenue_estimate * 100) / 100,
      audit.kpis.inquiries,
      audit.kpis.drafts_created,
      audit.tone.score,
      audit.tone.grade,
      audit.response_time.grade,
      audit.response_time.average_seconds,
      critical,
      elevated,
      watch,
      audit.overall_score,
      audit.executive_summary,
      audit.recommendations.join(" | "),
      meta.mode,
      run.id,
    ].map((cell) => sheetCell(cell));

    const sheetDelivery = await attempt(connections, "Google Sheets", () => appendAuditRow(row.map(String)));

    const sheetsArtifact = await recordArtifact({
      runId: run.id,
      kind: "sheets_row",
      provider: "google",
      target: sheetDelivery.target,
      title: `Daily audit, ${auditDay}`,
      body: JSON.stringify(
        Object.fromEntries(AUDIT_SHEET_COLUMNS.map((column, index) => [column, row[index]])),
        null,
        2,
      ),
      reference: sheetDelivery.reference,
      url: sheetDelivery.url,
      mode: sheetDelivery.mode,
      metadata: {
        module: "C",
        columns: [...AUDIT_SHEET_COLUMNS],
        rowsWritten: 1,
        overallScore: audit.overall_score,
        claudeMode: meta.mode,
        model: meta.model,
        inputTokens: meta.inputTokens,
        outputTokens: meta.outputTokens,
        retries: meta.retries,
        latencyMs: meta.latencyMs,
      },
    });

    const problems = anomalyLines(audit.anomalies);
    const executiveText = `Daily audit, ${auditDay}: ${audit.kpis.total_trips} trips, ${formatUsd(audit.kpis.revenue_estimate)}, tone ${audit.tone.score}/5, ${audit.anomalies.length} anomalies\n${[audit.executive_summary, ...problems].join("\n")}`;

    const slack = await attempt(connections, "Slack, daily audit", () =>
      postSlackMessage({
        target: "dispatch",
        text: escapeSlack(executiveText),
        blocks: buildDispatchAuditBlocks({
          auditDate: auditDay,
          totalTrips: audit.kpis.total_trips,
          revenue: formatUsd(audit.kpis.revenue_estimate),
          toneScore: audit.tone.score.toFixed(1),
          responseGrade: audit.response_time.grade,
          anomalies: audit.anomalies.length,
          anomalyLines: problems,
          summary: audit.executive_summary,
          sheetReference: sheetsArtifact.reference,
        }),
      }),
    );

    await recordArtifact({
      runId: run.id,
      kind: "slack_message",
      provider: "slack",
      target: slack.channel || SLACK_CONFIG.dispatchChannel,
      title: `Daily audit summary, ${auditDay}`,
      body: executiveText,
      reference: slack.reference,
      url: null,
      mode: slack.mode,
      metadata: {
        module: "C",
        channelResolved: resolveChannel("dispatch"),
        sheetArtifactId: sheetsArtifact.id,
        anomalies: audit.anomalies,
        recommendations: audit.recommendations,
      },
    });

    await db.insert(dispatchAudits).values({
      runId: run.id,
      auditDate: auditedAt,
      toneScore: audit.tone.score.toFixed(1),
      responseTimeGrade: audit.response_time.grade,
      overallScore: audit.overall_score.toFixed(1),
      kpis: { ...batch.operational_context, ...audit.kpis },
      anomalies: audit.anomalies,
      narrative: audit.executive_summary,
    });

    const summary = `Daily audit complete: ${audit.kpis.total_trips} trips, ${formatUsd(audit.kpis.revenue_estimate)}, tone ${audit.tone.score}/5, ${audit.anomalies.length} anomalies`;
    await finishRun(run.id, {
      summary,
      meta,
      connections,
      output: {
        tone: audit.tone,
        responseTime: audit.response_time,
        kpis: audit.kpis,
        anomalies: audit.anomalies,
        recommendations: audit.recommendations,
        overallScore: audit.overall_score,
        sheetReference: sheetsArtifact.reference,
        slackReference: slack.reference,
      },
    });

    return { runId: run.id, status: "succeeded", mode: meta.mode, summary, audit, batch };
  } catch (error) {
    await failRun(run.id, error, `Daily audit failed for ${BRAND.name}.`, { meta: written, connections });
    throw error;
  }
}
