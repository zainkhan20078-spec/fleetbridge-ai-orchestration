import { and, eq, inArray, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { artifacts, invoices, webhookEvents } from "@/db/schema";
import { WORKFLOW_CONFIG } from "@/lib/config";
import type { NormalizedPaymentEvent } from "@/lib/events";
import { formatUsd } from "@/lib/pricing";
import { firstReceived } from "@/lib/trips";

export type MarkPaidResult =
  | { ok: true; invoice: typeof invoices.$inferSelect }
  | { ok: false; reason: "not_found" | "already_paid" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Reminder = Pick<typeof artifacts.$inferSelect, "reviewStatus" | "reviewedBy" | "metadata">;
type Owed = Pick<typeof invoices.$inferSelect, "status" | "balanceDue" | "daysPastDue">;

export const REMINDER_EXISTS = "This invoice already has a reminder waiting or approved. Open Drafts to see it.";

/** The letter's days or balance no longer match the invoice. */
export const isOutdated = (reminder: Pick<Reminder, "metadata">, invoice: Owed): boolean =>
  reminder.metadata?.daysPastDue !== invoice.daysPastDue ||
  reminder.metadata?.balanceDue !== Number(invoice.balanceDue);

export const isReminderFor = (invoiceIds: string[]) =>
  and(eq(artifacts.kind, "gmail_draft"), inArray(sql`${artifacts.metadata}->>'invoiceId'`, invoiceIds));

/** Whether a new reminder may be offered. `reminders` are this invoice's, newest first. */
export const canRedraft = (invoice: Owed, reminders: Reminder[]): boolean => {
  if (invoice.status !== "escalated" || Number(invoice.balanceDue) <= 0) return false;
  if (invoice.daysPastDue <= WORKFLOW_CONFIG.arEscalationDays) return false;
  const rejectedByPerson = reminders[0]?.reviewStatus === "rejected" && reminders[0].reviewedBy !== "system";
  return rejectedByPerson || !reminders.some((item) => item.reviewStatus === "pending" || item.reviewStatus === "approved");
};

/** Whether a request for a letter is accepted. An outdated pending one may always be replaced. */
export const mayDraftOnRequest = (invoice: Owed, reminders: Reminder[]): boolean =>
  invoice.status !== "escalated" ||
  canRedraft(invoice, reminders) ||
  (reminders[0]?.reviewStatus === "pending" && isOutdated(reminders[0], invoice));

/** A reminder for a paid or re-drafted invoice must not remain approvable. */
export const closePendingReminders = async (
  executor: Pick<typeof db, "update">,
  invoiceId: string,
  note = "Closed automatically: the invoice was marked as paid.",
): Promise<void> => {
  await executor
    .update(artifacts)
    .set({
      reviewStatus: "rejected",
      reviewedBy: "system",
      reviewNote: note,
      reviewedAt: new Date(),
    })
    .where(and(isReminderFor([invoiceId]), eq(artifacts.reviewStatus, "pending")));
};

type Invoice = typeof invoices.$inferSelect;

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

/**
 * Whether an event that first arrived after this one has already set the
 * invoice's figures. A replay or late redelivery must not undo it.
 */
export async function isSuperseded(
  invoice: Pick<Invoice, "id" | "externalId">,
  eventId: string,
): Promise<boolean> {
  const others = await db
    .select({ eventId: webhookEvents.eventId })
    .from(webhookEvents)
    .where(
      and(
        inArray(webhookEvents.eventType, ["Invoice.PastDue", "Invoice.Paid"]),
        ne(webhookEvents.status, "failed"),
        ne(webhookEvents.eventId, eventId),
        or(
          sql`${webhookEvents.normalized}->>'invoiceRowId' = ${invoice.id}`,
          and(
            eq(webhookEvents.eventType, "Invoice.PastDue"),
            sql`${webhookEvents.normalized}->>'externalId' = ${invoice.externalId}`,
          ),
        ),
      ),
    );
  const mine = await firstReceived(eventId);
  const times = await Promise.all(others.map((other) => firstReceived(other.eventId)));
  return times.some((time) => time > mine);
}

export const supersededSummary = (invoiceNumber: string): string =>
  `A newer event already updated invoice ${invoiceNumber}. Nothing was changed.`;

export type PaymentResult = {
  routed: "invoice-paid" | "invoice-part-paid" | "superseded" | "no-match";
  summary: string;
  invoice?: Invoice;
};

/** Applies an Invoice.Paid event and says what happened. */
export async function applyPayment(payment: NormalizedPaymentEvent, eventId: string): Promise<PaymentResult> {
  const reference = payment.invoiceNumber ?? payment.invoiceId;
  const found = await findInvoices(payment);
  if (found.length === 0) {
    return { routed: "no-match", summary: `Payment received for invoice ${reference}, but no invoice with that reference was found.` };
  }
  if (found.length > 1) {
    return {
      routed: "no-match",
      summary: `More than one invoice is numbered ${reference}, so none was marked as paid. Send the invoice_id.`,
    };
  }

  const [invoice] = found;
  const number = invoice.invoiceNumber;
  if (await isSuperseded(invoice, eventId)) return { routed: "superseded", summary: supersededSummary(number), invoice };
  const alreadyPaid: PaymentResult = {
    routed: "invoice-paid",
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
      routed: "invoice-part-paid",
      summary: `Part payment recorded for invoice ${number}: ${formatUsd(owed)} is still owed.`,
      invoice,
    };
  }

  const result = await markInvoicePaid(invoice.id);
  return result.ok ? { routed: "invoice-paid", summary: `Invoice ${number} marked as paid.`, invoice } : alreadyPaid;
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
  if (!UUID.test(id)) return { ok: false, reason: "not_found" };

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
