/**
 * Deterministic fallback composers.
 *
 * These run when the Anthropic API is not configured, or when a live call fails
 * after exhausting exponential-backoff retries. They are intentionally high
 * quality: the operational pipeline must still produce reviewable drafts, and
 * every degraded artefact is labelled `mode: simulated|degraded` in the console.
 */
import { isLasAirport } from "@/lib/airport";
import {
  FLIGHT_REQUEST,
  PENDING_RATE,
  VEHICLE_TO_CONFIRM,
  arEscalationLevel,
  letterStatus,
  paymentLine,
  quoteSubject,
} from "@/lib/claude/prompts";
import { BRAND } from "@/lib/config";
import type { NormalizedQuoteEvent } from "@/lib/events";
import { formatUsd, type QuoteBreakdown } from "@/lib/pricing";
import { formatDay, parseDispatchDate } from "@/lib/time";
import type {
  ArEscalationDraft,
  ArPromptInput,
  DispatchAuditOutput,
  DispatchBatch,
  EmailDraft,
} from "@/lib/claude/prompts";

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

export function fallbackQuoteDraft(
  reservation: NormalizedQuoteEvent,
  breakdown: QuoteBreakdown,
): EmailDraft {
  // Meet-and-greet language only applies when the guest is arriving, not departing.
  const arriving = isLasAirport(reservation.pickupLocation.raw);
  const curbside =
    breakdown.vehicleClass === "sedan" && reservation.passengers <= 3 && !reservation.corporateAccountId;

  const arrivalParagraph = !arriving
    ? "Your chauffeur will stage at the pickup address fifteen minutes before the reserved time and will remain available by telephone."
    : curbside
      ? "Your chauffeur will meet you curbside at the outer curb of your arrival terminal between pillars. Should you prefer a baggage claim greeting, kindly reply to this message and we will arrange it."
      : `Your chauffeur will meet you at baggage claim holding a ${BRAND.name} tablet sign displaying your surname. Sixty complimentary minutes from wheels-down are included.`;

  const rateBlock = breakdown.quotable
    ? `Rate, itemized:
${breakdown.lines.map((line) => `${line.label}: ${formatUsd(line.amount)}`).join("\n")}

Total: ${formatUsd(breakdown.total)} USD, inclusive of gratuity.`
    : breakdown.vehicleConfirmed
      ? "Rate: our dispatch office will write to you with your fare."
      : "Rate: our dispatch office will confirm the appropriate vehicle and your fare.";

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

${arrivalParagraph}${arriving && !reservation.flightNumber ? `\n\n${FLIGHT_REQUEST}` : ""}

Respectfully,
Reservations
${BRAND.name}, Las Vegas, Nevada
${BRAND.phone}`;

  const riskFlags = [
    ...(arriving && !reservation.flightNumber ? ["Flight number not supplied. Ask the passenger for it."] : []),
    ...breakdown.reviewReasons,
  ];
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

export function fallbackArDraft(input: ArPromptInput): ArEscalationDraft {
  const level = arEscalationLevel(input.daysPastDue);

  const opening =
    level === "courtesy"
      ? "We write to bring a past-due balance to your attention, as we suspect it may simply be awaiting processing."
      : level === "firm"
        ? "Our records indicate that the balance below remains outstanding, and we respectfully request a confirmed remittance date."
        : "Despite earlier notices, the balance below remains outstanding. We must now request immediate remittance to keep the account in its current standing.";

  const action =
    level === "courtesy"
      ? "Kindly arrange remittance at your earliest convenience and advise us once payment has been issued."
      : level === "firm"
        ? "Kindly confirm a remittance date within five business days."
        : "Kindly remit the full balance within five business days. Absent remittance, the account will be placed on prepayment terms and we will request a call with your account executive.";

  const payment = input.paymentInstructions
    ? `${paymentLine(input)}

For remittance confirmation or a copy of the invoice, kindly contact Accounts Receivable at ${BRAND.phone} or reply to this message.`
    : paymentLine(input);

  const body = `Dear Accounts Payable, ${input.corporateName},

${opening}

We value working with ${input.corporateName}.

Invoice: ${input.invoiceNumber}${input.dueDate ? `\nOriginal due date: ${formatDay(parseDispatchDate(input.dueDate))}` : ""}
Days past due: ${input.daysPastDue}
Balance due: ${formatUsd(input.balanceDue)} USD

${action}

${payment}

Respectfully,
Accounts Receivable
${BRAND.name}, Las Vegas, Nevada
${BRAND.phone}`;

  return {
    subject: `Outstanding Balance: Invoice ${input.invoiceNumber} (${input.daysPastDue} Days Past Due)`,
    body,
    escalation_level: level,
    recommended_actions:
      level === "final"
        ? ["Hold new reservations pending remittance", "Schedule account executive call", "Prepare prepayment terms letter"]
        : level === "firm"
          ? ["Obtain written remittance date", "Verify invoice receipt with AP"]
          : ["Confirm invoice was received", "Offer a duplicate copy of the invoice"],
    internal_note: `${input.daysPastDue} days past due, ${formatUsd(input.balanceDue)} outstanding.`,
  };
}

export function fallbackDispatchAudit(batch: DispatchBatch): DispatchAuditOutput {
  const { totals } = batch;
  const communications = [...batch.inquiries, ...batch.phone_transcripts];
  const slow = communications.filter((item) => item.response_time_seconds > 900);
  const incidentShifts = batch.shifts.filter((shift) => shift.incident_flags.length > 0);
  const failed = batch.operational_context.failed_events;
  const anomalies: DispatchAuditOutput["anomalies"] = [];

  for (const shift of incidentShifts) {
    anomalies.push({
      severity: "elevated",
      category: "Chauffeur incident",
      detail: `${shift.driver_name ?? shift.driver_id}: ${shift.incident_flags.join("; ")}`,
      recommended_action: "Confirm the incident report is filed and the guest has been contacted.",
    });
  }
  for (const item of slow) {
    anomalies.push({
      severity: item.response_time_seconds > 1800 ? "critical" : "watch",
      category: "Response latency",
      detail: `${item.customer_name} waited ${Math.round(item.response_time_seconds / 60)} minutes for a reply.`,
      recommended_action: "Review first-response ownership for this period.",
    });
  }
  const invalid = batch.operational_context.invalid_events ?? 0;
  if (invalid > 0) {
    anomalies.push({
      severity: "critical",
      category: "Automation failure",
      detail: `${invalid} event(s) had missing or wrong data and were not processed.`,
      recommended_action: "Correct each one in dispatch and send a new event. Replaying it would fail the same way.",
    });
  }
  if (failed > invalid) {
    anomalies.push({
      severity: "critical",
      category: "Automation failure",
      detail: `${failed - invalid} webhook event(s) failed processing in the audit window.`,
      recommended_action: "Replay the failed events from the console and check the stored error.",
    });
  }

  // This composer cannot read message wording, so it says so instead of claiming to have.
  const toneScore = slow.length === 0 && incidentShifts.length === 0 ? 4.8 : slow.length > 1 ? 4.2 : 4.5;
  const seconds = totals.average_response_seconds;
  const minutes = Math.round(seconds / 60);
  const responseGrade =
    totals.inquiries === 0 ? "Not graded" : seconds < 300 ? "5 stars" : seconds < 900 ? "4 stars" : seconds < 1800 ? "3 stars" : "2 stars";

  return {
    tone: {
      score: toneScore,
      grade: "Heuristic",
      rationale: "Estimated from reply latency and incident counts only. Message wording was not reviewed.",
    },
    response_time: {
      grade: responseGrade,
      average_seconds: seconds,
      rationale: `Average first response of ${minutes} minutes across ${totals.inquiries} inbound communications.`,
    },
    anomalies,
    kpis: {
      total_trips: totals.total_trips,
      revenue_estimate: totals.revenue,
      inquiries: totals.inquiries,
      drafts_created: batch.operational_context.drafts_created,
    },
    executive_summary: `The window closed with ${totals.total_trips} completed trips and ${formatUsd(totals.revenue)} in reported revenue. Inbound communications: ${totals.inquiries}, with an average first response of ${minutes} minutes. Replies over fifteen minutes: ${slow.length}. Quotes processed: ${batch.operational_context.quotes_processed}; Gmail drafts prepared: ${batch.operational_context.drafts_created}; reminders drafted: ${batch.operational_context.ar_escalations}.`,
    recommendations: [
      ...incidentShifts.map(
        (shift) => `Follow up: ${shift.driver_name ?? shift.driver_id}, ${shift.incident_flags.join("; ").replace(/\.$/, "")}.`,
      ),
      ...(invalid > 0 ? ["Correct the rejected events in dispatch and send new ones."] : []),
      ...(failed > invalid ? ["Replay the failed events from the console and check the stored error."] : []),
      ...(slow.length > 0 ? ["Review the replies that exceeded fifteen minutes."] : []),
    ],
    overall_score: Math.round(((toneScore + (seconds < 900 ? 4.6 : 3.4)) / 2) * 10) / 10,
  };
}
