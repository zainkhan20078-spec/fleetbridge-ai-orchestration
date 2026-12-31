import { describe, expect, it } from "vitest";
import { isLasAirport } from "@/lib/bookings/airport";
import { calculateQuote, type QuoteInput } from "@/lib/bookings/pricing";
import { unwrapEnvelope } from "@/lib/events/envelope";
import { normalizeEvent } from "@/lib/events/normalize";
import { RULES } from "../../helpers/fixtures";

const AIRPORT = "Harry Reid International Airport, Terminal 1";

const priceTrip = (pickupLocation: string, dropoffLocation: string, extra: Partial<QuoteInput> = {}) =>
  calculateQuote(
    { pickupLocation, dropoffLocation, vehicleTypeRequested: "Sedan", tripType: "transfer", passengers: 2, ...extra },
    RULES,
  );

const expectWithheld = (result: ReturnType<typeof priceTrip>) => {
  expect(result).toMatchObject({ quotable: false, guardrail: "review", vehicleConfirmed: true, total: 0, lines: [] });
  expect(result.promptBlock).not.toContain("$");
  expect(result.promptBlock).toContain("Executive Sedan");
};

const transfer = (input: Partial<QuoteInput>) =>
  calculateQuote(
    {
      pickupLocation: "Bellagio Hotel",
      dropoffLocation: "Harry Reid International Airport, Terminal 1",
      vehicleTypeRequested: "Sedan",
      tripType: "transfer",
      passengers: 2,
      ...input,
    },
    RULES,
  );

const hasAirportFee = (breakdown: ReturnType<typeof transfer>) =>
  breakdown.lines.some((line) => line.label === "LAS airport fee");

describe("places the console does not know", () => {
  it.each([
    ["Bellagio", "Union Station, Los Angeles, CA", "Union Station, Los Angeles, CA"],
    ["Aria", "1450 Desert Bloom Rd, Pahrump, NV", "1450 Desert Bloom Rd, Pahrump, NV"],
    [AIRPORT, "Pahrump", "Pahrump"],
    [AIRPORT, "900 Wilshire Blvd, Los Angeles, California", "900 Wilshire Blvd, Los Angeles, California"],
    ["Wynn", "Golden Nugget, Laughlin, NV", "Golden Nugget, Laughlin, NV"],
    ["Wynn", "Mesquite, NV 89027", "Mesquite, NV 89027"],
    ["Wynn", "Downtown Reno", "Downtown Reno"],
    ["Wynn", "Primm Valley Resort, Primm", "Primm Valley Resort, Primm"],
    ["Wynn", "1 Main St, Jean, NV", "1 Main St, Jean, NV"],
    ["Wynn", "Boulder City", "Boulder City"],
    ["Wynn", "Carson City, NV", "Carson City, NV"],
    ["Wynn", "The Venetian, Macau, CA 90001", "The Venetian, Macau, CA 90001"],
    ["Wynn", "Las Vegas", "Las Vegas"],
    ["Wynn", "2000 W Flamingo Rd, Las Vegas, NV", "2000 W Flamingo Rd, Las Vegas, NV"],
    ["Wynn", "4000 E Sahara Ave, Las Vegas, NV", "4000 E Sahara Ave, Las Vegas, NV"],
    ["Wynn", "9777 S Las Vegas Blvd", "9777 S Las Vegas Blvd"],
    ["Wynn", "200 S Las Vegas Blvd", "200 S Las Vegas Blvd"],
    ["Wynn", "S Las Vegas Blvd", "S Las Vegas Blvd"],
    ["Wynn", "12500 Las Vegas Blvd South", "12500 Las Vegas Blvd South"],
    ["Terminal 1, Los Angeles International, CA", "Wynn", "Terminal 1, Los Angeles International, CA"],
  ])("withholds the fare from %s to %s", (pickup, dropoff, unknown) => {
    const result = priceTrip(pickup, dropoff, { quotedFare: 135.6 });
    expectWithheld(result);
    expect(result.routeResolved).toBe(false);
    expect(result.reviewReasons).toEqual([
      `The console does not know "${unknown}", so it cannot price this trip. Set the fare yourself.`,
    ]);
    expect(result.reviewReason).toBe(result.reviewReasons[0]);
  });

  it("does not take another state's terminal for LAS", () => {
    expect(isLasAirport("LAS Terminal 1")).toBe(true);
    expect(isLasAirport("Terminal 1, Los Angeles International, CA")).toBe(false);
  });

  it.each([
    "Strip, 500 E Reno Ave, Las Vegas, NV",
    "Jean Georges Steakhouse, Aria",
    "California Hotel, Downtown Las Vegas",
  ])("still knows the local address %s", (address) => {
    const result = priceTrip(AIRPORT, address);
    expect(result.reviewReasons.join(" ")).not.toContain("does not know");
  });

  it.each([
    "500 E Reno Ave, Las Vegas, NV",
    "300 Mesquite Ave, Las Vegas, NV",
  ])("does not treat %s as out of town", async (address) => {
    const { isOutsideValley } = await import("@/lib/bookings/places");
    expect(isOutsideValley(address)).toBe(false);
  });

  it.each([
    "Encore", "Flamingo", "The LINQ", "Harrah's", "Horseshoe", "The Cromwell", "Paris Las Vegas", "Park MGM",
    "New York-New York", "Luxor", "Excalibur", "Vdara", "Waldorf Astoria", "Four Seasons", "Treasure Island",
    "Trump International", "Fontainebleau", "Sahara Las Vegas", "Circus Circus", "Sphere", "T-Mobile Arena",
    "Allegiant Stadium", "3700 Las Vegas Blvd S", "3700 S Las Vegas Blvd", "2000 South Las Vegas Boulevard",
    "3999 S Las Vegas Blvd", "Wynn, S Las Vegas Blvd",
  ])("knows that %s is on the Strip", (address) => {
    expect(priceTrip(AIRPORT, address, { quotedFare: 135.6 })).toMatchObject({ quotable: true, guardrail: "match", distanceMiles: 3.5 });
  });

  it("reads a structured address from another state", () => {
    const envelope = unwrapEnvelope({
      event_type: "Quote.Requested",
      payload: {
        passenger_name: "Mr. A B",
        pickup_datetime: "2027-03-10T18:30:00Z",
        pickup_location: "Bellagio",
        dropoff_location: { line1: "1 Strip Road", city: "Los Angeles", state: "CA" },
        vehicle_type_requested: "Sedan",
      },
    });
    const event = normalizeEvent(envelope.eventType, envelope.payload);
    if (event.kind !== "quote") throw new Error("not a quote");
    expectWithheld(priceTrip(event.pickupLocation.raw, event.dropoffLocation.raw));
  });
});

describe("distance between areas", () => {
  it("is unknown for mileage billing, and both areas are named", () => {
    const result = priceTrip("Summerlin", "Fremont Street", { quotedFare: 99 });
    expectWithheld(result);
    expect(result.reviewReasons).toEqual([
      "The console has no distance between Summerlin and Downtown Las Vegas, so it cannot price this trip. Set the fare yourself.",
    ]);
  });

  it.each([
    ["Bellagio", "Wynn"],
    ["Summerlin", "Red Rock Resort"],
    ["Fremont Street", "Golden Nugget"],
  ])("bills the 10-mile minimum from %s to %s", (pickup, dropoff) => {
    const result = priceTrip(pickup, dropoff);
    expect(result).toMatchObject({ mode: "mileage", quotable: true });
    expect(result.lines[0].amount).toBe(47.5);
  });

  it("does not need a distance for hourly hire", () => {
    const result = priceTrip("77 Unknown Road", "Pahrump", { tripType: "hourly 4 hour", quotedFare: 463.2 });
    expect(result).toMatchObject({ mode: "hourly", quotable: true });
    expect(result.reviewReasons.join(" ")).not.toContain("does not know");
  });

  it("keeps the convention flat rate between known places only", () => {
    expect(priceTrip("Bellagio", "LVCC West Hall")).toMatchObject({ mode: "convention_flat", quotable: true });
    expectWithheld(priceTrip("Pahrump", "LVCC West Hall"));
  });
});

describe("review reasons", () => {
  it("lists one problem per entry, in words a dispatcher can act on", () => {
    const result = priceTrip("Bellagio", "Pahrump", { vehicleTypeRequested: "Party Bus" });
    expect(result.reviewReasons).toHaveLength(2);
    expect(result.reviewReason).toBe(result.reviewReasons.join(" "));
    expect(result.reviewReason).not.toMatch(/lane|guardrail/i);
    expect(result.vehicleConfirmed).toBe(false);
  });

  it("takes extra reasons into the guardrail and the prompt", () => {
    const result = priceTrip(AIRPORT, "Wynn", { quotedFare: 135.6, extraReasons: ["Check the trip."] });
    expect(result).toMatchObject({ guardrail: "review", quotable: true, reviewReasons: ["Check the trip."] });
    expect(result.promptBlock).toContain('status="review"');
  });
});

describe("airport detection", () => {
  it.each([
    "3131 S Las Vegas Blvd, Las Vegas, NV",
    "3131 S LAS VEGAS BLVD, LAS VEGAS, NV",
    "1200 Dallas Street, Henderson",
    "Atlas Tower, Summerlin",
    "Henderson Executive Airport",
    "North Las Vegas Airport",
  ])("does not treat %s as LAS", (address) => {
    const result = transfer({ pickupLocation: "Fremont Street", dropoffLocation: address });
    expect(result.mode).not.toBe("airport_flat");
    expect(hasAirportFee(result)).toBe(false);
  });

  it.each([
    "LAS",
    "LAS Arrivals",
    "Harry Reid International Airport",
    "McCarran",
    "Las Vegas International Airport",
    "Arrivals, Terminal 3",
  ])("treats %s as LAS", (address) => {
    expect(transfer({ pickupLocation: address, dropoffLocation: "Wynn Las Vegas" }).mode).toBe("airport_flat");
  });

  it("prices a convention run between two Las Vegas addresses at the convention rate", () => {
    const result = transfer({
      pickupLocation: "The Palazzo Tower, 3325 S Las Vegas Blvd, Las Vegas, NV",
      dropoffLocation: "Las Vegas Convention Center, West Hall",
    });
    expect(result.mode).toBe("convention_flat");
    expect(hasAirportFee(result)).toBe(false);
  });
});
