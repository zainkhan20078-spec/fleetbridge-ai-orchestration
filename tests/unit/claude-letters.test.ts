import { describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ db: {} }));
import { fallbackArDraft, fallbackQuoteDraft } from "@/lib/claude/fallbacks";
import { buildArEscalationPrompt, buildQuoteDraftPrompt, quoteDraftSchema } from "@/lib/claude/prompts";
import { normalizeEvent } from "@/lib/events";
import { calculateQuote } from "@/lib/pricing";
import { nativeQuote, pastDue, RULES } from "../helpers/fixtures";

describe("invoice due date", () => {
  const printed = (due_date: string) => {
    const event = normalizeEvent("Invoice.PastDue", pastDue("evt-due", { due_date }).payload);
    if (event.kind !== "invoice") throw new Error("not an invoice");
    expect(event.daysPastDue).toBe(47);
    // As module B passes it on from the stored row.
    const input = { ...event, dueDate: event.dueDate };
    return [
      fallbackArDraft(input).body.match(/Original due date: (.*)/)![1],
      buildArEscalationPrompt(input).match(/<original_due_date>(.*)</)![1],
    ];
  };

  it.each([
    "2026-11-08T00:00:00Z",
    "2026-11-08T00:00:00.000+00:00",
    "2026-11-08",
    "2026-11-08T00:00:00",
  ])("prints %s as that calendar day", (value) => {
    expect(printed(value)).toEqual(["Nov 8, 2026", "Nov 8, 2026"]);
  });

  it.each([
    ["2026-11-08T03:00:00Z", "Nov 7, 2026"],
    ["2026-11-08T23:30:00-08:00", "Nov 8, 2026"],
    ["2026-11-08T00:00:00+09:00", "Nov 7, 2026"],
  ])("keeps the Las Vegas day for %s", (value, day) => {
    expect(printed(value)).toEqual([day, day]);
  });
});

describe("a letter with the fare withheld", () => {
  const FARE = "Rate: our dispatch office will write to you with your fare.";
  const BOTH = "Rate: our dispatch office will confirm the appropriate vehicle and your fare.";
  const letter = (type: "Quote.Requested" | "Reservation.Created", payload: Record<string, unknown>) => {
    const event = normalizeEvent(type, nativeQuote(payload).payload);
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
    expect(breakdown.quotable).toBe(false);
    const template = fallbackQuoteDraft(event, breakdown);
    const problems = (body: string) =>
      quoteDraftSchema(breakdown, type, event)
        .safeParse({ ...template, body })
        .error?.issues.map((issue) => issue.message) ?? [];
    return { prompt: buildQuoteDraftPrompt(event, breakdown), body: template.body, problems };
  };

  const away = { dropoff_location: "1 World Way, Los Angeles, CA 90045" };

  it.each([
    ["Reservation.Created", away, FARE],
    ["Quote.Requested", away, FARE],
    ["Reservation.Created", { vehicle_type_requested: "Hovercraft" }, BOTH],
    ["Quote.Requested", { passengers: 5 }, BOTH],
  ] as const)("says who writes with the fare, once: %s %o", (type, payload, sentence) => {
    const { prompt, body, problems } = letter(type, payload);
    expect(prompt).toContain(`Include exactly: "${sentence}"`);
    expect(body).toContain(sentence);
    expect(body.match(/fare/gi)).toHaveLength(1);
    expect(problems(body)).toEqual([]);
    expect(problems(body.replace(sentence, ""))).toContain("Draft does not say who will write with the fare.");
  });
});

describe("departure wording", () => {
  it("does not call an unbooked pickup reserved, in template or prompt", () => {
    const event = normalizeEvent("Quote.Requested", nativeQuote({ pickup_location: "Wynn", dropoff_location: "Bellagio" }).payload);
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
    for (const text of [fallbackQuoteDraft(event, breakdown).body, buildQuoteDraftPrompt(event, breakdown)]) {
      expect(text).toContain("fifteen minutes before the pickup time");
      expect(text).not.toContain("reserved time");
    }
  });
});
