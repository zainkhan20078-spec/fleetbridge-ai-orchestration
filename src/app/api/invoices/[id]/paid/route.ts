/** POST /api/invoices/:id/paid — resolves a receivable so no further reminders are drafted. */
import { fail, isUuid, ok } from "@/lib/api";
import { markInvoicePaid } from "@/lib/invoices";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await context.params;
  if (!isUuid(id)) return fail("not_found", "Invoice not found.", 404);

  const result = await markInvoicePaid(id);
  if (result.ok) return ok({ ok: true, invoice: result.invoice });
  return result.reason === "not_found"
    ? fail("not_found", "Invoice not found.", 404)
    : fail("already_paid", "This invoice is already marked as paid.", 409);
}
