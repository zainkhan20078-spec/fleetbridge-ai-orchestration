import { isLasAirport } from "@/lib/bookings/airport";
import type { LetterDraft } from "@/lib/bookings/letter/schema";
import {
  appProblems,
  arrivalSentence,
  FLIGHT_REQUEST,
  letterStatus,
  PENDING_RATE,
  quoteSubject,
  VEHICLE_TO_CONFIRM,
  withheldRate,
} from "@/lib/bookings/letter/wording";
import type { QuoteBreakdown } from "@/lib/bookings/pricing";
import { BRAND } from "@/lib/config";
import type { NormalizedQuoteEvent } from "@/lib/events/types";
import { formatUsd } from "@/lib/money";

const HONORIFICS = /^(mr|mrs|ms|dr|mx|sir|madam)\.?\s+/i;

const SUFFIXES = /,?\s+(jr|sr|ii|iii|iv|md|phd|esq)\.?$/i;

/** Without an honorific the full name is used: guessing a title or a surname order offends guests. */
export function honoredSurname(fullName: string): string {
  const trimmed = fullName.trim().replace(SUFFIXES, "");
  const parts = trimmed.split(/\s+/);
  return HONORIFICS.test(trimmed) ? `${parts[0]} ${parts[parts.length - 1]}` : trimmed;
}

const formatPickup = (iso: string): string =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: BRAND.timezone,
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });

/** Information for the reviewer that is not a problem with the letter. */
export const draftNotes = (reservation: NormalizedQuoteEvent, breakdown: QuoteBreakdown): string[] => [
  ...(reservation.corporateAccountId ? [`Corporate account ${reservation.corporateAccountId} terms apply.`] : []),
  ...(!breakdown.quotable && breakdown.dispatchFare !== null
    ? [`Dispatch quoted ${formatUsd(breakdown.dispatchFare)}. This letter states no fare.`]
    : []),
];

export function templateLetter(
  reservation: NormalizedQuoteEvent,
  breakdown: QuoteBreakdown,
): LetterDraft {
  const arriving = isLasAirport(reservation.pickupLocation.raw);
  const rateBlock = breakdown.quotable
    ? `Rate, itemized:
${breakdown.lines.map((line) => `${line.label}: ${formatUsd(line.amount)}`).join("\n")}

Total: ${formatUsd(breakdown.total)} USD, inclusive of gratuity.`
    : withheldRate(breakdown);

  const status = letterStatus(reservation.eventType, breakdown.quotable);
  const opening =
    reservation.eventType === "Reservation.Created"
      ? `${status} The requested service is below.`
      : `Thank you for your inquiry. ${status} ${BRAND.name} is pleased to assist with the following chauffeured service.`;

  const body = `Dear ${honoredSurname(reservation.passengerName)},

${opening}

${formatPickup(reservation.pickupDatetime)}
Pickup: ${reservation.pickupLocation.raw}
Destination: ${reservation.dropoffLocation.raw}
${breakdown.vehicleConfirmed ? `Vehicle: ${breakdown.vehicleName}` : VEHICLE_TO_CONFIRM}
Passengers: ${reservation.passengers}${reservation.flightNumber ? `\nFlight: ${reservation.flightNumber}` : ""}

${rateBlock}${breakdown.quotable && breakdown.guardrail === "review" ? `\n\n${PENDING_RATE}` : ""}

${arrivalSentence(reservation, breakdown)}${arriving && !reservation.flightNumber ? `\n\n${FLIGHT_REQUEST}` : ""}

Respectfully,
Reservations
${BRAND.name}, Las Vegas, Nevada
${BRAND.phone}`;

  const riskFlags = appProblems(reservation, breakdown);
  const noted = [...riskFlags, ...draftNotes(reservation, breakdown)];

  return {
    subject: quoteSubject(reservation.eventType, breakdown.quotable, new Date(reservation.pickupDatetime)),
    body,
    internal_note:
      noted.length > 0
        ? noted.join(" ")
        : "All trip fields present. Dispatch's fare matches the calculated fare.",
    risk_flags: riskFlags,
  };
}
