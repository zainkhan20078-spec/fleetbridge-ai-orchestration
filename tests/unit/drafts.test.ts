import { describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ db: {} }));
import { fallbackArDraft, fallbackDispatchAudit, fallbackQuoteDraft, honoredSurname } from "@/lib/claude/fallbacks";
import { arDraftSchema, buildDailyAuditPrompt, quoteDraftSchema, type DispatchBatch } from "@/lib/claude/prompts";
import { normalizeEvent } from "@/lib/events";
import { calculateQuote } from "@/lib/pricing";
import { nativeQuote, RULES } from "../helpers/fixtures";

const scenario = (payload: Record<string, unknown> = {}) => {
  const event = normalizeEvent("Quote.Requested", nativeQuote(payload).payload);
  if (event.kind !== "quote") throw new Error("not a quote");
  const breakdown = calculateQuote(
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
  return { event, breakdown, letter: fallbackQuoteDraft(event, breakdown) };
};

describe("guest letters", () => {
  it("does not promise a baggage claim greeting on a departure", () => {
    const { letter } = scenario({
      pickup_location: "Bellagio",
      dropoff_location: "Harry Reid International Airport, Terminal 1",
      vehicle_type_requested: "VIP SUV",
    });
    expect(letter.body).not.toMatch(/baggage claim|arrival terminal/);
  });

  it("greets a corporate sedan arrival inside the terminal, as the airport procedure requires", () => {
    expect(scenario({ corporate_account_id: "CORP-1" }).letter.body).toContain("baggage claim");
  });

  it("states no amount when the vehicle has no rate", () => {
    const { letter } = scenario({ vehicle_type_requested: "Party Bus" });
    expect(letter.body).not.toContain("$");
    expect(letter.body).toContain("Vehicle: to be confirmed by our dispatch office");
  });

  it("does not invent a form of address", () => {
    expect(honoredSurname("Wei Zhang")).toBe("Wei Zhang");
    expect(honoredSurname("Mr. John Smith Jr.")).toBe("Mr. Smith");
  });
});

describe("model drafts", () => {
  const draft = (body: string) => ({ subject: "Confirmation", body: body.padEnd(60, ".") });

  it("accepts the deterministic letter and rejects any other amount or a missing total", () => {
    const { breakdown, letter } = scenario();
    const schema = quoteDraftSchema(breakdown, "Quote.Requested");
    expect(breakdown.guardrail).toBe("match");
    expect(schema.safeParse(letter).success).toBe(true);
    expect(schema.safeParse(draft(`Total: $${breakdown.total - 10}`)).success).toBe(false);
    expect(schema.safeParse(draft("Your rate will follow")).success).toBe(false);
  });

  it("rejects a reminder with a wrong balance or level", () => {
    const input = {
      corporateName: "Acme",
      billingContactEmail: "ap@acme.example",
      invoiceNumber: "I-1",
      balanceDue: 8420.5,
      daysPastDue: 47,
      dueDate: "2026-11-01T00:00:00.000Z",
    };
    const good = fallbackArDraft(input);
    expect(arDraftSchema(input).safeParse(good).success).toBe(true);
    expect(arDraftSchema(input).safeParse({ ...good, body: good.body.replace("8,420.50", "8,240.50") }).success).toBe(false);
    expect(arDraftSchema(input).safeParse({ ...good, escalation_level: "final" }).success).toBe(false);
  });
});

describe("daily audit", () => {
  const batch: DispatchBatch = {
    windowStart: "2027-01-01T00:00:00.000Z",
    windowEnd: "2027-01-02T00:00:00.000Z",
    inquiries: [],
    phone_transcripts: [],
    shifts: [],
    totals: { total_trips: 400, revenue: 91000, inquiries: 0, average_response_seconds: 0 },
    operational_context: { quotes_processed: 0, drafts_created: 0, ar_escalations: 0, failed_events: 0 },
  };

  it("reports the computed totals, not sums of the capped lists", () => {
    expect(fallbackDispatchAudit(batch).kpis).toMatchObject({ total_trips: 400, revenue_estimate: 91000 });
    expect(buildDailyAuditPrompt(batch)).toContain("<total_trips>400</total_trips>");
  });

  it("does not grade response time when nothing came in", () => {
    expect(fallbackDispatchAudit(batch).response_time.grade).toBe("Not graded");
  });
});
