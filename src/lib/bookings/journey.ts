import { isLasAirport } from "@/lib/bookings/airport";
import { type Area, CONVENTION, CONVENTION_NAMES, findArea } from "@/lib/bookings/places";

export type Route = {
  airportInvolved: boolean;
  convention: boolean;
  unknown: string[];
  /** Both ends are the airport, which no transfer rate describes. */
  airportBothEnds: boolean;
  area: Area | undefined;
  /** Two areas with no known distance between them. */
  apart: Area[] | null;
};

export const resolveRoute = (pickup: string, dropoff: string): Route => {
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
    airportBothEnds: ends.every((end) => end.airport),
    // The farther end, so that a route costs the same in both directions.
    area: convention && areas.includes(CONVENTION) ? CONVENTION : [...areas].sort((a, b) => b.miles - a.miles)[0],
    // Catalogued miles are from the airport, so they say nothing about two other areas.
    apart: !airportInvolved && !convention && areas.length === 2 && areas[0] !== areas[1] ? areas : null,
  };
};
