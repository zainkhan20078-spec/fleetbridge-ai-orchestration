import { describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ db: {} }));
import { fallbackQuoteDraft } from "@/lib/claude/fallbacks";
import { DEMO_SCENARIOS } from "@/lib/demo";
import { normalizeEvent, unwrapEnvelope } from "@/lib/events";
import { calculateQuote } from "@/lib/pricing";
import { CORPORATE_PRICING_XML, KNOWLEDGE_SEED, PRICING_SEED } from "@/lib/seed-data";
import { BRAND } from "@/lib/config";
import { nativeQuote, RULES } from "../helpers/fixtures";

const quoteFor = (payload: Record<string, unknown>) => {
  const event = normalizeEvent("Quote.Requested", nativeQuote(payload).payload);
  if (event.kind !== "quote") throw new Error("not a quote");
  const breakdown = calculateQuote(
    {
      pickupLocation: event.pickupLocation.raw,
      dropoffLocation: event.dropoffLocation.raw,
      vehicleTypeRequested: event.vehicleTypeRequested,
      tripType: event.tripType,
      quotedFare: event.quotedFare,
    },
    RULES,
  );
  return { breakdown, letter: fallbackQuoteDraft(event, breakdown) };
};

const demo = (key: string) => {
  const envelope = unwrapEnvelope(DEMO_SCENARIOS.find((item) => item.key === key)!.build());
  return normalizeEvent(envelope.eventType, envelope.payload);
};

describe("promises the software can keep", () => {
  it("never claims that flights are tracked", () => {
    expect(quoteFor({ flight_number: "WN2214" }).letter.body).toContain("Flight: WN2214\n");
    const text = [quoteFor({ flight_number: "WN2214" }).letter.body, ...KNOWLEDGE_SEED.map((doc) => doc.xmlContent)];
    expect(text.join("\n")).not.toMatch(/tracked live|recalculated automatically/i);
  });

  it("puts the phone number on its own signature line", () => {
    expect(quoteFor({}).letter.body.split("\n").at(-1)).toBe(BRAND.phone);
  });
});

describe("pricing knowledge matches the engine", () => {
  it("adds airport fee and fuel surcharge on top of the flat rate, as the document says", () => {
    const sedan = PRICING_SEED[0];
    const { breakdown } = quoteFor({});
    expect(breakdown.subtotal).toBe(
      Number(sedan.flatAirportRate) + Number(sedan.airportFee) + Number(sedan.fuelSurcharge),
    );
    expect(CORPORATE_PRICING_XML).toContain("Airport fee and fuel surcharge are added on top.");
    expect(CORPORATE_PRICING_XML).not.toMatch(/inclusive of|30-minute increments|only during published/);
  });

  it("prices a convention trip at 125% of the flat rate without an event window", () => {
    const { breakdown } = quoteFor({ pickup_location: "Bellagio", dropoff_location: "LVCC West Hall" });
    expect(breakdown.lines[0].amount).toBe(Number(PRICING_SEED[0].flatAirportRate) * 1.25);
    expect(CORPORATE_PRICING_XML).toContain("125% of the class airport flat rate. Event windows are not checked");
  });
});

it("explains a fare difference in plain words", () => {
  const { breakdown } = quoteFor({ quoted_fare: 1 });
  expect(breakdown.reviewReason).toBe(
    "Dispatch quoted $1.00, but the calculated fare is $135.60. Check which is right.",
  );
  expect(quoteFor({ quoted_fare: 1999 }).breakdown.reviewReason).toContain("Dispatch quoted $1,999.00, but");
});

it("names no calculated fare for a vehicle it has no rate for", () => {
  const { breakdown } = quoteFor({ vehicle_type_requested: "Party Bus", quoted_fare: 1 });
  expect(breakdown.reviewReasons.join(" ")).not.toContain("$");
  expect(breakdown.promptBlock).not.toContain("$");
});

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
