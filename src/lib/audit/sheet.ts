import type { AuditBatch } from "@/lib/audit/prompt";
import type { AuditReport } from "@/lib/audit/schema";
import { roundCents } from "@/lib/money";
import { formatDateTime, localDateKey } from "@/lib/time";

/** The sheet's header row, in order. Formulas in the owner's sheet depend on the positions. */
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

const sheetCell = (value: string | number): string | number => {
  if (typeof value === "number") return value;
  return /^[=+\-@]/.test(value) ? `'${value}` : value;
};

/** One cell for each of `AUDIT_SHEET_COLUMNS`, in order. */
export const auditSheetRow = (
  audit: AuditReport,
  batch: AuditBatch,
  run: { id: string; mode: string; auditedAt: Date },
): Array<string | number> => {
  const count = (severity: AuditReport["anomalies"][number]["severity"]) =>
    audit.anomalies.filter((item) => item.severity === severity).length;
  return [
    localDateKey(run.auditedAt),
    formatDateTime(new Date(batch.windowStart)),
    formatDateTime(new Date(batch.windowEnd)),
    audit.kpis.total_trips,
    roundCents(audit.kpis.revenue_estimate),
    audit.kpis.inquiries,
    audit.kpis.drafts_created,
    audit.tone.score,
    audit.tone.grade,
    audit.response_time.grade,
    audit.response_time.average_seconds,
    count("critical"),
    count("elevated"),
    count("watch"),
    audit.overall_score,
    audit.executive_summary,
    audit.recommendations.join(" | "),
    run.mode,
    run.id,
  ].map(sheetCell);
};
