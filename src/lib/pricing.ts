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
import { CONVENTION, CONVENTION_NAMES, findArea, type Area } from "@/lib/places";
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

const FALLBACK_NOTE = "No vehicle rates are set up, so the console cannot price this trip. Set the fare yourself.";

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

const MINIMUM_MILES = 10;

const resolveRoute = (pickup: string, dropoff: string) => {
  const ends = [pickup, dropoff].map((address) => {
    const airport = isLasAirport(address);
    return { address, airport, area: airport ? null : findArea(address) };
  });
  const areas = ends.map((end) => end.area).filter((area): area is Area => area !== null);
  const airportInvolved = ends.some((end) => end.airport);
  const convention =
    !airportInvolved && [pickup, dropoff].some((end) => CONVENTION_NAMES.test(end) || /\bexpo\b/i.test(end));
  const unknown = ends.filter((end) => !end.airport && !end.area).map((end) => end.address);
  return {
    airportInvolved,
    convention,
    unknown,
    // The farther end, so that a route costs the same in both directions.
    area: convention && areas.includes(CONVENTION) ? CONVENTION : [...areas].sort((a, b) => b.miles - a.miles)[0],
    // Catalogued miles are from the airport, so they say nothing about two other areas.
    apart: !airportInvolved && !convention && areas.length === 2 && areas[0] !== areas[1] ? areas : null,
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
  const route = resolveRoute(input.pickupLocation, input.dropoffLocation);
  const extraReasons = input.extraReasons ?? [];
  const dispatchFare =
    typeof input.quotedFare === "number" && Number.isFinite(input.quotedFare) ? money(input.quotedFare) : null;

  if (!match) {
    const total = dispatchFare ?? 0;
    return {
      mode: "mileage",
      modeLabel: "Mileage billing",
      vehicleClass: input.vehicleTypeRequested,
      vehicleName: input.vehicleTypeRequested,
      distanceMiles: 0,
      durationMinutes: 0,
      currency: "USD",
      routeResolved: route.unknown.length === 0,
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
      reviewReasons: [FALLBACK_NOTE, ...extraReasons],
      reviewReason: [FALLBACK_NOTE, ...extraReasons].join(" "),
      vehicleConfirmed: false,
      unmatchedVehicle: input.vehicleTypeRequested,
      promptBlock: `<fare_calculation status="unresolved">No active vehicle-class rule found. Do not state a total; note that dispatch will confirm the fare.</fare_calculation>`,
    };
  }

  const { rule, exact } = match;
  const tripType = input.tripType.toLowerCase();
  const hourly = /hour|disposal|as.?directed/.test(tripType);
  const requestedHours = Number(input.tripType.match(/(\d+)\s*-?\s*hour/i)?.[1] ?? 0);

  // Hourly hire is billed by time, so it needs no distance.
  const priceable = hourly || (route.unknown.length === 0 && !route.apart);
  // Miles are only known from the airport and on the published convention run.
  const measured =
    !hourly && priceable && (route.airportInvolved ? route.area !== CONVENTION : route.convention && route.area === CONVENTION);
  const distanceMiles = measured ? (route.area?.miles ?? 0) : 0;
  const durationMinutes = measured ? (route.area?.minutes ?? 0) : 0;

  let mode: QuoteBreakdown["mode"];
  let modeLabel: string;
  let baseAmount: number;
  let baseLine: Omit<QuoteLine, "amount">;

  if (hourly) {
    mode = "hourly";
    modeLabel = "Hourly disposal";
    const hours = requestedHours > 0 ? requestedHours : rule.hourlyMinimum / rule.hourlyRate;
    baseAmount = money(Math.max(rule.hourlyMinimum, hours * rule.hourlyRate));
    baseLine = {
      label: `Hourly service (${hours.toFixed(1)} hours)`,
      detail: `Hourly rate ${usd(rule.hourlyRate)}; minimum ${usd(rule.hourlyMinimum)}.`,
    };
  } else if (route.airportInvolved) {
    mode = "airport_flat";
    modeLabel = "LAS airport flat rate";
    baseAmount = rule.flatAirportRate;
    baseLine = {
      label: `Airport flat rate (${rule.displayName})`,
      detail: measured
        ? `${route.area?.label}; approximately ${distanceMiles} statute miles / ${durationMinutes} minutes.`
        : (route.area?.label ?? "Airport transfer"),
    };
  } else if (route.convention) {
    mode = "convention_flat";
    modeLabel = "Convention flat rate";
    baseAmount = money(rule.flatAirportRate * 1.25);
    baseLine = { label: `Convention flat rate (${rule.displayName})`, detail: "Gratuity itemized separately." };
  } else {
    mode = "mileage";
    modeLabel = "Mileage billing";
    baseAmount = money(rule.perMileRate * MINIMUM_MILES);
    baseLine = {
      label: `Mileage (${MINIMUM_MILES}-mile minimum)`,
      detail: `${usd(rule.perMileRate)} per mile; both addresses are in one area.`,
    };
  }

  const lines: QuoteLine[] = [];
  let subtotal = 0;
  let gratuity = 0;
  if (priceable) {
    lines.push({ ...baseLine, amount: baseAmount });
    const airportFee = route.airportInvolved ? rule.airportFee : 0;
    if (airportFee > 0) {
      lines.push({ label: "LAS airport fee", amount: airportFee, detail: "Airport access and terminal holding." });
    }
    lines.push({ label: "Fuel surcharge", amount: rule.fuelSurcharge, detail: "Fixed per-trip surcharge." });
    subtotal = money(baseAmount + airportFee + rule.fuelSurcharge);
    gratuity = money((subtotal * rule.gratuityPct) / 100);
    lines.push({
      label: `Gratuity (${rule.gratuityPct.toFixed(0)}%)`,
      amount: gratuity,
      detail: "Itemized chauffeur gratuity.",
    });
  }
  const total = money(subtotal + gratuity);

  let variance: number | null = null;
  let variancePct: number | null = null;
  if (priceable && dispatchFare !== null) {
    variance = money(dispatchFare - total);
    variancePct = total === 0 ? null : money((variance / total) * 100);
  }

  const vehicleIssues: string[] = [];
  if (!exact) {
    vehicleIssues.push(`There is no rate for "${input.vehicleTypeRequested}". Choose the vehicle and set the fare yourself.`);
  }
  if (input.passengers !== undefined && input.passengers > rule.passengerCapacity) {
    vehicleIssues.push(`${input.passengers} passengers will not fit the ${rule.passengerCapacity} seats of ${rule.displayName}. Choose a larger vehicle.`);
  }

  const reviewReasons = [...vehicleIssues];
  if (!priceable) {
    for (const address of route.unknown) {
      reviewReasons.push(`The console does not know "${address}", so it cannot price this trip. Set the fare yourself.`);
    }
    if (route.unknown.length === 0 && route.apart) {
      const [from, to] = route.apart;
      reviewReasons.push(`The console has no distance between ${from.label} and ${to.label}, so it cannot price this trip. Set the fare yourself.`);
    }
  } else if (vehicleIssues.length === 0) {
    // With an unconfirmed vehicle the calculated fare means nothing, so it is not discussed.
    if (dispatchFare === null) {
      reviewReasons.push("Limo Anywhere sent no fare. Check the estimate before you send it.");
    } else if (variancePct !== null && Math.abs(variancePct) > 5) {
      reviewReasons.push(`Dispatch quoted ${formatUsd(dispatchFare)}, but the calculated fare is ${formatUsd(total)}. Check which is right.`);
    }
  }
  reviewReasons.push(...extraReasons);
  const guardrail: QuoteBreakdown["guardrail"] = reviewReasons.length > 0 ? "review" : "match";

  const vehicleConfirmed = vehicleIssues.length === 0;
  const quotable = vehicleConfirmed && priceable;
  const withheld = [
    '<fare_calculation status="unresolved">',
    vehicleConfirmed ? `  <vehicle_class>${escapeXml(rule.displayName)}</vehicle_class>` : "",
    // The vehicle reasons quote the request, which the letter must not repeat.
    `  <review_required>${escapeXml(reviewReasons.filter((reason) => !vehicleIssues.includes(reason)).join(" "))}</review_required>`,
    vehicleConfirmed
      ? "  <rule>Do not state any amount; dispatch will write with the fare. Name the vehicle class above.</rule>"
      : "  <rule>Do not state any amount or confirm the vehicle; dispatch will confirm both.</rule>",
    "</fare_calculation>",
  ]
    .filter(Boolean)
    .join("\n");

  const distance = measured ? ` (${distanceMiles} miles, ${durationMinutes} minutes)` : "";
  const promptBlock = [
    `<fare_calculation source="${dispatchFare === null ? "engine" : "limo_anywhere+engine"}" status="${guardrail}">`,
    `  <mode>${modeLabel}</mode>`,
    `  <vehicle_class>${escapeXml(rule.displayName)}</vehicle_class>`,
    `  <route>${escapeXml(input.pickupLocation)} → ${escapeXml(input.dropoffLocation)}${distance}</route>`,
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
    distanceMiles,
    durationMinutes,
    currency: "USD",
    routeResolved: route.unknown.length === 0,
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
    reviewReasons,
    reviewReason: reviewReasons.length > 0 ? reviewReasons.join(" ") : null,
    vehicleConfirmed,
    unmatchedVehicle: exact ? null : input.vehicleTypeRequested,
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
