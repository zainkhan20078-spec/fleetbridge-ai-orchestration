import { isLasAirport } from "@/lib/bookings/airport";
import type { QuoteBreakdown } from "@/lib/bookings/pricing";
import { BRAND } from "@/lib/config";
import type { NormalizedQuoteEvent } from "@/lib/events/types";
import { formatDay } from "@/lib/time";

export type QuoteEventType = NormalizedQuoteEvent["eventType"];

export const FLIGHT_REQUEST = "Kindly reply with your airline and flight number so that your chauffeur can meet you.";

export const VEHICLE_TO_CONFIRM = "Vehicle: to be confirmed by our dispatch office";

export const PENDING_RATE = "This rate is pending review by our dispatch office.";

/**
 * The one thing a letter says about meeting the chauffeur. The template and the prompt share it,
 * so a guest reads the same procedure whoever wrote the letter.
 */
export const arrivalSentence = (reservation: NormalizedQuoteEvent, breakdown: QuoteBreakdown): string => {
  if (!isLasAirport(reservation.pickupLocation.raw)) {
    return "Your chauffeur will stage at the pickup address fifteen minutes before the pickup time and will remain available by telephone.";
  }
  const small = reservation.passengers <= 3 && !reservation.corporateAccountId;
  // Corporate accounts and parties too large for a sedan are met inside, whichever vehicle dispatch chooses.
  if (!breakdown.vehicleConfirmed && small) return "We will write to you with the meeting point at the airport.";
  return small && breakdown.vehicleClass === "sedan"
    ? "Your chauffeur will meet you curbside at the outer curb of your arrival terminal between pillars. Should you prefer a baggage claim greeting, kindly reply to this message and we will arrange it."
    : `Your chauffeur will meet you at baggage claim holding a ${BRAND.name} tablet sign displaying your surname. Sixty complimentary minutes from wheels-down are included.`;
};

/** Who writes with a fare the letter does not state. */
export const withheldRate = (breakdown: QuoteBreakdown): string =>
  breakdown.vehicleConfirmed
    ? "Rate: our dispatch office will write to you with your fare."
    : "Rate: our dispatch office will confirm the appropriate vehicle and your fare.";

/** What the app itself found that a person has to settle. Only these mark a draft in amber. */
export const appProblems = (reservation: NormalizedQuoteEvent, breakdown: QuoteBreakdown): string[] => [
  ...(isLasAirport(reservation.pickupLocation.raw) && !reservation.flightNumber
    ? ["Flight number not supplied. Ask the passenger for it."]
    : []),
  ...breakdown.reviewReasons,
];

/** The model's own remarks, without repeats, kept apart from the app's problems. */
export const claudeNotes = (remarks: string[], problems: string[]): string[] => {
  const seen = new Set(problems.map((item) => item.toLowerCase()));
  return remarks
    .map((remark) => remark.trim())
    .filter((remark) => {
      const key = remark.toLowerCase();
      if (!remark || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 4);
};

export const quoteSubject = (eventType: QuoteEventType, quotable: boolean, pickup: Date): string => {
  const kind =
    eventType === "Reservation.Created" ? "Booking Request Received" : quotable ? "Your Quote" : "Your Inquiry";
  return `${kind}: Chauffeured Service, ${formatDay(pickup)}`;
};

/** The sentence that says what the letter is. Every draft must carry it word for word. */
export const letterStatus = (eventType: QuoteEventType, quotable: boolean): string => {
  if (eventType === "Reservation.Created") {
    return "We have received your booking request. It is not confirmed until our reservations team writes to you.";
  }
  return quotable
    ? "This is a quote; no booking has been made yet."
    : "No booking has been made yet.";
};
