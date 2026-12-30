/**
 * The scheduled jobs, shared by /api/cron/* (secret) and /api/actions/*
 * (console session), so the browser never needs CRON_SECRET.
 */
import { and, desc, eq, gt, ne } from "drizzle-orm";
import { db } from "@/db";
import { invoices } from "@/db/schema";
import { internalError, ok } from "@/lib/api";
import { WORKFLOW_CONFIG } from "@/lib/config";
import { localDateKey } from "@/lib/time";
import { runModuleB } from "@/lib/workflows/module-b";
import { buildDispatchBatch, runModuleC } from "@/lib/workflows/module-c";

// The trigger only records who started the run; neither path may re-escalate.
type Trigger = "cron" | "manual";

export async function arEscalationSweep(trigger: Trigger = "cron"): Promise<Response> {
  const threshold = WORKFLOW_CONFIG.arEscalationDays;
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
      const result = await runModuleB({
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
      console.error(`[ar-escalation] ${invoice.invoiceNumber}`, error);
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

export async function dailyAudit(trigger: Trigger = "cron"): Promise<Response> {
  try {
    const batch = await buildDispatchBatch();
    const result = await runModuleC({ trigger, batch });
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
