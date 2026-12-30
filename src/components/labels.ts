const EVENT_LABELS: Record<string, string> = {
  "Quote.Requested": "Quote requested",
  "Reservation.Created": "Reservation created",
  "Invoice.PastDue": "Invoice past due",
  "Shift.Completed": "Shift completed",
};

export const eventLabel = (type: string): string => EVENT_LABELS[type] ?? type;

export const WORKFLOW_NAMES: Record<string, string> = {
  A: "Booking confirmations",
  B: "Invoice reminders",
  C: "Daily audit",
};

export const workflowName = (module: string): string => WORKFLOW_NAMES[module] ?? module;

const OUTCOMES: Record<string, string> = {
  "module-a": "Confirmation drafted",
  "module-b": "Reminder drafted",
  "ar-monitor": "Tracked",
  "shift-ingest": "Saved for audit",
};

export const eventOutcome = (event: { status: string; routing: string }): string =>
  OUTCOMES[event.routing] ??
  (event.status === "failed" ? "Not processed" : event.status === "received" ? "In progress" : "No action");

/** The person or company an event is about, when the payload was readable. */
export function eventSubject(event: { normalized: unknown }): string {
  const data = (event.normalized ?? {}) as Record<string, unknown>;
  const name = data.passengerName ?? data.corporateName ?? data.driverName ?? data.driverId;
  return typeof name === "string" ? name : "Not read";
}

export const SIGNATURES: Record<string, string> = {
  verified: "Signature verified",
  unverified: "Signature not checked",
  simulated: "Simulated, so no signature",
  invalid: "Signature invalid",
};

export const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;
