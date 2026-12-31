// Shared by /api/cron/* (secret) and /api/actions/* (session), so the browser never needs CRON_SECRET.
import { and, desc, gt, ne } from "drizzle-orm";
import { db } from "@/db";
import { invoices } from "@/db/schema";
import { buildAuditBatch } from "@/lib/audit/batch";
import { runDailyAudit } from "@/lib/audit/workflow";
import { WORKFLOW_CONFIG } from "@/lib/config";
import { internalError, ok } from "@/lib/http";
import { runInvoiceReminder } from "@/lib/invoices/reminder/workflow";
import { localDateKey } from "@/lib/time";

// The trigger only records who started the run; neither path may re-escalate.
type Trigger = "cron" | "manual";

export async function draftOverdueReminders(trigger: Trigger = "cron"): Promise<Response> {
  const threshold = WORKFLOW_CONFIG.reminderAfterDays;
  const due = await db
    .select()
    .from(invoices)
    .where(
      and(
        gt(invoices.daysPastDue, threshold),
        // Nothing owed is not overdue.
        gt(invoices.balanceDue, "0"),
        ne(invoices.status, "escalated"),
        ne(invoices.status, "resolved"),
      ),
    )
    .orderBy(desc(invoices.daysPastDue))
    .limit(10);

  const results: Array<Record<string, unknown>> = [];
  for (const invoice of due) {
    try {
      const result = await runInvoiceReminder({
        providerEventId: `cron-ar-${invoice.invoiceNumber}-${localDateKey(new Date())}`,
        invoice,
        trigger,
        reescalate: false,
      });
      results.push({
        invoiceNumber: invoice.invoiceNumber,
        corporateName: invoice.corporateName,
        status: result.status,
        runId: result.runId,
        summary: result.summary,
      });
    } catch (error) {
      console.error(`[invoice-reminder] ${invoice.invoiceNumber}`, error);
      results.push({
        invoiceNumber: invoice.invoiceNumber,
        corporateName: invoice.corporateName,
        status: "failed",
        error: "Escalation failed. See the server log.",
      });
    }
  }

  return ok({
    ok: true,
    job: "ar-escalation",
    thresholdDays: threshold,
    scanned: due.length,
    escalated: results.filter((item) => item.status === "succeeded").length,
    results,
  });
}

export async function dailyAuditJob(trigger: Trigger = "cron"): Promise<Response> {
  try {
    const batch = await buildAuditBatch();
    const result = await runDailyAudit({ trigger, batch });
    return ok({
      ok: true,
      job: "daily-audit",
      runId: result.runId,
      mode: result.mode,
      summary: result.summary,
      kpis: result.audit.kpis,
      anomalies: result.audit.anomalies,
      batch: {
        inquiries: batch.inquiries.length,
        transcripts: batch.phone_transcripts.length,
        shifts: batch.shifts.length,
      },
    });
  } catch (error) {
    return internalError("audit_failed", "Daily audit failed.", error);
  }
}
