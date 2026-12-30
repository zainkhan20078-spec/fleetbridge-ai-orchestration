import { describe, expect, it } from "vitest";
import { unwrapEnvelope } from "@/lib/events/envelope";
import { UnsupportedEventError } from "@/lib/events/types";

const typed = (event_type: string) => unwrapEnvelope({ event_type, payload: {} }).eventType;

describe("event type", () => {
  it.each([
    "Reservation.Updated",
    "Invoice.Voided",
    "Quote.Expired",
    "Shift.Started",
  ])("rejects %s", (type) => {
    expect(() => typed(type)).toThrow(UnsupportedEventError);
  });

  it.each([
    ["quote_requested", "Quote.Requested"],
    ["Reservation.Created", "Reservation.Created"],
    ["invoice-past-due", "Invoice.PastDue"],
    ["shift.complete", "Shift.Completed"],
    ["Reservation.Canceled", "Reservation.Cancelled"],
    ["invoice_payment_received", "Invoice.Paid"],
  ])("accepts the alias %s", (raw, expected) => {
    expect(typed(raw)).toBe(expected);
  });
});

describe("event identity", () => {
  const zap = (id: string) => ({
    event: "quote_requested",
    id,
    zap_meta: { id: "zap-1" },
    data: { reservation_id: "RES-1" },
  });

  it("uses the Zapier envelope id from the documented example", () => {
    expect(unwrapEnvelope(zap("zap_123")).eventId).toBe("zap_123");
  });

  it("does not use zap_id, which names the Zap rather than the delivery", () => {
    const send = (n: number) =>
      unwrapEnvelope({ event: "quote_requested", zap_id: "Z1", data: { passenger_name: `P${n}` } }).eventId;
    expect(send(1)).not.toBe(send(2));
  });

  it("does not collide a quote and a reservation that share a reservation id", () => {
    const send = (event_type: string) =>
      unwrapEnvelope({ event_type, payload: { reservation_id: "RES-1", ID: "7" } }).eventId;
    expect(send("Quote.Requested")).not.toBe(send("Reservation.Created"));
  });

  it("does not treat the record id of a flat native body as a delivery id", () => {
    const flat = (fare: number) =>
      unwrapEnvelope({ event_type: "Reservation.Created", ID: "881", QuotedFare: fare }).eventId;
    expect(flat(100)).not.toBe(flat(200));
  });

  it("synthesizes a stable SHA-256 id so a redelivery is recognized", () => {
    const body = { event_type: "Quote.Requested", payload: { a: 1 } };
    expect(unwrapEnvelope(body).eventId).toMatch(/^synth-quote\.requested-[0-9a-f]{64}$/);
    expect(unwrapEnvelope(structuredClone(body)).eventId).toBe(unwrapEnvelope(body).eventId);
  });
});
