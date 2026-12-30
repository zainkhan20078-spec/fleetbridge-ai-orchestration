import { describe, expect, it, vi } from "vitest";
import { EventValidationError, UnsupportedEventError, normalizeEvent, unwrapEnvelope } from "@/lib/events";
vi.mock("@/db", () => ({ db: {} }));
import { nativeQuote, pastDue } from "../helpers/fixtures";

const typed = (event_type: string) => unwrapEnvelope({ event_type, payload: {} }).eventType;
const quoteOf = (payload: Record<string, unknown>) => {
  const event = normalizeEvent("Quote.Requested", nativeQuote(payload).payload);
  if (event.kind !== "quote") throw new Error("not a quote");
  return event;
};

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

describe("normalization", () => {
  it("does not give a Las Vegas address the LAS airport code", () => {
    const event = quoteOf({
      pickup_location: { line1: "3131 S Las Vegas Blvd", city: "Las Vegas" },
      dropoff_location: "100 Dallas Avenue, Las Vegas",
    });
    expect(event.pickupLocation.airportCode).toBeNull();
    expect(event.dropoffLocation.airportCode).toBeNull();
  });

  it("keeps a structured airport code visible in the rendered address", () => {
    const event = quoteOf({ pickup_location: { line1: "Arrivals level", airport_code: "LAS" } });
    expect(event.pickupLocation.raw).toContain("LAS");
  });

  it("reads a pickup time without an offset as Las Vegas local time", () => {
    expect(quoteOf({ pickup_datetime: "2027-01-05T15:00:00" }).pickupDatetime).toBe("2027-01-05T23:00:00.000Z");
    expect(quoteOf({ pickup_datetime: "2027-07-05 15:00" }).pickupDatetime).toBe("2027-07-05T22:00:00.000Z");
  });

  it("rejects a pickup date that has no time", () => {
    expect(() => quoteOf({ pickup_datetime: "2027-01-05" })).toThrow(EventValidationError);
  });

  it.each(["135-150", "$135 (est. 2 hr)", "TBD", "-5"])("rejects the fare %s", (quoted_fare) => {
    expect(() => quoteOf({ quoted_fare })).toThrow(EventValidationError);
  });

  it("accepts a formatted fare and treats a blank one as absent", () => {
    expect(quoteOf({ quoted_fare: "$1,234.50" }).quotedFare).toBe(1234.5);
    expect(quoteOf({ quoted_fare: "" }).quotedFare).toBeNull();
  });

  it("rejects an email list posing as one address", () => {
    expect(() =>
      normalizeEvent("Invoice.PastDue", pastDue("e", { billing_contact_email: "a,b@x.example" }).payload),
    ).toThrow(EventValidationError);
  });
});
