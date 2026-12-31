import { describe, expect, it } from "vitest";
import { calculateQuote, type QuoteInput } from "@/lib/bookings/pricing";
import { DEMO_SCENARIOS } from "@/lib/demo/scenarios";
import { unwrapEnvelope } from "@/lib/events/envelope";
import { normalizeEvent } from "@/lib/events/normalize";
import { RULES } from "../../helpers/fixtures";

const demo = (key: string) => {
  const envelope = unwrapEnvelope(DEMO_SCENARIOS.find((item) => item.key === key)!.build());
  return normalizeEvent(envelope.eventType, envelope.payload);
};

const priceTrip = (pickupLocation: string, dropoffLocation: string, extra: Partial<QuoteInput> = {}) =>
  calculateQuote(
    { pickupLocation, dropoffLocation, vehicleTypeRequested: "Sedan", tripType: "transfer", passengers: 2, ...extra },
    RULES,
  );

describe("demo data", () => {
  it("uses invoice customers and numbers that are not seeded or shared", () => {
    for (let run = 0; run < 20; run += 1) {
      const invoices = ["invoice-escalation", "invoice-monitor"].map(demo);
      const numbers = invoices.map((event) => (event.kind === "invoice" ? event.invoiceNumber : ""));
      expect(new Set(numbers).size).toBe(2);
      for (const event of invoices) {
        if (event.kind !== "invoice") throw new Error("not an invoice");
        expect(event.corporateName).not.toMatch(/Red Rock|Summit|Canyon Ridge/);
        expect(event.invoiceNumber).toMatch(/^PSS-2026-\d{4}$/);
        expect(["PSS-2026-0391", "PSS-2026-0422", "PSS-2026-0318"]).not.toContain(event.invoiceNumber);
      }
    }
  });

  it("books pickups on the quarter hour", () => {
    for (const key of ["quote-sedan", "quote-sprinter", "zapier-quote"]) {
      const event = demo(key);
      if (event.kind !== "quote") throw new Error("not a quote");
      expect(Date.parse(event.pickupDatetime) % (15 * 60 * 1000)).toBe(0);
    }
  });
});

describe("demo scenarios", () => {
  it.each(DEMO_SCENARIOS.filter((item) => item.module === "booking-letter").map((item) => item.key))("%s is priceable", (key) => {
    const envelope = unwrapEnvelope(DEMO_SCENARIOS.find((item) => item.key === key)!.build());
    const event = normalizeEvent(envelope.eventType, envelope.payload);
    if (event.kind !== "quote") throw new Error("not a quote");
    expect(priceTrip(event.pickupLocation.raw, event.dropoffLocation.raw).routeResolved).toBe(true);
  });

  it("lands DL1042 at Terminal 1", () => {
    const sedan = JSON.stringify(DEMO_SCENARIOS[0].build());
    expect(sedan).toContain("Terminal 1");
    expect(sedan).not.toContain("Terminal 3");
  });
});

describe("demo scenarios stay true to their descriptions", () => {
  const price = (key: string) => {
    const envelope = unwrapEnvelope(DEMO_SCENARIOS.find((item) => item.key === key)!.build());
    const event = normalizeEvent(envelope.eventType, envelope.payload);
    if (event.kind !== "quote") throw new Error("not a quote");
    return calculateQuote(
      {
        pickupLocation: event.pickupLocation.raw,
        dropoffLocation: event.dropoffLocation.raw,
        vehicleTypeRequested: event.vehicleTypeRequested,
        tripType: event.tripType,
        quotedFare: event.quotedFare,
        passengers: event.passengers,
      },
      RULES,
    );
  };

  it("sedan arrival reconciles with the dispatch fare", () => {
    expect(price("quote-sedan")).toMatchObject({ mode: "airport_flat", guardrail: "match" });
  });

  it("sprinter reservation gets the convention flat rate and matches", () => {
    expect(price("quote-sprinter")).toMatchObject({ mode: "convention_flat", guardrail: "match" });
  });

  it("zapier quote is flagged for variance", () => {
    const result = price("zapier-quote");
    expect(result.guardrail).toBe("review");
    expect(Math.abs(result.variancePct!)).toBeGreaterThan(5);
  });
});
