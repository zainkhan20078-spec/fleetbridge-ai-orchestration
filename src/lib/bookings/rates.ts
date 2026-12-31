export type PricingRule = {
  vehicleClass: string;
  displayName: string;
  flatAirportRate: number;
  hourlyMinimum: number;
  hourlyRate: number;
  perMileRate: number;
  airportFee: number;
  fuelSurcharge: number;
  gratuityPct: number;
  passengerCapacity: number;
  baggageCapacity: number;
  notes: string;
};

/** Accepts either seed strings or Drizzle numeric strings (notes may be null). */
type RawPricingRule = Omit<
  PricingRule,
  | "flatAirportRate"
  | "hourlyMinimum"
  | "hourlyRate"
  | "perMileRate"
  | "airportFee"
  | "fuelSurcharge"
  | "gratuityPct"
  | "notes"
> & {
  flatAirportRate: string | number;
  hourlyMinimum: string | number;
  hourlyRate: string | number;
  perMileRate: string | number;
  airportFee: string | number;
  fuelSurcharge: string | number;
  gratuityPct: string | number;
  notes?: string | null;
};

const toNumber = (value: string | number): number =>
  typeof value === "number" ? value : Number.parseFloat(value);

export const normalizeRule = (rule: RawPricingRule): PricingRule => ({
  vehicleClass: rule.vehicleClass,
  displayName: rule.displayName,
  flatAirportRate: toNumber(rule.flatAirportRate),
  hourlyMinimum: toNumber(rule.hourlyMinimum),
  hourlyRate: toNumber(rule.hourlyRate),
  perMileRate: toNumber(rule.perMileRate),
  airportFee: toNumber(rule.airportFee),
  fuelSurcharge: toNumber(rule.fuelSurcharge),
  gratuityPct: toNumber(rule.gratuityPct),
  passengerCapacity: rule.passengerCapacity,
  baggageCapacity: rule.baggageCapacity,
  notes: rule.notes ?? "",
});
