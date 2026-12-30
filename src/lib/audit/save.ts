import { db } from "@/db";
import { dispatchAudits } from "@/db/schema";
import type { AuditBatch } from "@/lib/audit/prompt";
import type { AuditReport } from "@/lib/audit/schema";
import { AUDIT_SHEET_COLUMNS } from "@/lib/audit/sheet";
import type { ClaudeMeta } from "@/lib/claude/client";
import { type ArtifactRow, recordArtifact } from "@/lib/drafts/artifacts";
import type { DeliveryResult } from "@/lib/integrations/google/auth";
import { WORKFLOW } from "@/lib/workflows/names";

export const saveSheetRow = (
  runId: string,
  written: { audit: AuditReport; meta: ClaudeMeta; auditDay: string; row: Array<string | number> },
  delivery: DeliveryResult,
): Promise<ArtifactRow> => {
  const { audit, meta, auditDay, row } = written;
  const cells = Object.fromEntries(AUDIT_SHEET_COLUMNS.map((column, index) => [column, row[index]]));
  return recordArtifact({
    runId,
    kind: "sheets_row",
    provider: "google",
    target: delivery.target,
    title: `Daily audit, ${auditDay}`,
    body: JSON.stringify(cells, null, 2),
    reference: delivery.reference,
    url: delivery.url,
    mode: delivery.mode,
    metadata: {
      module: WORKFLOW.dailyAudit,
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
};

/** The console's audit history. */
export async function saveAuditHistory(
  runId: string,
  auditedAt: Date,
  audit: AuditReport,
  batch: AuditBatch,
): Promise<void> {
  await db.insert(dispatchAudits).values({
    runId,
    auditDate: auditedAt,
    toneScore: audit.tone.score.toFixed(1),
    responseTimeGrade: audit.response_time.grade,
    overallScore: audit.overall_score.toFixed(1),
    kpis: { ...batch.operational_context, ...audit.kpis },
    anomalies: audit.anomalies,
    narrative: audit.executive_summary,
  });
}
