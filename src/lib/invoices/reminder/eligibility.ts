import { eq } from "drizzle-orm";
import { db } from "@/db";
import { invoices } from "@/db/schema";
import { WORKFLOW_CONFIG } from "@/lib/config";

/** Why no reminder is due for this invoice, or null if one is. */
export async function whyNotDue(invoice: typeof invoices.$inferSelect): Promise<string | null> {
  const { invoiceNumber, daysPastDue } = invoice;
  const threshold = WORKFLOW_CONFIG.reminderAfterDays;
  // Read again: the caller's row may predate a payment.
  const [current] = await db.select({ status: invoices.status }).from(invoices).where(eq(invoices.id, invoice.id)).limit(1);
  if (current?.status === "resolved") {
    return `Invoice ${invoiceNumber} is marked paid and stays resolved. No reminder drafted.`;
  }
  if (daysPastDue <= threshold) {
    return `Invoice ${invoiceNumber} is ${daysPastDue} days past due, below the ${threshold}-day escalation threshold. Monitoring only.`;
  }
  if (Number.parseFloat(invoice.balanceDue) <= 0) {
    return `Invoice ${invoiceNumber} has no balance due. No letter drafted.`;
  }
  return null;
}
