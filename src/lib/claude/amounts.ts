import type { z } from "zod";

const NUMBER = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`;
const CURRENCY = String.raw`(?:dollars?\b(?!\s+Loan Center)|bucks\b|USD\b)`;
const UNITED_STATES = String.raw`(?:(?:US|U\.S\.)[ \t]*)?`;

/** Each captures the figure of one way of writing money. */
const FIGURES = [
  // $198, US$198, USD 198
  String.raw`(?:\$|\bUSD(?![a-z])\)?:?)[ \t]*(${NUMBER})`,
  // 198 dollars, 198-dollar, 198.00 USD, 198$
  String.raw`(${NUMBER})(?:[ \t]*|-)${UNITED_STATES}(?:${CURRENCY}|\$(?![ \t]?\d))`,
  // 198.00 with no sign at all. Dates, percentages, distances and clock times are not money.
  String.raw`(?<![\d.,])((?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})(?![\d%]|\.\d|[ \t]*(?:percent|miles?|hours?|[ap]\.?m\b))`,
].map((source) => new RegExp(source, "gi"));

const NUMBER_WORD =
  "(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|zero|dozen|hundred|thousand|million|billion)";

/** "ninety-eight dollars", "USD ninety". No letter of ours spells out a sum, so none is allowed. */
const SPELLED_OUT = new RegExp(
  String.raw`\b${NUMBER_WORD}(?:\s+|-)${UNITED_STATES}${CURRENCY}|\bUSD\s+${NUMBER_WORD}\b`,
  "i",
);

/** Every amount of money written in figures in `text`. */
const amountsIn = (text: string): number[] =>
  FIGURES.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => Number(match[1].replace(/,/g, ""))));

// The prompt forbids arithmetic, but a prompt is not a control: a draft with any
// other amount is rejected here and the template is used instead.
export const checkAmounts = (text: string, allowed: number[], required: number | null, context: z.RefinementCtx): void => {
  const found = amountsIn(text);
  if (SPELLED_OUT.test(text) || found.some((amount) => !allowed.includes(amount))) {
    context.addIssue({ code: "custom", message: "Draft states an amount that was not supplied." });
  }
  if (required !== null && !found.includes(required)) {
    context.addIssue({ code: "custom", message: "Draft omits the supplied total." });
  }
};
