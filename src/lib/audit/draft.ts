import { type AuditBatch, buildDailyAuditPrompt } from "@/lib/audit/prompt";
import { type AuditReport, auditSchema } from "@/lib/audit/schema";
import { templateAudit } from "@/lib/audit/template";
import type { ClaudeMeta } from "@/lib/claude/client";
import { askClaude, type Progress } from "@/lib/workflows/claude-step";

export async function draftAudit(
  batch: AuditBatch,
  progress: Progress,
): Promise<{ audit: AuditReport; meta: ClaudeMeta }> {
  const { data, meta } = await askClaude<AuditReport>(progress, {
    prompt: buildDailyAuditPrompt(batch),
    schema: auditSchema,
    fallback: () => templateAudit(batch),
    maxTokens: 2000,
  });
  // The model never does arithmetic: its figures are replaced with the computed ones.
  const audit: AuditReport = {
    ...data,
    response_time: { ...data.response_time, average_seconds: batch.totals.average_response_seconds },
    kpis: {
      total_trips: batch.totals.total_trips,
      revenue_estimate: batch.totals.revenue,
      inquiries: batch.totals.inquiries,
      drafts_created: batch.operational_context.drafts_created,
    },
  };
  return { audit, meta };
}
