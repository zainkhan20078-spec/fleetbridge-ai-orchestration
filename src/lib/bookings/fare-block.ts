import type { QuoteLine } from "@/lib/bookings/pricing";
import { escapeXml } from "@/lib/xml";

export const usd = (value: number): string => `${value < 0 ? "-" : ""}$${Math.abs(value).toFixed(2)}`;

const tag = (lines: string[]): string => lines.filter(Boolean).join("\n");

/** What Claude is told when the letter may state the fare. */
export const statedFareBlock = (fare: {
  status: "match" | "review";
  modeLabel: string;
  vehicleName: string;
  route: string;
  lines: QuoteLine[];
  total: number;
  dispatchFare: number | null;
  variance: number | null;
  reviewReasons: string[];
}): string =>
  tag([
    `<fare_calculation source="${fare.dispatchFare === null ? "engine" : "limo_anywhere+engine"}" status="${fare.status}">`,
    `  <mode>${fare.modeLabel}</mode>`,
    `  <vehicle_class>${escapeXml(fare.vehicleName)}</vehicle_class>`,
    `  <route>${fare.route}</route>`,
    ...fare.lines.map((line) => `  <line label="${escapeXml(line.label)}" amount="${usd(line.amount)}" />`),
    `  <total currency="USD">${usd(fare.total)}</total>`,
    fare.dispatchFare !== null ? `  <dispatch_fare>${usd(fare.dispatchFare)}</dispatch_fare>` : "",
    fare.variance !== null ? `  <variance>${fare.variance > 0 ? "+" : ""}${usd(fare.variance)}</variance>` : "",
    fare.reviewReasons.length > 0
      ? `  <review_required>${escapeXml(fare.reviewReasons.join(" "))}</review_required>`
      : "  <review_required>false</review_required>",
    "  <rule>Use these amounts verbatim. Do not add, round, discount or invent any charge.</rule>",
    "</fare_calculation>",
  ]);

/** What Claude is told when no amount may reach the guest. */
export const withheldFareBlock = (fare: { vehicleName: string | null; reasons: string[] }): string =>
  tag([
    '<fare_calculation status="unresolved">',
    fare.vehicleName !== null ? `  <vehicle_class>${escapeXml(fare.vehicleName)}</vehicle_class>` : "",
    `  <review_required>${escapeXml(fare.reasons.join(" "))}</review_required>`,
    fare.vehicleName !== null
      ? "  <rule>Do not state any amount; dispatch will write with the fare. Name the vehicle class above.</rule>"
      : "  <rule>Do not state any amount or confirm the vehicle; dispatch will confirm both.</rule>",
    "</fare_calculation>",
  ]);
