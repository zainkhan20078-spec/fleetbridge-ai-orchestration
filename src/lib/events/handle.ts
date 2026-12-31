import { eq } from "drizzle-orm";
import { db } from "@/db";
import { invoices, shifts } from "@/db/schema";
import { cancelTrip } from "@/lib/bookings/cancellations";
import { takeBooking } from "@/lib/bookings/intake";
import { WORKFLOW_CONFIG } from "@/lib/config";
import { type NormalizedEvent, ROUTING } from "@/lib/events/types";
import { applyPayment } from "@/lib/invoices/payments";
import { upsertInvoice } from "@/lib/invoices/records";
import { runInvoiceReminder } from "@/lib/invoices/reminder/workflow";
import { isSuperseded, supersededSummary } from "@/lib/invoices/superseded";

/** Runs the workflow for a validated event and reports where it went. */
export const handleEvent = async (
  event: NormalizedEvent,
  providerEventId: string,
): Promise<{ routed: string; summary: string; matched?: Record<string, string> }> => {
  if (event.kind === "quote") {
    return { routed: ROUTING.bookingLetter, summary: await takeBooking(event, providerEventId) };
  }

  if (event.kind === "invoice") {
    const [known] = await db.select().from(invoices).where(eq(invoices.externalId, event.externalId));
    if (known && (await isSuperseded(known, providerEventId))) {
      return { routed: ROUTING.superseded, summary: supersededSummary(known.invoiceNumber), matched: { invoiceRowId: known.id } };
    }
    const invoice = await upsertInvoice(event);
    const matched = { invoiceRowId: invoice.id };
    // A paid invoice also goes to the reminder workflow, so that a skipped run records why nothing was drafted.
    if (invoice.status === "resolved" || invoice.daysPastDue > WORKFLOW_CONFIG.reminderAfterDays) {
      const result = await runInvoiceReminder({ providerEventId, invoice, trigger: "webhook" });
      return { routed: result.status === "skipped" ? ROUTING.reminderNotDue : ROUTING.invoiceReminder, summary: result.summary, matched };
    }
    return {
      routed: ROUTING.reminderNotDue,
      matched,
      summary: `${invoice.corporateName}: invoice ${invoice.invoiceNumber} tracked at ${invoice.daysPastDue} days past due.`,
    };
  }

  if (event.kind === "cancellation") {
    const { summary, passengerName } = await cancelTrip(event.externalId, providerEventId);
    return passengerName
      ? { routed: ROUTING.bookingCancelled, summary, matched: { passengerName } }
      : { routed: ROUTING.noMatch, summary };
  }

  if (event.kind === "payment") {
    const { routed, summary, invoice } = await applyPayment(event, providerEventId);
    return {
      routed,
      summary,
      matched: invoice && { invoiceRowId: invoice.id, corporateName: invoice.corporateName },
    };
  }

  // Shifts are only stored here; the daily audit reads them.
  const saved = await db
    .insert(shifts)
    .values({
      externalId: event.externalId,
      driverId: event.driverId,
      driverName: event.driverName,
      tripsCompleted: event.tripsCompleted,
      totalRevenue: event.totalRevenue.toFixed(2),
      incidentFlags: event.incidentFlags,
      completedAt: new Date(event.completedAt),
    })
    .onConflictDoNothing({ target: shifts.externalId })
    .returning({ id: shifts.id });
  return {
    routed: ROUTING.shiftSaved,
    summary:
      saved.length > 0
        ? `Shift for driver ${event.driverId} ingested (${event.tripsCompleted} trips). It will feed the next daily audit.`
        : `Shift for driver ${event.driverId} is already saved; it is not counted twice.`,
  };
};
