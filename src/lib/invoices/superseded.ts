import { and, eq, inArray, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { webhookEvents } from "@/db/schema";
import { firstReceived } from "@/lib/events/arrival";
import type { Invoice } from "@/lib/invoices/payments";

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
