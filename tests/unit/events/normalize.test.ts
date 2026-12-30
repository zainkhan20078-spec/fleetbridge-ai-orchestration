import { describe, expect, it } from "vitest";
import { normalizeEvent } from "@/lib/events/normalize";
import { EventValidationError } from "@/lib/events/types";
import { nativeQuote, pastDue } from "../../helpers/fixtures";

const quoteOf = (payload: Record<string, unknown>) => {
  const event = normalizeEvent("Quote.Requested", nativeQuote(payload).payload);
  if (event.kind !== "quote") throw new Error("not a quote");
  return event;
};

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
