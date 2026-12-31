import { and, eq, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { invoices, webhookEvents } from "@/db/schema";
import { type NormalizedPaymentEvent, ROUTING } from "@/lib/events/types";
import { closePendingReminders } from "@/lib/invoices/reminders";
import { isSuperseded, supersededSummary } from "@/lib/invoices/superseded";
import { formatUsd } from "@/lib/money";
import { isUuid } from "@/lib/uuid";

type MarkPaidResult =
  | { ok: true; invoice: typeof invoices.$inferSelect }
  | { ok: false; reason: "not_found" | "already_paid" };

export type Invoice = typeof invoices.$inferSelect;

/** Same precedence as a past-due event: the id, otherwise the number. */
const findInvoices = async ({ invoiceId, invoiceNumber }: NormalizedPaymentEvent): Promise<Invoice[]> => {
  const byExternalId = (id: string) => db.select().from(invoices).where(eq(invoices.externalId, id));
  if (invoiceId) {
    const found = await byExternalId(invoiceId);
    // A past-due event without an id was stored under its number.
    return found.length > 0 || !invoiceNumber ? found : byExternalId(`invoice-${invoiceNumber}`);
  }
  const found = await byExternalId(`invoice-${invoiceNumber}`);
  if (found.length > 0) return found;
  return db.select().from(invoices).where(eq(invoices.invoiceNumber, invoiceNumber!));
};

type PaymentResult = {
  routed:
    | typeof ROUTING.invoicePaid
    | typeof ROUTING.partPayment
    | typeof ROUTING.superseded
    | typeof ROUTING.noMatch;
  summary: string;
  invoice?: Invoice;
};

/** Applies an Invoice.Paid event and says what happened. */
export async function applyPayment(payment: NormalizedPaymentEvent, eventId: string): Promise<PaymentResult> {
  const reference = payment.invoiceNumber ?? payment.invoiceId;
  const found = await findInvoices(payment);
  if (found.length === 0) {
    return { routed: ROUTING.noMatch, summary: `Payment received for invoice ${reference}, but no invoice with that reference was found.` };
  }
  if (found.length > 1) {
    return {
      routed: ROUTING.noMatch,
      summary: `More than one invoice is numbered ${reference}, so none was marked as paid. Send the invoice_id.`,
    };
  }

  const [invoice] = found;
  const number = invoice.invoiceNumber;
  if (await isSuperseded(invoice, eventId)) return { routed: ROUTING.superseded, summary: supersededSummary(number), invoice };
  const alreadyPaid: PaymentResult = {
    routed: ROUTING.invoicePaid,
    summary: `Invoice ${number} was already marked as paid.`,
    invoice,
  };

  const owed = payment.balanceDue ?? 0;
  if (owed > 0) {
    const [updated] = await db
      .update(invoices)
      .set({ balanceDue: owed.toFixed(2), lastEventAt: new Date() })
      .where(and(eq(invoices.id, invoice.id), ne(invoices.status, "resolved")))
      .returning({ id: invoices.id });
    if (!updated) return alreadyPaid;
    return {
      routed: ROUTING.partPayment,
      summary: `Part payment recorded for invoice ${number}: ${formatUsd(owed)} is still owed.`,
      invoice,
    };
  }

  const result = await markInvoicePaid(invoice.id);
  return result.ok ? { routed: ROUTING.invoicePaid, summary: `Invoice ${number} marked as paid.`, invoice } : alreadyPaid;
}

/** Whether a payment in full arrived before this invoice was first reported. */
export async function wasPaidBeforehand(invoice: Pick<Invoice, "externalId" | "invoiceNumber">): Promise<boolean> {
  const paidId = sql`${webhookEvents.normalized}->>'invoiceId'`;
  const [event] = await db
    .select({ id: webhookEvents.id })
    .from(webhookEvents)
    .where(
      and(
        eq(webhookEvents.eventType, "Invoice.Paid"),
        ne(webhookEvents.status, "failed"),
        sql`coalesce((${webhookEvents.normalized}->>'balanceDue')::numeric, 0) = 0`,
        or(
          sql`${paidId} = ${invoice.externalId}`,
          and(
            sql`${webhookEvents.normalized}->>'invoiceNumber' = ${invoice.invoiceNumber}`,
            // By number only where one side had no id to compare.
            invoice.externalId.startsWith("invoice-") ? undefined : sql`${paidId} is null`,
          ),
        ),
      ),
    )
    .limit(1);
  return Boolean(event);
}

/** Resolves a receivable, which removes it from the balance and from further reminders. */
export async function markInvoicePaid(id: string): Promise<MarkPaidResult> {
  if (!isUuid(id)) return { ok: false, reason: "not_found" };

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(invoices)
      .set({ status: "resolved", lastEventAt: new Date() })
      .where(and(eq(invoices.id, id), ne(invoices.status, "resolved")))
      .returning();
    if (row) await closePendingReminders(tx, id);
    return row;
  });
  if (updated) return { ok: true, invoice: updated };

  const [existing] = await db.select({ id: invoices.id }).from(invoices).where(eq(invoices.id, id)).limit(1);
  return { ok: false, reason: existing ? "already_paid" : "not_found" };
}
