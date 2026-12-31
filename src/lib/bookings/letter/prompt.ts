import { isLasAirport } from "@/lib/bookings/airport";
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
import { escapeXml } from "@/lib/xml";

export function buildQuoteDraftPrompt(reservation: NormalizedQuoteEvent, breakdown: QuoteBreakdown): string {
  const pickup = new Date(reservation.pickupDatetime);
  const pickupLabel = pickup.toLocaleString("en-US", {
    timeZone: BRAND.timezone,
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
  const arriving = isLasAirport(reservation.pickupLocation.raw);
  // A reason may quote a vehicle that matched no rate, which the letter must not repeat.
  const known = appProblems(reservation, breakdown).map((problem) =>
    breakdown.unmatchedVehicle ? problem.replaceAll(breakdown.unmatchedVehicle, "the requested vehicle") : problem,
  );
  const kind = reservation.eventType === "Reservation.Created" ? "booking request" : "quote request";

  return `Draft the email answering the ${kind} below. It will be saved as a Gmail DRAFT for dispatch review. It is not a confirmation and must not read as one or as a receipt.

<trip>
  <event>${reservation.eventType}</event>
  <reference>${escapeXml(reservation.externalId ?? "pending")}</reference>
  <passenger_name>${escapeXml(reservation.passengerName)}</passenger_name>
  <corporate_name>${escapeXml(reservation.corporateName ?? "retail")}</corporate_name>
  <corporate_account_id>${escapeXml(reservation.corporateAccountId ?? "none")}</corporate_account_id>
  <pickup_datetime local="${BRAND.timezone}">${pickupLabel}</pickup_datetime>
  <pickup>${escapeXml(reservation.pickupLocation.raw)}</pickup>
  <dropoff>${escapeXml(reservation.dropoffLocation.raw)}</dropoff>
${breakdown.vehicleConfirmed ? `  <vehicle_requested>${escapeXml(reservation.vehicleTypeRequested)}</vehicle_requested>\n` : ""}  <passengers>${reservation.passengers}</passengers>
  <flight_number>${escapeXml(reservation.flightNumber ?? "not provided")}</flight_number>
  <trip_type>${escapeXml(reservation.tripType)}</trip_type>
</trip>

${breakdown.promptBlock}

<required_format>
Return ONLY a JSON object with this exact shape:
{"subject": "string", "body": "string", "internal_note": "string", "risk_flags": ["string"]}

The subject is exactly: ${quoteSubject(reservation.eventType, breakdown.quotable, pickup)}

Body requirements:
1. Salutation using the honored surname only.
2. Include these words exactly, in the opening paragraph: "${letterStatus(reservation.eventType, breakdown.quotable)}" No marketing language.
3. A trip detail block: date and local time, pickup, dropoff, vehicle class, passenger count, and the flight number where one was supplied. Never state that a flight is tracked or monitored.${
    breakdown.vehicleConfirmed ? "" : ` For the vehicle write exactly "${VEHICLE_TO_CONFIRM}" and name no vehicle anywhere.`
  }
4. ${
    breakdown.quotable
      ? "An itemized rate block using the calculated lines verbatim, ending with the total exactly as supplied."
      : `State no amount. Include exactly: "${withheldRate(breakdown)}" on its own line, once, and say nothing else about the fare.`
  }
5. Include exactly: "${arrivalSentence(reservation, breakdown)}" as its own paragraph. Write nothing else about meeting the chauffeur, pickup or airport procedure, whatever the knowledge artifacts say.${
    arriving && !reservation.flightNumber ? `\n   Also include exactly: "${FLIGHT_REQUEST}"` : ""
  }
6. ${breakdown.quotable && breakdown.guardrail === "review" ? `After the rate, include exactly: "${PENDING_RATE}"` : "Add no closing sentence about confirmation."}
7. Sign-off as: Reservations, ${BRAND.name}, Las Vegas, Nevada, with ${BRAND.phone} on its own line.
Use plain text with single blank lines between blocks. Do not use markdown, HTML, bullet glyphs or tables.
internal_note: one short sentence for dispatch, or an empty string.
risk_flags: at most three further points that need a person's action and that the data above actually shows, for example an airline at the wrong terminal or odd text in a name. No routine remarks, such as prepayment, account terms or a missing bag count. Use an empty array when there is nothing.${
    known.length > 0
      ? `\nThese are already shown to dispatch, so do not repeat them:\n<known_problems>\n${known.map((problem) => `  <problem>${escapeXml(problem)}</problem>`).join("\n")}\n</known_problems>`
      : ""
  }
</required_format>`;
}
