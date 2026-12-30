/**
 * Deterministic pricing guardrails.
 *
 * Claude never computes a fare. This engine resolves a lane, applies the
 * configured vehicle-class rules and returns an itemized, auditable breakdown
 * that is injected into every prompt verbatim. If the Limo Anywhere quoted
 * fare diverges from the guardrail total by more than 5%, the draft is
 * downgraded to "pending dispatch review".
 */
import { db } from "@/db";
import { pricingRules } from "@/db/schema";
import { isLasAirport } from "@/lib/airport";
import { ensureSeeded } from "@/lib/bootstrap";
import { escapeXml } from "@/lib/xml";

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
export type RawPricingRule = Omit<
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
  reviewReason: string | null;
  promptBlock: string;
};

export type QuoteInput = {
  pickupLocation: string;
  dropoffLocation: string;
  vehicleTypeRequested: string;
  tripType: string;
  quotedFare?: number | null;
  passengers?: number;
};

const FALLBACK_NOTE = "Pricing rules table is empty; dispatch must confirm the fare.";

const toNum = (value: string | number): number =>
  typeof value === "number" ? value : Number.parseFloat(value);

export const normaliseRule = (rule: RawPricingRule): PricingRule => ({
  vehicleClass: rule.vehicleClass,
  displayName: rule.displayName,
  flatAirportRate: toNum(rule.flatAirportRate),
  hourlyMinimum: toNum(rule.hourlyMinimum),
  hourlyRate: toNum(rule.hourlyRate),
  perMileRate: toNum(rule.perMileRate),
  airportFee: toNum(rule.airportFee),
  fuelSurcharge: toNum(rule.fuelSurcharge),
  gratuityPct: toNum(rule.gratuityPct),
  passengerCapacity: rule.passengerCapacity,
  baggageCapacity: rule.baggageCapacity,
  notes: rule.notes ?? "",
});

/** Active rules from Postgres, cached briefly. Seeds first: a webhook may be the first request. */
let cachedRules: { at: number; rules: PricingRule[] } | null = null;

export async function getPricingRules(): Promise<PricingRule[]> {
  if (cachedRules && Date.now() - cachedRules.at < 30_000) return cachedRules.rules;
  await ensureSeeded();
  const rows = await db.select().from(pricingRules);
  const rules = rows.filter((row) => row.isActive).map(normaliseRule);
  cachedRules = { at: Date.now(), rules };
  return rules;
}

type Lane = { label: string; match: RegExp; miles: number; minutes: number };

const CONVENTION: Lane = {
  label: "Las Vegas Convention Center",
  match: /\b(?:convention center|convention ctr|lvcc|west hall)\b/i,
  miles: 2.2,
  minutes: 12,
};

// Ordered: "Lake Las Vegas, Henderson" must resolve to the lake, not to Henderson.
const routeCatalog: Lane[] = [
  { label: "Lake Las Vegas", match: /\blake las vegas\b/i, miles: 23, minutes: 34 },
  { label: "Las Vegas Strip", match: /\b(?:strip|bellagio|wynn|venetian|palazzo|aria|cosmopolitan|caesars|mgm|mandalay|resorts? world|planet hollywood)\b/i, miles: 3.5, minutes: 15 },
  { label: "Downtown Las Vegas", match: /\b(?:downtown|fremont|circa|golden nugget|container park)\b/i, miles: 11, minutes: 22 },
  { label: "Henderson", match: /\b(?:henderson|green valley|lake mead)\b/i, miles: 17, minutes: 28 },
  { label: "Summerlin", match: /\b(?:summerlin|red rock|tpc)\b/i, miles: 21, minutes: 32 },
  CONVENTION,
];

const resolveLane = (pickup: string, dropoff: string) => {
  const airportInvolved = isLasAirport(pickup) || isLasAirport(dropoff);
  const convention = [pickup, dropoff].some((end) => CONVENTION.match.test(end) || /\bexpo\b/i.test(end));
  const ends = [pickup, dropoff].map((end) => routeCatalog.find((lane) => lane.match.test(end)));
  // The farther end, so that a route costs the same in both directions.
  const farthest = ends.filter((lane) => lane !== undefined).sort((a, b) => b.miles - a.miles)[0];
  const anchor = !airportInvolved && convention && ends.includes(CONVENTION) ? CONVENTION : farthest;
  return {
    airportInvolved,
    resolved: Boolean(anchor),
    label: anchor?.label ?? (airportInvolved ? "Airport transfer" : "Unresolved route"),
    miles: anchor?.miles ?? (airportInvolved ? 8 : 12),
    minutes: anchor?.minutes ?? (airportInvolved ? 20 : 26),
    convention,
  };
};

const money = (value: number): number => Math.round(value * 100) / 100;
const usd = (value: number): string => `${value < 0 ? "-" : ""}$${Math.abs(money(value)).toFixed(2)}`;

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
const matchRule = (rules: PricingRule[], requested: string): { rule: PricingRule; exact: boolean } | null => {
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

/**
 * Calculate an itemized quote. When no rule matches (empty table) the function
 * returns a zeroed, explicitly flagged breakdown rather than guessing a price.
 */
export function calculateQuote(input: QuoteInput, rules: PricingRule[]): QuoteBreakdown {
  const match = matchRule(rules, input.vehicleTypeRequested);
  const lane = resolveLane(input.pickupLocation, input.dropoffLocation);
  const dispatchFare =
    typeof input.quotedFare === "number" && Number.isFinite(input.quotedFare) ? money(input.quotedFare) : null;

  if (!match) {
    const total = dispatchFare ?? 0;
    return {
      mode: "mileage",
      modeLabel: "Mileage billing",
      vehicleClass: input.vehicleTypeRequested,
      vehicleName: input.vehicleTypeRequested,
      distanceMiles: lane.miles,
      durationMinutes: lane.minutes,
      currency: "USD",
      routeResolved: lane.resolved,
      lines: [{ label: "Base rate", amount: total, detail: FALLBACK_NOTE }],
      subtotal: total,
      gratuity: 0,
      total,
      fareSource: dispatchFare === null ? "guardrail_engine" : "limo_anywhere",
      dispatchFare,
      variance: null,
      variancePct: null,
      guardrail: "review",
      quotable: false,
      reviewReason: FALLBACK_NOTE,
      promptBlock: `<fare_calculation status="unresolved">No active vehicle-class rule found. Do not state a total; note that dispatch will confirm the fare.</fare_calculation>`,
    };
  }

  const { rule, exact } = match;
  const tripType = input.tripType.toLowerCase();
  const hourly = /hour|disposal|as.?directed/.test(tripType);
  const requestedHours = Number(input.tripType.match(/(\d+)\s*-?\s*hour/i)?.[1] ?? 0);

  let mode: QuoteBreakdown["mode"];
  let modeLabel: string;
  let baseAmount: number;
  const lines: QuoteLine[] = [];

  if (hourly) {
    mode = "hourly";
    modeLabel = "Hourly disposal";
    const hours = requestedHours > 0 ? requestedHours : rule.hourlyMinimum / rule.hourlyRate;
    baseAmount = money(Math.max(rule.hourlyMinimum, hours * rule.hourlyRate));
    lines.push({
      label: `Hourly service (${hours.toFixed(1)} hours)`,
      amount: baseAmount,
      detail: `Hourly rate ${usd(rule.hourlyRate)}; minimum ${usd(rule.hourlyMinimum)}.`,
    });
  } else if (lane.airportInvolved) {
    mode = "airport_flat";
    modeLabel = "LAS airport flat rate";
    baseAmount = rule.flatAirportRate;
    lines.push({
      label: `Airport flat rate (${rule.displayName})`,
      amount: baseAmount,
      detail: `${lane.label}; approximately ${lane.miles} statute miles / ${lane.minutes} minutes.`,
    });
  } else if (lane.convention) {
    mode = "convention_flat";
    modeLabel = "Convention flat rate";
    baseAmount = money(rule.flatAirportRate * 1.25);
    lines.push({
      label: `Convention flat rate (${rule.displayName})`,
      amount: baseAmount,
      detail: "Gratuity itemized separately.",
    });
  } else {
    mode = "mileage";
    modeLabel = "Mileage billing";
    baseAmount = money(Math.max(lane.miles * rule.perMileRate, rule.perMileRate * 10));
    lines.push({
      label: `Mileage (${lane.miles} miles)`,
      amount: baseAmount,
      detail: `${usd(rule.perMileRate)} per mile; 10-mile minimum applied.`,
    });
  }

  const airportFee = lane.airportInvolved ? rule.airportFee : 0;
  if (airportFee > 0) {
    lines.push({ label: "LAS airport fee", amount: airportFee, detail: "Airport access and terminal holding." });
  }
  lines.push({ label: "Fuel surcharge", amount: rule.fuelSurcharge, detail: "Fixed per-trip surcharge." });

  const subtotal = money(baseAmount + airportFee + rule.fuelSurcharge);
  const gratuity = money((subtotal * rule.gratuityPct) / 100);
  lines.push({
    label: `Gratuity (${rule.gratuityPct.toFixed(0)}%)`,
    amount: gratuity,
    detail: "Itemized chauffeur gratuity.",
  });
  const total = money(subtotal + gratuity);

  let variance: number | null = null;
  let variancePct: number | null = null;
  if (dispatchFare !== null) {
    variance = money(dispatchFare - total);
    variancePct = total === 0 ? null : money((variance / total) * 100);
  }

  const vehicleIssues: string[] = [];
  if (!exact) {
    vehicleIssues.push(`No rate for "${input.vehicleTypeRequested}"; estimated as ${rule.displayName}.`);
  }
  if (input.passengers !== undefined && input.passengers > rule.passengerCapacity) {
    vehicleIssues.push(`${input.passengers} passengers exceed the ${rule.passengerCapacity} seats of ${rule.displayName}.`);
  }

  const reviewReasons: string[] = [...vehicleIssues];
  if (dispatchFare === null) reviewReasons.push("No Limo Anywhere fare was supplied. The calculated fare is an estimate only.");
  if (variancePct !== null && Math.abs(variancePct) > 5) reviewReasons.push(`Dispatch's fare is ${Math.abs(variancePct).toFixed(2)}% ${variancePct < 0 ? "lower" : "higher"} than the calculated fare. The limit is 5%.`);
  if (!lane.resolved) reviewReasons.push("Route could not be resolved to a known lane; distance is estimated.");
  const guardrail: QuoteBreakdown["guardrail"] = reviewReasons.length > 0 ? "review" : "match";

  const quotable = vehicleIssues.length === 0;
  const withheld = [
    '<fare_calculation status="unresolved">',
    `  <review_required>${escapeXml(reviewReasons.join(" "))}</review_required>`,
    "  <rule>Do not state any amount or confirm the vehicle; dispatch will confirm both.</rule>",
    "</fare_calculation>",
  ].join("\n");

  const promptBlock = [
    `<fare_calculation source="${dispatchFare === null ? "engine" : "limo_anywhere+engine"}" status="${guardrail}">`,
    `  <mode>${modeLabel}</mode>`,
    `  <vehicle_class>${escapeXml(rule.displayName)}</vehicle_class>`,
    `  <route>${escapeXml(input.pickupLocation)} → ${escapeXml(input.dropoffLocation)} (${lane.miles} miles, ${lane.minutes} minutes)</route>`,
    ...lines.map((line) => `  <line label="${escapeXml(line.label)}" amount="${usd(line.amount)}" />`),
    `  <total currency="USD">${usd(total)}</total>`,
    dispatchFare !== null ? `  <dispatch_fare>${usd(dispatchFare)}</dispatch_fare>` : "",
    variance !== null ? `  <variance>${variance > 0 ? "+" : ""}${usd(variance)}</variance>` : "",
    reviewReasons.length > 0
      ? `  <review_required>${escapeXml(reviewReasons.join(" "))}</review_required>`
      : "  <review_required>false</review_required>",
    "  <rule>Use these amounts verbatim. Do not add, round, discount or invent any charge.</rule>",
    "</fare_calculation>",
  ]
    .filter(Boolean)
    .join("\n");

  return {
    mode,
    modeLabel,
    vehicleClass: rule.vehicleClass,
    vehicleName: rule.displayName,
    distanceMiles: lane.miles,
    durationMinutes: lane.minutes,
    currency: "USD",
    routeResolved: lane.resolved,
    lines,
    subtotal,
    gratuity,
    total,
    fareSource: dispatchFare === null ? "guardrail_engine" : "limo_anywhere",
    dispatchFare,
    variance,
    variancePct,
    guardrail,
    quotable,
    reviewReason: reviewReasons.length > 0 ? reviewReasons.join(" ") : null,
    promptBlock: quotable ? promptBlock : withheld,
  };
}

export const formatUsd = (value: number | string | null | undefined): string => {
  if (value === null || value === undefined || value === "") return "Not set";
  const numeric = typeof value === "string" ? Number.parseFloat(value) : value;
  return Number.isFinite(numeric)
    ? numeric.toLocaleString("en-US", { style: "currency", currency: "USD" })
    : "Not set";
};
