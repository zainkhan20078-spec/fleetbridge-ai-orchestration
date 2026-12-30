import { resolveRoute, type Route } from "@/lib/bookings/journey";
import { CONVENTION } from "@/lib/bookings/places";

/** A pickup and drop-off with what the booking says about how it is hired. */
export type Trip = Route & {
  hourly: boolean;
  requestedHours: number;
  /** False when the console has no basis for a fare. */
  priceable: boolean;
  /** Set only where the catalogued miles are true of this trip. */
  miles: { distance: number; minutes: number } | null;
};

export const readTrip = (pickup: string, dropoff: string, tripType: string): Trip => {
  const route = resolveRoute(pickup, dropoff);
  const hourly = /hour|disposal|as.?directed/.test(tripType.toLowerCase());
  // Hourly hire is billed by time, so it needs no distance.
  const priceable = hourly || (route.unknown.length === 0 && !route.apart && !route.airportBothEnds);
  // Miles are only known from the airport and on the published convention run.
  const measured =
    !hourly &&
    priceable &&
    (route.airportInvolved ? route.area !== CONVENTION : route.convention && route.area === CONVENTION);
  return {
    ...route,
    hourly,
    requestedHours: Number(tripType.match(/(\d+)\s*-?\s*hour/i)?.[1] ?? 0),
    priceable,
    miles: measured ? { distance: route.area?.miles ?? 0, minutes: route.area?.minutes ?? 0 } : null,
  };
};
