/**
 * The whole result of calculateQuote for each way it can price or refuse. Snapshots are JSON text,
 * so the order of keys is pinned too: /api/quote returns this object as it is.
 */
import { describe, expect, it } from "vitest";
import { calculateQuote, type QuoteInput } from "@/lib/bookings/pricing";
import { RULES } from "../../helpers/fixtures";

const AIRPORT = "Harry Reid International Airport, Terminal 1";

const trip = (extra: Partial<QuoteInput> = {}): QuoteInput => ({
  pickupLocation: AIRPORT,
  dropoffLocation: "Wynn Las Vegas",
  vehicleTypeRequested: "Sedan",
  tripType: "transfer",
  passengers: 2,
  quotedFare: 135.6,
  ...extra,
});

const zeroRates = RULES.map((rule) => ({
  ...rule,
  flatAirportRate: 0,
  airportFee: 0,
  fuelSurcharge: 0,
  gratuityPct: 0,
}));

const CASES: Array<[string, Partial<QuoteInput>]> = [
  ["airport flat rate with a measured distance", {}],
  ["airport flat rate towards the airport", { pickupLocation: "Summerlin", dropoffLocation: AIRPORT }],
  ["airport to the convention center, not measured", { dropoffLocation: "Las Vegas Convention Center" }],
  ["airport to airport", { dropoffLocation: "LAS" }],
  ["convention flat rate", { pickupLocation: "Bellagio", dropoffLocation: "LVCC West Hall", quotedFare: 149.55 }],
  ["convention flat rate by an expo, not measured", { pickupLocation: "Bellagio", dropoffLocation: "Sands Expo" }],
  ["mileage minimum within one area", { pickupLocation: "Bellagio", quotedFare: 64.2 }],
  ["hourly with hours stated", { tripType: "Hourly 5 hour", quotedFare: 577.2 }],
  ["hourly at the minimum", { tripType: "as-directed", quotedFare: null }],
  ["hourly between unknown addresses", { pickupLocation: "Pahrump", dropoffLocation: "9 Nowhere Rd", tripType: "hourly" }],
  ["one unknown address", { dropoffLocation: "Pahrump, NV" }],
  ["two unknown addresses", { pickupLocation: "9 Nowhere Rd", dropoffLocation: "Pahrump" }],
  ["two areas with no distance between them", { pickupLocation: "Summerlin", dropoffLocation: "Fremont Street" }],
  ["a vehicle matched only by guessing its class", { vehicleTypeRequested: "Armored vip_suv" }],
  ["a vehicle that falls back to the sedan", { vehicleTypeRequested: "Party <Bus>" }],
  ["more passengers than seats", { passengers: 9 }],
  ["an unknown vehicle and an unknown address", { vehicleTypeRequested: "Hovercraft", dropoffLocation: "Pahrump" }],
  ["no dispatch fare", { quotedFare: null }],
  ["a dispatch fare that is not a number", { quotedFare: Number.NaN }],
  ["a dispatch fare within 5 percent", { quotedFare: 140 }],
  ["a dispatch fare just over 5 percent high", { quotedFare: 142.39 }],
  ["a dispatch fare far below", { quotedFare: 1 }],
  ["reasons from the caller", { extraReasons: ["Check the trip.", "Check the guest."] }],
];

describe("calculateQuote", () => {
  it.each(CASES)("%s", (_, extra) => {
    expect(JSON.stringify(calculateQuote(trip(extra), RULES), null, 2)).toMatchSnapshot();
  });

  it.each<[string, Partial<QuoteInput>]>([
    ["with a dispatch fare", {}],
    ["without a dispatch fare", { quotedFare: null, extraReasons: ["Check the trip."] }],
  ])("no rates set up, %s", (_, extra) => {
    expect(JSON.stringify(calculateQuote(trip(extra), []), null, 2)).toMatchSnapshot();
  });

  it("a total of nothing has no percentage difference", () => {
    expect(JSON.stringify(calculateQuote(trip(), zeroRates), null, 2)).toMatchSnapshot();
  });
});
