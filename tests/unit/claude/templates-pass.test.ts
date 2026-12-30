import { describe, expect, it } from "vitest";
import { quoteDraftSchema } from "@/lib/bookings/letter/schema";
import { templateLetter } from "@/lib/bookings/letter/template";
import { DEMO_SCENARIOS } from "@/lib/demo/scenarios";
import { unwrapEnvelope } from "@/lib/events/envelope";
import { reminderDraftSchema } from "@/lib/invoices/reminder/schema";
import { templateReminder } from "@/lib/invoices/reminder/template";
import { priceQuote } from "../../helpers/fixtures";

// The amount check reads every draft, so the app's own letters must never look like a false alarm to it.
describe("the templates pass the checks a Claude draft must pass", () => {
  const payloads = DEMO_SCENARIOS.filter((item) => item.module === "booking-letter").map(
    (item) => [item.key, unwrapEnvelope(item.build()).payload] as const,
  );
  const variations: Array<[string, Record<string, unknown>]> = [
    ["a matching fare", {}],
    ["a fare to review", { quoted_fare: 1198.5 }],
    ["a withheld fare", { dropoff_location: "1 World Way, Los Angeles, CA 90045" }],
    ["an unknown vehicle", { vehicle_type_requested: "Party Bus" }],
    ["a venue with Dollar in its name", { dropoff_location: "Dollar Loan Center, 200 S Green Valley Pkwy, Henderson" }],
    ...payloads.map(([key, payload]): [string, Record<string, unknown>] => [key, payload]),
  ];

  it.each(variations)("booking letter, %s", (_, payload) => {
    for (const type of ["Quote.Requested", "Reservation.Created"] as const) {
      const { event, breakdown } = priceQuote(payload, type);
      const letter = templateLetter(event, breakdown);
      expect(quoteDraftSchema(breakdown, type, event).safeParse(letter).error?.issues ?? []).toEqual([]);
    }
  });

  it.each([31, 47, 60, 83, 3650])("reminder at %i days", (daysPastDue) => {
    for (const paymentInstructions of [null, "Wire to A&B Bank; add $25.00 or 25 USD for international wires."]) {
      const facts = {
        corporateName: "Acme & Co",
        billingContactEmail: "ap@acme.example",
        invoiceNumber: "PSS-2026-0391",
        balanceDue: 8420.5,
        daysPastDue,
        dueDate: "2026-11-01T00:00:00.000Z",
        paymentInstructions,
      };
      expect(reminderDraftSchema(facts).safeParse(templateReminder(facts)).error?.issues ?? []).toEqual([]);
    }
  });
});
