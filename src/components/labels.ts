import { ROUTING } from "@/lib/events/types";
import { WORKFLOW } from "@/lib/workflows/names";

const EVENT_LABELS: Record<string, string> = {
  "Quote.Requested": "Quote requested",
  "Reservation.Created": "Reservation created",
  "Invoice.PastDue": "Invoice past due",
  "Shift.Completed": "Shift completed",
  "Reservation.Cancelled": "Booking cancelled",
  "Invoice.Paid": "Invoice paid",
};

export const eventLabel = (type: string): string => EVENT_LABELS[type] ?? type;

const WORKFLOW_LABELS: Record<string, string> = {
  [WORKFLOW.bookingLetter]: "Booking letters",
  [WORKFLOW.invoiceReminder]: "Invoice reminders",
  [WORKFLOW.dailyAudit]: "Daily audit",
};

export const workflowName = (module: string): string => WORKFLOW_LABELS[module] ?? module;

const OUTCOMES: Record<string, string> = {
  [ROUTING.bookingLetter]: "Letter drafted",
  [ROUTING.invoiceReminder]: "Reminder drafted",
  [ROUTING.reminderNotDue]: "Tracked",
  [ROUTING.shiftSaved]: "Saved for audit",
  [ROUTING.bookingCancelled]: "Booking cancelled",
  [ROUTING.invoicePaid]: "Invoice marked paid",
  [ROUTING.partPayment]: "Part payment recorded",
};

export const FOLLOW_UPS = { cancelled: "Trip cancelled", paid: "Invoice paid", changed: "Balance changed" } as const;

export function eventOutcome(event: { status: string; routing: string; eventType: string }): string {
  if (event.routing === ROUTING.noMatch) {
    return event.eventType === "Reservation.Cancelled" ? "No booking found" : "No invoice found";
  }
  return (
    OUTCOMES[event.routing] ??
    (event.status === "failed" ? "Not processed" : event.status === "received" ? "In progress" : "No action")
  );
}

type Fields = Record<string, unknown>;

const NAME_KEYS = [
  "passengername",
  "customername",
  "passenger",
  "corporatename",
  "companyname",
  "accountname",
  "drivername",
  "driverid",
];

/** A payload that failed validation has no normalized data, so the name is read as dispatch sent it. */
function rawName(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null) return null;
  const body = payload as Fields;
  const nested = [body.payload, body.data, body.record, body.object, body.body].find(
    (value) => typeof value === "object" && value !== null,
  );
  const fields = new Map(
    Object.entries((nested ?? body) as Fields).map(([key, value]) => [key.toLowerCase().replace(/[^a-z0-9]/g, ""), value]),
  );
  const name = NAME_KEYS.map((key) => fields.get(key)).find((value) => typeof value === "string" && value.trim() !== "");
  return typeof name === "string" ? name.trim() : null;
}

/** The person or company an event is about, when the payload was readable. */
export function eventSubject(event: { normalized: unknown; payload: unknown }): string {
  const data = (event.normalized ?? {}) as Fields;
  const name =
    data.passengerName ?? data.corporateName ?? data.driverName ?? data.driverId ?? data.invoiceNumber ?? data.externalId;
  return typeof name === "string" ? name : (rawName(event.payload) ?? "Not read");
}

export const SIGNATURES: Record<string, string> = {
  verified: "Signature verified",
  unverified: "Signature not checked",
  simulated: "Simulated, so no signature",
  invalid: "Signature invalid",
};

export const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;
