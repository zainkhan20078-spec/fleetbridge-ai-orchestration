import type { AuditReport } from "@/lib/audit/schema";
import { anomalyLines, buildAuditSummaryBlocks } from "@/lib/audit/slack-summary";
import { type ArtifactRow, recordArtifact } from "@/lib/drafts/artifacts";
import { escapeSlack, postSlackMessage, resolveChannel } from "@/lib/integrations/slack";
import { formatUsd } from "@/lib/money";
import { attempt, type Connections } from "@/lib/workflows/connections";
import { WORKFLOW } from "@/lib/workflows/names";

/** Posts the summary and records it. Unlike a reminder's alert, a failure here fails the run. */
export async function sendAuditSummary(
  runId: string,
  { audit, auditDay }: { audit: AuditReport; auditDay: string },
  sheet: ArtifactRow,
  connections: Connections,
): Promise<string> {
  const problems = anomalyLines(audit.anomalies);
  const revenue = formatUsd(audit.kpis.revenue_estimate);
  const text = `Daily audit, ${auditDay}: ${audit.kpis.total_trips} trips, ${revenue}, tone ${audit.tone.score}/5, ${audit.anomalies.length} anomalies\n${[audit.executive_summary, ...problems].join("\n")}`;
  const blocks = buildAuditSummaryBlocks({
    auditDate: auditDay,
    totalTrips: audit.kpis.total_trips,
    revenue,
    toneScore: audit.tone.score.toFixed(1),
    responseGrade: audit.response_time.grade,
    anomalies: audit.anomalies.length,
    anomalyLines: problems,
    summary: audit.executive_summary,
    sheetReference: sheet.reference,
  });
  const slack = await attempt(connections, "Slack, daily audit", () =>
    postSlackMessage({ target: "dispatch", text: escapeSlack(text), blocks }),
  );
  await recordArtifact({
    runId,
    kind: "slack_message",
    provider: "slack",
    target: slack.channel,
    title: `Daily audit summary, ${auditDay}`,
    body: text,
    reference: slack.reference,
    url: null,
    mode: slack.mode,
    metadata: {
      module: WORKFLOW.dailyAudit,
      channelResolved: resolveChannel("dispatch"),
      sheetArtifactId: sheet.id,
      anomalies: audit.anomalies,
      recommendations: audit.recommendations,
    },
  });
  return slack.reference;
}
