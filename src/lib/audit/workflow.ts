import { sendAuditSummary } from "@/lib/audit/announce";
import { buildAuditBatch } from "@/lib/audit/batch";
import { draftAudit } from "@/lib/audit/draft";
import type { AuditBatch } from "@/lib/audit/prompt";
import { saveAuditHistory, saveSheetRow } from "@/lib/audit/save";
import type { AuditReport } from "@/lib/audit/schema";
import { auditSheetRow } from "@/lib/audit/sheet";
import { BRAND } from "@/lib/config";
import { appendAuditRow } from "@/lib/integrations/google/sheets";
import { formatUsd } from "@/lib/money";
import { formatDay } from "@/lib/time";
import type { Progress } from "@/lib/workflows/claude-step";
import { attempt } from "@/lib/workflows/connections";
import { WORKFLOW } from "@/lib/workflows/names";
import { failRun, finishRun, type RunMode, startRun } from "@/lib/workflows/runs";

type DailyAuditResult = {
  runId: string;
  status: "succeeded";
  mode: RunMode;
  summary: string;
  audit: AuditReport;
  batch: AuditBatch;
};

const summarize = (audit: AuditReport): string =>
  `Daily audit complete: ${audit.kpis.total_trips} trips, ${formatUsd(audit.kpis.revenue_estimate)}, tone ${audit.tone.score}/5, ${audit.anomalies.length} anomalies`;

const runOutput = (audit: AuditReport, sheetReference: string, slackReference: string) => ({
  tone: audit.tone,
  responseTime: audit.response_time,
  kpis: audit.kpis,
  anomalies: audit.anomalies,
  recommendations: audit.recommendations,
  overallScore: audit.overall_score,
  sheetReference,
  slackReference,
});

export async function runDailyAudit(input: {
  trigger: "cron" | "manual";
  batch?: AuditBatch;
}): Promise<DailyAuditResult> {
  const run = await startRun({ module: WORKFLOW.dailyAudit, trigger: input.trigger, eventId: null });
  const progress: Progress = { connections: {} };
  try {
    const batch = input.batch ?? (await buildAuditBatch());
    const { audit, meta } = await draftAudit(batch, progress);
    const auditedAt = new Date();
    const auditDay = formatDay(auditedAt);
    const row = auditSheetRow(audit, batch, { id: run.id, mode: meta.mode, auditedAt });
    const delivery = await attempt(progress.connections, "Google Sheets", () => appendAuditRow(row.map(String)));
    const sheet = await saveSheetRow(run.id, { audit, meta, auditDay, row }, delivery);
    const slackReference = await sendAuditSummary(run.id, { audit, auditDay }, sheet, progress.connections);
    await saveAuditHistory(run.id, auditedAt, audit, batch);
    const summary = summarize(audit);
    const output = runOutput(audit, sheet.reference, slackReference);
    await finishRun(run.id, { summary, meta, connections: progress.connections, output });
    return { runId: run.id, status: "succeeded", mode: meta.mode, summary, audit, batch };
  } catch (error) {
    await failRun(run.id, error, `Daily audit failed for ${BRAND.name}.`, progress);
    throw error;
  }
}
