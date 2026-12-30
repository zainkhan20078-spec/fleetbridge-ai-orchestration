import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { invoices } from "@/db/schema";
import type { NormalizedInvoiceEvent } from "@/lib/events/types";
import { markInvoicePaid, wasPaidBeforehand } from "@/lib/invoices/payments";

export async function upsertInvoice(invoice: NormalizedInvoiceEvent): Promise<typeof invoices.$inferSelect> {
  const fields = {
    invoiceNumber: invoice.invoiceNumber,
    corporateName: invoice.corporateName,
    billingContactEmail: invoice.billingContactEmail,
    balanceDue: invoice.balanceDue.toFixed(2),
    daysPastDue: invoice.daysPastDue,
    dueDate: invoice.dueDate ? new Date(invoice.dueDate) : null,
  };
  const [known] = await db
    .select({ id: invoices.id })
    .from(invoices)
    .where(eq(invoices.externalId, invoice.externalId));
  const [row] = await db
    .insert(invoices)
    .values({ ...fields, externalId: invoice.externalId, status: "tracked" })
    .onConflictDoUpdate({
      target: invoices.externalId,
      // Status is left alone, and an event without a due date keeps the known one.
      set: { ...fields, dueDate: sql`coalesce(excluded.due_date, ${invoices.dueDate})`, lastEventAt: new Date() },
    })
    .returning();
  // Payment and past-due events can arrive in either order.
  if (!known && (await wasPaidBeforehand(row))) {
    const paid = await markInvoicePaid(row.id);
    return paid.ok ? paid.invoice : { ...row, status: "resolved" };
  }
  return row;
}
