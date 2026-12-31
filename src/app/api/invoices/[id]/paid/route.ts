import { fail, ok } from "@/lib/http";
import { markInvoicePaid } from "@/lib/invoices/payments";
import { isUuid } from "@/lib/uuid";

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
