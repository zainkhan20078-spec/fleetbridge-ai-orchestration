import { PRICING_SEED } from "@/lib/bookings/default-rates";
import { calculateQuote } from "@/lib/bookings/pricing";
import { normalizeRule } from "@/lib/bookings/rates";
import { normalizeEvent } from "@/lib/events/normalize";

export const RULES = PRICING_SEED.map(normalizeRule);

export const nativeQuote = (payload: Record<string, unknown> = {}) => ({
  event_type: "Quote.Requested",
  event_id: "evt-quote-1",
  payload: {
    passenger_name: "Mr. Marcus Whitcombe",
    passenger_email: "m.whitcombe@meridian.example",
    pickup_datetime: "2027-03-10T18:30:00Z",
    pickup_location: "Harry Reid International Airport, Terminal 3",
    dropoff_location: "Wynn Las Vegas, 3131 S Las Vegas Blvd",
    vehicle_type_requested: "Sedan",
    quoted_fare: 135.6,
    passengers: 2,
    ...payload,
  },
});

/** `nativeQuote` normalized and priced, as intake would do it. */
export const priceQuote = (
  payload: Record<string, unknown> = {},
  type: "Quote.Requested" | "Reservation.Created" = "Quote.Requested",
) => {
  const event = normalizeEvent(type, nativeQuote(payload).payload);
  if (event.kind !== "quote") throw new Error("not a quote");
  const breakdown = calculateQuote(
    {
      pickupLocation: event.pickupLocation.raw,
      dropoffLocation: event.dropoffLocation.raw,
      vehicleTypeRequested: event.vehicleTypeRequested,
      tripType: event.tripType,
      quotedFare: event.quotedFare,
      passengers: event.passengers,
    },
    RULES,
  );
  return { event, breakdown };
};

export const pastDue = (eventId: string, payload: Record<string, unknown> = {}) => ({
  event_type: "Invoice.PastDue",
  event_id: eventId,
  payload: {
    billing_contact_email: "ap@redrock.example",
    corporate_name: "Red Rock Gaming Group",
    invoice_number: "INV-900",
    invoice_id: "ext-900",
    balance_due: 8420.5,
    days_past_due: 47,
    ...payload,
  },
});
