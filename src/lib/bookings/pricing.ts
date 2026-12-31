import { type BaseCharge, baseCharge, type Fare, itemize } from "@/lib/bookings/charges";
import { statedFareBlock, withheldFareBlock } from "@/lib/bookings/fare-block";
import type { PricingRule } from "@/lib/bookings/rates";
import {
  compareWithDispatch,
  type Comparison,
  fareIssues,
  routeIssues,
  vehicleIssues,
} from "@/lib/bookings/review";
import { readTrip, type Trip } from "@/lib/bookings/trip";
import { matchVehicle } from "@/lib/bookings/vehicles";
import { roundCents } from "@/lib/money";
import { escapeXml } from "@/lib/xml";

export type QuoteLine = { label: string; amount: number; detail: string };

export type QuoteBreakdown = {
  mode: "airport_flat" | "convention_flat" | "mileage" | "hourly";
  modeLabel: string;
  vehicleClass: string;
  vehicleName: string;
  distanceMiles: number;
  durationMinutes: number;
  currency: "USD";
  routeResolved: boolean;
  lines: QuoteLine[];
  subtotal: number;
  gratuity: number;
  total: number;
  fareSource: "limo_anywhere" | "guardrail_engine";
  dispatchFare: number | null;
  variance: number | null;
  variancePct: number | null;
  guardrail: "match" | "review";
  /** False when no amount here may be put in front of a guest. */
  quotable: boolean;
  /** One problem per entry; `reviewReason` is the same text joined. */
  reviewReasons: string[];
  reviewReason: string | null;
  /** True when the letter may name the vehicle, even if the fare is withheld. */
  vehicleConfirmed: boolean;
  /** The requested text when no rate matches it; a letter must never repeat it. */
  unmatchedVehicle: string | null;
  promptBlock: string;
};

export type QuoteInput = {
  pickupLocation: string;
  dropoffLocation: string;
  vehicleTypeRequested: string;
  tripType: string;
  quotedFare?: number | null;
  passengers?: number;
  /** Problems known to the caller that must also send the draft to review. */
  extraReasons?: string[];
};

const NO_RATES = "No vehicle rates are set up, so the console cannot price this trip. Set the fare yourself.";

const NO_RATES_BLOCK = `<fare_calculation status="unresolved">No active vehicle-class rule found. Do not state a total; note that dispatch will confirm the fare.</fare_calculation>`;

const NO_FARE: Fare = { lines: [], subtotal: 0, gratuity: 0, total: 0 };

const sourceOf = (dispatchFare: number | null): QuoteBreakdown["fareSource"] =>
  dispatchFare === null ? "guardrail_engine" : "limo_anywhere";

/** With no rates there is nothing to calculate: the dispatch fare is shown, never to the guest. */
const unratedQuote = (input: QuoteInput, trip: Trip, dispatchFare: number | null): QuoteBreakdown => {
  const total = dispatchFare ?? 0;
  const reviewReasons = [NO_RATES, ...(input.extraReasons ?? [])];
  return {
    mode: "mileage",
    modeLabel: "Mileage billing",
    vehicleClass: input.vehicleTypeRequested,
    vehicleName: input.vehicleTypeRequested,
    distanceMiles: 0,
    durationMinutes: 0,
    currency: "USD",
    routeResolved: trip.unknown.length === 0,
    lines: [{ label: "Base rate", amount: total, detail: NO_RATES }],
    subtotal: total,
    gratuity: 0,
    total,
    fareSource: sourceOf(dispatchFare),
    dispatchFare,
    variance: null,
    variancePct: null,
    guardrail: "review",
    quotable: false,
    reviewReasons,
    reviewReason: reviewReasons.join(" "),
    vehicleConfirmed: false,
    unmatchedVehicle: input.vehicleTypeRequested,
    promptBlock: NO_RATES_BLOCK,
  };
};

type Priced = {
  input: QuoteInput;
  trip: Trip;
  rule: PricingRule;
  base: BaseCharge;
  fare: Fare;
  comparison: Comparison;
  dispatchFare: number | null;
  vehicleProblems: string[];
  reviewReasons: string[];
};

const fareBlock = ({ input, trip, rule, base, fare, comparison, dispatchFare, ...found }: Priced): string => {
  const vehicleConfirmed = found.vehicleProblems.length === 0;
  if (!vehicleConfirmed || !trip.priceable) {
    return withheldFareBlock({
      vehicleName: vehicleConfirmed ? rule.displayName : null,
      // The vehicle reasons quote the request, which the letter must not repeat.
      reasons: found.reviewReasons.filter((reason) => !found.vehicleProblems.includes(reason)),
    });
  }
  const distance = trip.miles ? ` (${trip.miles.distance} miles, ${trip.miles.minutes} minutes)` : "";
  return statedFareBlock({
    status: found.reviewReasons.length > 0 ? "review" : "match",
    modeLabel: base.modeLabel,
    vehicleName: rule.displayName,
    route: `${escapeXml(input.pickupLocation)} → ${escapeXml(input.dropoffLocation)}${distance}`,
    lines: fare.lines,
    total: fare.total,
    dispatchFare,
    variance: comparison.variance,
    reviewReasons: found.reviewReasons,
  });
};

const assemble = (priced: Priced, exact: boolean): QuoteBreakdown => {
  const { input, trip, rule, base, fare, comparison, dispatchFare, reviewReasons } = priced;
  const vehicleConfirmed = priced.vehicleProblems.length === 0;
  return {
    mode: base.mode,
    modeLabel: base.modeLabel,
    vehicleClass: rule.vehicleClass,
    vehicleName: rule.displayName,
    distanceMiles: trip.miles?.distance ?? 0,
    durationMinutes: trip.miles?.minutes ?? 0,
    currency: "USD",
    routeResolved: trip.unknown.length === 0,
    lines: fare.lines,
    subtotal: fare.subtotal,
    gratuity: fare.gratuity,
    total: fare.total,
    fareSource: sourceOf(dispatchFare),
    dispatchFare,
    ...comparison,
    guardrail: reviewReasons.length > 0 ? "review" : "match",
    quotable: vehicleConfirmed && trip.priceable,
    reviewReasons,
    reviewReason: reviewReasons.length > 0 ? reviewReasons.join(" ") : null,
    vehicleConfirmed,
    unmatchedVehicle: exact ? null : input.vehicleTypeRequested,
    promptBlock: fareBlock(priced),
  };
};

/** An itemized quote, or the reasons a person has to set the fare. */
export function calculateQuote(input: QuoteInput, rules: PricingRule[]): QuoteBreakdown {
  const vehicle = matchVehicle(rules, input.vehicleTypeRequested);
  const trip = readTrip(input.pickupLocation, input.dropoffLocation, input.tripType);
  const { quotedFare } = input;
  const dispatchFare = typeof quotedFare === "number" && Number.isFinite(quotedFare) ? roundCents(quotedFare) : null;
  if (!vehicle) return unratedQuote(input, trip, dispatchFare);

  const base = baseCharge(vehicle.rule, trip);
  const fare = trip.priceable ? itemize(vehicle.rule, base, trip.airportInvolved) : NO_FARE;
  const comparison = compareWithDispatch(fare.total, trip.priceable ? dispatchFare : null);
  const vehicleProblems = vehicleIssues(vehicle, input.vehicleTypeRequested, input.passengers);
  // With an unconfirmed vehicle the calculated fare means nothing, so it is not discussed.
  const reviewReasons = [
    ...vehicleProblems,
    ...routeIssues(trip),
    ...(trip.priceable && vehicleProblems.length === 0
      ? fareIssues(fare.total, dispatchFare, comparison.variancePct)
      : []),
    ...(input.extraReasons ?? []),
  ];
  const priced = { input, trip, rule: vehicle.rule, base, fare, comparison, dispatchFare, vehicleProblems, reviewReasons };
  return assemble(priced, vehicle.exact);
}
