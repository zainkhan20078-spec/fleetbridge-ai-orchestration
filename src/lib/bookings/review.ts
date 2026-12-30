import { REVIEW_VARIANCE_PCT } from "@/lib/bookings/fare-policy";
import type { Trip } from "@/lib/bookings/trip";
import type { VehicleMatch } from "@/lib/bookings/vehicles";
import { formatUsd, roundCents } from "@/lib/money";

export type Comparison = { variance: number | null; variancePct: number | null };

export const compareWithDispatch = (total: number, dispatchFare: number | null): Comparison => {
  if (dispatchFare === null) return { variance: null, variancePct: null };
  const variance = roundCents(dispatchFare - total);
  return { variance, variancePct: total === 0 ? null : roundCents((variance / total) * 100) };
};

/** Problems with the vehicle itself, which leave the letter unable to name one. */
export const vehicleIssues = (
  { rule, exact }: VehicleMatch,
  requested: string,
  passengers: number | undefined,
): string[] => {
  const issues: string[] = [];
  if (!exact) issues.push(`There is no rate for "${requested}". Choose the vehicle and set the fare yourself.`);
  if (passengers !== undefined && passengers > rule.passengerCapacity) {
    issues.push(
      `${passengers} passengers will not fit the ${rule.passengerCapacity} seats of ${rule.displayName}. Choose a larger vehicle.`,
    );
  }
  return issues;
};

/** Why the trip cannot be priced. */
export const routeIssues = (trip: Trip): string[] => {
  if (trip.priceable) return [];
  if (trip.airportBothEnds) return ["Pickup and drop-off are both the airport. Check the trip with the customer."];
  if (trip.unknown.length > 0) {
    return trip.unknown.map(
      (address) => `The console does not know "${address}", so it cannot price this trip. Set the fare yourself.`,
    );
  }
  if (!trip.apart) return [];
  const [from, to] = trip.apart;
  return [
    `The console has no distance between ${from.label} and ${to.label}, so it cannot price this trip. Set the fare yourself.`,
  ];
};

export const fareIssues = (total: number, dispatchFare: number | null, variancePct: number | null): string[] => {
  if (dispatchFare === null) return ["Limo Anywhere sent no fare. Check the estimate before you send it."];
  if (variancePct === null || Math.abs(variancePct) <= REVIEW_VARIANCE_PCT) return [];
  return [`Dispatch quoted ${formatUsd(dispatchFare)}, but the calculated fare is ${formatUsd(total)}. Check which is right.`];
};
