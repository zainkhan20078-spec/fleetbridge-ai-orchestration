import { createHash } from "node:crypto";
import { isRecord, pickString } from "@/lib/events/payload";
import {
  type CanonicalEventType,
  EventValidationError,
  UnsupportedEventError,
  type WebhookTransport,
} from "@/lib/events/types";

const TYPE_ALIASES: Record<string, CanonicalEventType> = {
  reservationcreated: "Reservation.Created",
  reservationcreate: "Reservation.Created",
  newreservation: "Reservation.Created",
  quoterequested: "Quote.Requested",
  quoterequest: "Quote.Requested",
  newquote: "Quote.Requested",
  invoicepastdue: "Invoice.PastDue",
  invoicepastue: "Invoice.PastDue",
  pastdueinvoice: "Invoice.PastDue",
  shiftcompleted: "Shift.Completed",
  shiftcomplete: "Shift.Completed",
  reservationcancelled: "Reservation.Cancelled",
  reservationcanceled: "Reservation.Cancelled",
  reservationcancel: "Reservation.Cancelled",
  reservationcancellation: "Reservation.Cancelled",
  cancelledreservation: "Reservation.Cancelled",
  canceledreservation: "Reservation.Cancelled",
  cancelreservation: "Reservation.Cancelled",
  invoicepaid: "Invoice.Paid",
  paidinvoice: "Invoice.Paid",
  invoicepaymentreceived: "Invoice.Paid",
};

// Exact aliases only: a substring match would read "Reservation.Cancelled" as a reservation.
const canonicalType = (raw: string): CanonicalEventType => {
  const canonical = TYPE_ALIASES[raw.toLowerCase().replace(/[^a-z0-9]/g, "")];
  if (!canonical) throw new UnsupportedEventError(raw);
  return canonical;
};

export type WebhookEnvelope = {
  eventId: string;
  rawEventType: string;
  eventType: CanonicalEventType;
  transport: WebhookTransport;
  payload: Record<string, unknown>;
};

/**
 * Unwraps a native or Zapier-wrapped webhook.
 *
 * The event id is the idempotency key, so only ids that name a delivery qualify.
 * `zap_id`, `webhook_id` and record ids such as `reservation_id` are shared by
 * unrelated deliveries and would suppress them as duplicates. A generic `id`
 * counts only beside a nested payload in a Zapier envelope (the documented
 * `{ event, id, zap_meta, data }` form); in a flat body it is the record's id.
 * Without a delivery id, a digest of the body still recognizes a redelivery.
 */
export function unwrapEnvelope(body: unknown): WebhookEnvelope {
  if (!isRecord(body)) {
    throw new EventValidationError("Request body must be a JSON object.", [
      { path: "body", message: "Expected an object." },
    ]);
  }

  const rawType =
    pickString(body, ["event_type", "eventType", "event", "type", "event_name", "webhook_event"]) ??
    pickString(isRecord(body.payload) ? body.payload : {}, ["event_type", "eventType", "event", "type"]) ??
    pickString(isRecord(body.data) ? body.data : {}, ["event_type", "eventType", "event", "type"]);

  if (!rawType) {
    throw new EventValidationError(
      "Unable to determine the event type. Include `event_type` or `event` in the envelope.",
      [{ path: "event_type", message: "Required." }],
    );
  }

  const eventType = canonicalType(rawType);
  // Zapier is detected by its own envelope markers rather than by the presence
  // of `event_type`, which native Limo Anywhere payloads also include.
  const transport: WebhookTransport =
    isRecord(body.zap_meta) ||
    isRecord(body.zap) ||
    Boolean(pickString(body, ["zap_id", "hook_id", "zap_event"]))
      ? "zapier"
      : "native";

  const nested = [body.payload, body.data, body.record, body.object, body.body].find(isRecord);
  const payload = nested ?? body;

  const eventId =
    pickString(body, ["event_id", "delivery_id"]) ??
    (nested && transport === "zapier" ? pickString(body, ["id"]) : undefined) ??
    pickString(payload, ["event_id", "delivery_id"]) ??
    `synth-${eventType.toLowerCase()}-${digest(body)}`;

  return { eventId, rawEventType: rawType, eventType, transport, payload };
}

/** `zap_meta` is left out because its attempt counter changes on every retry. */
const digest = (body: Record<string, unknown>): string =>
  createHash("sha256")
    .update(JSON.stringify({ ...body, zap_meta: undefined }))
    .digest("hex");
