/**
 * Drafts a reminder for one invoice on request. One that is not yet old enough is recorded as skipped;
 * an existing reminder is replaced only if it was rejected or is out of date.
 */
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { invoices } from "@/db/schema";
import { fail, internalError, ok } from "@/lib/http";
import { runInvoiceReminder } from "@/lib/invoices/reminder/workflow";
import { isUuid } from "@/lib/uuid";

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
    const result = await runInvoiceReminder({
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
