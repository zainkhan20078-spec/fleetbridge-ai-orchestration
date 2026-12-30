import { describe, expect, it } from "vitest";
import { LAS_AIRPORT_XML } from "@/lib/knowledge/default-documents";

describe("airport guide", () => {
  const airlines = (terminal: string) =>
    LAS_AIRPORT_XML.match(new RegExp(`name="${terminal}" airlines="([^"]+)"`))![1].split(", ");

  it("lists the airport's own terminals", () => {
    expect(airlines("Terminal 1")).toEqual(["Allegiant", "American", "Delta", "Southwest", "Sun Country"]);
    expect(airlines("Terminal 3")).toHaveLength(27);
    expect(airlines("Terminal 3")).toEqual(expect.arrayContaining(["Frontier", "United", "Alaska", "WestJet"]));
    expect(LAS_AIRPORT_XML).not.toContain("Spirit");
    expect(LAS_AIRPORT_XML).toContain("harryreidairport.com/flights/airlines");
  });
});
