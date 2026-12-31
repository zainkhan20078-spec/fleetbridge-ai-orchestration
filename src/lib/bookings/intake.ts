import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { toJsonRecord } from "@/db/query";
import { artifacts, reservations } from "@/db/schema";
import { cancelledBefore, EARLIER_CANCELLATION, settleTrip } from "@/lib/bookings/cancellations";
import { runBookingLetter } from "@/lib/bookings/letter/workflow";
import { calculateQuote } from "@/lib/bookings/pricing";
import { getPricingRules } from "@/lib/bookings/rate-store";
import { letterMetadata } from "@/lib/drafts/metadata";
import { metadataText } from "@/lib/drafts/metadata-sql";
import type { NormalizedQuoteEvent } from "@/lib/events/types";

/** Records a quote or booking request and drafts its letter. */
export const takeBooking = async (
  event: NormalizedQuoteEvent,
  providerEventId: string,
): Promise<string> => {
  // A retry must not repeat whatever the failed attempt already completed.
  const [draft] = await db
    .select({ id: artifacts.id, metadata: artifacts.metadata })
    .from(artifacts)
    .where(and(eq(artifacts.kind, "gmail_draft"), eq(metadataText("providerEventId"), providerEventId)))
    .limit(1);
  if (draft) {
    const rowId = letterMetadata(draft.metadata)?.reservationRowId;
    if (rowId !== undefined) await settleTrip(rowId, providerEventId);
    return `A letter for ${event.passengerName} already exists.`;
  }

  const rebooked = event.externalId ? await cancelledBefore(event.externalId, providerEventId) : false;

  const rules = await getPricingRules();
  const breakdown = calculateQuote(
    {
      pickupLocation: event.pickupLocation.raw,
      dropoffLocation: event.dropoffLocation.raw,
      vehicleTypeRequested: event.vehicleTypeRequested,
      tripType: event.tripType,
      quotedFare: event.quotedFare,
      passengers: event.passengers,
      extraReasons: rebooked ? [EARLIER_CANCELLATION] : [],
    },
    rules,
  );

  const [existing] = await db
    .select({ id: reservations.id })
    .from(reservations)
    .where(eq(reservations.eventId, providerEventId))
    .limit(1);
  const [row] = existing
    ? [existing]
    : await db
        .insert(reservations)
        .values({
          externalId: event.externalId,
          eventId: providerEventId,
          passengerName: event.passengerName,
          passengerEmail: event.passengerEmail,
          passengerPhone: event.passengerPhone,
          pickupDatetime: new Date(event.pickupDatetime),
          pickupLocation: event.pickupLocation.raw,
          dropoffLocation: event.dropoffLocation.raw,
          vehicleTypeRequested: event.vehicleTypeRequested,
          corporateAccountId: event.corporateAccountId,
          corporateName: event.corporateName,
          quotedFare: (event.quotedFare ?? breakdown.total).toFixed(2),
          calculatedFare: breakdown.total.toFixed(2),
          quoteBreakdown: toJsonRecord(breakdown),
          passengers: event.passengers,
          flightNumber: event.flightNumber,
          tripType: event.tripType,
          status: "quoted",
        })
        .returning();

  const letter = await runBookingLetter({
    providerEventId,
    reservation: event,
    reservationRowId: row.id,
    breakdown,
  });

  return letter.summary;
};
