import { describe, expect, it } from "vitest";
import { z } from "zod";
import { checkAmounts } from "@/lib/claude/amounts";

const problems = (text: string, allowed: number[] = [], required: number | null = null): string[] =>
  z
    .string()
    .superRefine((value, context) => checkAmounts(value, allowed, required, context))
    .safeParse(text)
    .error?.issues.map((issue) => issue.message) ?? [];

const NOT_SUPPLIED = "Draft states an amount that was not supplied.";

describe("money that was not supplied", () => {
  it.each([
    "$198.00",
    "$ 198",
    "US$198",
    "US $198.00",
    "198.00 USD",
    "198 usd",
    "USD 198",
    "USD198.00",
    "Amount (USD): 198",
    "198 dollars",
    "198 Dollars",
    "1 dollar",
    "a 198-dollar charge",
    "198 US dollars",
    "198 U.S. dollars",
    "198 bucks",
    "198$",
    "198.00 $",
    "$1,198.00",
    "1,198 dollars",
    "USD 1,198.50",
    "The total is 198.00.",
    "Total: 1,198.00",
    "one hundred ninety-eight dollars",
    "One Hundred and Ninety Eight Dollars",
    "a hundred dollars",
    "two thousand US dollars",
    "fifty bucks",
    "twelve-dollar fee",
    "ninety USD",
    "USD ninety",
    "a dozen dollars",
    "two billion dollars",
    "zero dollars",
  ])("is rejected: %s", (text) => {
    expect(problems(`We ask ${text} today`, [135.6])).toContain(NOT_SUPPLIED);
  });
});

describe("numbers that are not money", () => {
  it.each([
    "Wednesday, March 10, 2027 at 10:30 AM PST",
    "12/30/2026, 30.12.2026 and 2027-03-10",
    "Please call (702) 555-0140 or +1 702 555 0188.",
    "3131 S Las Vegas Blvd, Las Vegas, NV 89109",
    "Invoice PSS-2026-0391, reference RES-1A2B3C",
    "Flight DL1042 into Terminal 3",
    "The balance is 83 days past due.",
    "2 passengers and 3 bags",
    "A 20% gratuity, or 20.00% of the subtotal",
    "3.5 statute miles / 15 minutes",
    "Version 2026.1",
    "Pickup at the Dollar Loan Center",
    "Every one of our chauffeurs",
    "Within five business days",
    "One or two of our desks",
  ])("is left alone: %s", (text) => {
    expect(problems(text)).toEqual([]);
  });
});

describe("the supplied amounts", () => {
  const allowed = [95, 12, 6, 22.6, 135.6, 8420.5];

  it.each([
    "Total: $135.60 USD, inclusive of gratuity.",
    "Airport flat rate: $95.00\nLAS airport fee: $12.00\nFuel surcharge: $6.00\nGratuity (20%): $22.60",
    "Balance due: $8,420.50 USD\n47 days past due",
    "135.60 USD",
    "The sum of 8,420.50 is outstanding.",
  ])("are allowed: %s", (text) => {
    expect(problems(text, allowed)).toEqual([]);
  });

  it("still requires the total", () => {
    expect(problems("$95.00", allowed, 135.6)).toEqual(["Draft omits the supplied total."]);
    expect(problems("Total $135.60 USD", allowed, 135.6)).toEqual([]);
  });
});
