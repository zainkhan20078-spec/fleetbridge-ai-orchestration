import { z } from "zod";
import { isLasAirport } from "@/lib/bookings/airport";
import { locationSchema } from "@/lib/events/schema";
import type { NormalizedLocation } from "@/lib/events/types";

export const normalizeLocation = (value: z.infer<typeof locationSchema>): NormalizedLocation => {
  if (typeof value === "string") {
    return {
      raw: value,
      line1: value,
      city: "",
      state: "NV",
      postalCode: null,
      airportCode: isLasAirport(value) ? "LAS" : null,
    };
  }
  const line1 = value.line1 ?? value.line_1 ?? value.address ?? "";
  const city = value.city ?? "";
  const state = value.state ?? "NV";
  const postalCode = value.postal_code ?? value.postalCode ?? null;
  const airport = value.airport_code ?? value.airportCode ?? value.airport ?? null;
  const rendered = [line1, city, state].filter(Boolean).join(", ");
  const isLas = airport?.toUpperCase() === "LAS" || isLasAirport(rendered);
  return {
    // Pricing and letters only see `raw`, so the structured code has to survive into it.
    raw: isLas && !isLasAirport(rendered) ? `${rendered} (LAS)` : rendered,
    line1,
    city,
    state,
    postalCode,
    airportCode: isLas ? "LAS" : airport,
  };
};
