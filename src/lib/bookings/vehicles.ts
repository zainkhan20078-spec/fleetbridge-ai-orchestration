import type { PricingRule } from "@/lib/bookings/rates";

const VEHICLE_ALIASES: Record<string, string> = {
  sedan: "sedan",
  executive_sedan: "sedan",
  luxury_sedan: "sedan",
  business_sedan: "sedan",
  suv: "vip_suv",
  vip_suv: "vip_suv",
  luxury_suv: "vip_suv",
  executive_suv: "vip_suv",
  escalade: "vip_suv",
  suburban: "vip_suv",
  sprinter: "executive_sprinter",
  sprinter_van: "executive_sprinter",
  executive_sprinter: "executive_sprinter",
  executive_van: "executive_sprinter",
  van: "executive_sprinter",
};

/** `exact` is false when the class had to be guessed; a guess must never reach a guest. */
export type VehicleMatch = { rule: PricingRule; exact: boolean };

/** Null only when no rates are set up at all. */
export const matchVehicle = (rules: PricingRule[], requested: string): VehicleMatch | null => {
  const needle = requested.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const canonical = VEHICLE_ALIASES[needle] ?? needle;
  const exact = rules.find((rule) => rule.vehicleClass === canonical);
  if (exact) return { rule: exact, exact: true };
  const guess =
    rules.find((rule) => needle.includes(rule.vehicleClass)) ??
    rules.find((rule) => rule.vehicleClass === "sedan") ??
    rules[0];
  return guess ? { rule: guess, exact: false } : null;
};
