import { usd } from "@/lib/bookings/fare-block";
import { CONVENTION_MULTIPLIER, MINIMUM_MILES } from "@/lib/bookings/fare-policy";
import type { QuoteBreakdown, QuoteLine } from "@/lib/bookings/pricing";
import type { PricingRule } from "@/lib/bookings/rates";
import type { Trip } from "@/lib/bookings/trip";
import { roundCents } from "@/lib/money";

export type BaseCharge = {
  mode: QuoteBreakdown["mode"];
  modeLabel: string;
  label: string;
  detail: string;
  amount: number;
};

const hourlyCharge = (rule: PricingRule, trip: Trip): BaseCharge => {
  const hours = trip.requestedHours > 0 ? trip.requestedHours : rule.hourlyMinimum / rule.hourlyRate;
  return {
    mode: "hourly",
    modeLabel: "Hourly disposal",
    label: `Hourly service (${hours.toFixed(1)} hours)`,
    detail: `Hourly rate ${usd(rule.hourlyRate)}; minimum ${usd(rule.hourlyMinimum)}.`,
    amount: roundCents(Math.max(rule.hourlyMinimum, hours * rule.hourlyRate)),
  };
};

const airportCharge = (rule: PricingRule, trip: Trip): BaseCharge => ({
  mode: "airport_flat",
  modeLabel: "LAS airport flat rate",
  label: `Airport flat rate (${rule.displayName})`,
  detail: trip.miles
    ? `${trip.area?.label}; approximately ${trip.miles.distance} statute miles / ${trip.miles.minutes} minutes.`
    : (trip.area?.label ?? "Airport transfer"),
  amount: rule.flatAirportRate,
});

const conventionCharge = (rule: PricingRule): BaseCharge => ({
  mode: "convention_flat",
  modeLabel: "Convention flat rate",
  label: `Convention flat rate (${rule.displayName})`,
  detail: "Gratuity itemized separately.",
  amount: roundCents(rule.flatAirportRate * CONVENTION_MULTIPLIER),
});

const mileageCharge = (rule: PricingRule): BaseCharge => ({
  mode: "mileage",
  modeLabel: "Mileage billing",
  label: `Mileage (${MINIMUM_MILES}-mile minimum)`,
  detail: `${usd(rule.perMileRate)} per mile; both addresses are in one area.`,
  amount: roundCents(rule.perMileRate * MINIMUM_MILES),
});

export const baseCharge = (rule: PricingRule, trip: Trip): BaseCharge => {
  if (trip.hourly) return hourlyCharge(rule, trip);
  if (trip.airportInvolved) return airportCharge(rule, trip);
  if (trip.convention) return conventionCharge(rule);
  return mileageCharge(rule);
};

export type Fare = { lines: QuoteLine[]; subtotal: number; gratuity: number; total: number };

/** The base charge with the airport fee, fuel surcharge and gratuity on top. */
export const itemize = (rule: PricingRule, base: BaseCharge, airportInvolved: boolean): Fare => {
  const airportFee = airportInvolved ? rule.airportFee : 0;
  const subtotal = roundCents(base.amount + airportFee + rule.fuelSurcharge);
  const gratuity = roundCents((subtotal * rule.gratuityPct) / 100);
  const lines: QuoteLine[] = [{ label: base.label, detail: base.detail, amount: base.amount }];
  if (airportFee > 0) {
    lines.push({ label: "LAS airport fee", amount: airportFee, detail: "Airport access and terminal holding." });
  }
  lines.push(
    { label: "Fuel surcharge", amount: rule.fuelSurcharge, detail: "Fixed per-trip surcharge." },
    { label: `Gratuity (${rule.gratuityPct.toFixed(0)}%)`, amount: gratuity, detail: "Itemized chauffeur gratuity." },
  );
  return { lines, subtotal, gratuity, total: roundCents(subtotal + gratuity) };
};
