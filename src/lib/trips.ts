/**
 * Cancellations from dispatch. Bookings and cancellations can arrive in either
 * order, or at once, so both sides check for the other.
 */
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { artifacts, reservations, webhookEvents } from "@/db/schema";

export const EARLIER_CANCELLATION =
  "A cancellation for this booking reference arrived earlier. Check that the trip is still wanted.";

const REPLAY_SUFFIX = /(-replay-\d+)+$/;

/** When an event first arrived: a replay stands for the original, not for today. */
export const firstReceived = async (eventId: string): Promise<Date> => {
  const [original] = await db
    .select({ receivedAt: webhookEvents.receivedAt })
    .from(webhookEvents)
    .where(eq(webhookEvents.eventId, eventId.replace(REPLAY_SUFFIX, "")))
    .limit(1);
  return original?.receivedAt ?? new Date();
};

/** Arrival times of the cancellations sent for a booking reference. */
const cancellationTimes = async (reference: string): Promise<Date[]> => {
  const events = await db
    .select({ eventId: webhookEvents.eventId })
    .from(webhookEvents)
    .where(
      and(
        eq(webhookEvents.eventType, "Reservation.Cancelled"),
        ne(webhookEvents.status, "failed"),
        sql`${webhookEvents.normalized}->>'externalId' = ${reference}`,
      ),
    );
  return Promise.all(events.map((event) => firstReceived(event.eventId)));
};

const lettersFor = (reservationIds: string[]) =>
  and(eq(artifacts.kind, "gmail_draft"), inArray(sql`${artifacts.metadata}->>'reservationRowId'`, reservationIds));

/** Returns how many unreviewed letters it closed. */
const closeLetters = async (reservationIds: string[]): Promise<number> => {
  const closed = await db
    .update(artifacts)
    .set({
      reviewStatus: "rejected",
      reviewedBy: "system",
      reviewNote: "Closed automatically: the trip was cancelled.",
      reviewedAt: new Date(),
    })
    .where(and(lettersFor(reservationIds), eq(artifacts.reviewStatus, "pending")))
    .returning({ id: artifacts.id });
  return closed.length;
};

/** Applies a Reservation.Cancelled event and says what happened. */
export async function cancelTrip(
  reference: string,
  eventId: string,
): Promise<{ summary: string; passengerName: string | null }> {
  const cutoff = await firstReceived(eventId);
  const booked = await db
    .select({ id: reservations.id, name: reservations.passengerName, receivedAt: webhookEvents.receivedAt })
    .from(reservations)
    .leftJoin(webhookEvents, eq(webhookEvents.eventId, reservations.eventId))
    .where(eq(reservations.externalId, reference));
  // A booking made after the cancellation is a new one; replaying must not undo it.
  const rows = booked.filter((row) => !row.receivedAt || row.receivedAt <= cutoff);
  if (rows.length === 0) {
    return {
      summary: `Cancellation received for ${reference}, but no booking with that reference was found.`,
      passengerName: null,
    };
  }

  const ids = rows.map((row) => row.id);
  await db.update(reservations).set({ status: "cancelled" }).where(inArray(reservations.id, ids));
  const closed = await closeLetters(ids);
  const approved = await db
    .select({ id: artifacts.id })
    .from(artifacts)
    .where(and(lettersFor(ids), eq(artifacts.reviewStatus, "approved")));

  const summary = [
    `Booking ${reference} for ${rows[0].name} is cancelled.`,
    closed > 0 ? "Its unreviewed letter was closed." : "",
    approved.length > 0 ? "A letter had already been approved; tell the customer if it was sent." : "",
  ]
    .filter(Boolean)
    .join(" ");
  return { summary, passengerName: rows[0].name };
}

/** What the booking side knows before drafting. */
export async function cancelledBefore(reference: string, bookingEventId: string): Promise<boolean> {
  const bookedAt = await firstReceived(bookingEventId);
  return (await cancellationTimes(reference)).some((time) => time < bookedAt);
}

/**
 * Marks a booking's letter as written, unless the trip was cancelled meanwhile,
 * in which case the letter is closed.
 */
export async function settleTrip(reservationId: string, bookingEventId: string): Promise<"drafted" | "cancelled"> {
  const [row] = await db.select().from(reservations).where(eq(reservations.id, reservationId)).limit(1);
  if (!row) return "drafted";
  const bookedAt = await firstReceived(bookingEventId);
  const cancelledSince = row.externalId
    ? (await cancellationTimes(row.externalId)).some((time) => time >= bookedAt)
    : false;

  if (!cancelledSince) {
    const drafted = await db
      .update(reservations)
      .set({ status: "quote_drafted" })
      .where(and(eq(reservations.id, reservationId), ne(reservations.status, "cancelled")))
      .returning({ id: reservations.id });
    if (drafted.length > 0) return "drafted";
  } else {
    await db.update(reservations).set({ status: "cancelled" }).where(eq(reservations.id, reservationId));
  }
  await closeLetters([reservationId]);
  return "cancelled";
}
