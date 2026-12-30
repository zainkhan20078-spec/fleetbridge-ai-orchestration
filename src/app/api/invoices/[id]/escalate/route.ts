/**
 * POST /api/invoices/:id/escalate
 *
 * Manual controller-initiated escalation. Runs Invoice reminders immediately for a single
 * receivable. The policy gate still applies: invoices inside the grace window are
 * logged as skipped rather than escalated. An existing reminder is replaced only
 * when it was rejected or is out of date.
 */
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { invoices } from "@/db/schema";
import { fail, internalError, isUuid, ok } from "@/lib/api";
import { runModuleB } from "@/lib/workflows/module-b";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  if (!isUuid(id)) return fail("not_found", "Invoice not found.", 404);
  const [invoice] = await db.select().from(invoices).where(eq(invoices.id, id)).limit(1);
  if (!invoice) return fail("not_found", "Invoice not found.", 404);

  if (invoice.status === "resolved") {
    return fail("already_paid", "This invoice is already marked as paid.", 409);
  }

  try {
    const result = await runModuleB({
      providerEventId: `manual-ar-${invoice.invoiceNumber}-${Date.now()}`,
      invoice,
      trigger: "manual",
    });
    if (result.refused) return fail("reminder_exists", result.summary, 409);
    return ok({ ok: true, ...result });
  } catch (error) {
    return internalError("escalation_failed", "Escalation failed.", error);
  }
}
