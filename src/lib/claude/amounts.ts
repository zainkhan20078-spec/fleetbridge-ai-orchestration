import { z } from "zod";

/** Every dollar amount in `text`, as numbers. */
const amountsIn = (text: string): number[] =>
  [...text.matchAll(/\$\s?(\d[\d,]*(?:\.\d+)?)/g)].map((match) => Number(match[1].replace(/,/g, "")));

// The prompt forbids arithmetic, but a prompt is not a control: a draft with any
// other amount is rejected here and the template is used instead.
export const checkAmounts = (text: string, allowed: number[], required: number | null, context: z.RefinementCtx): void => {
  const found = amountsIn(text);
  if (found.some((amount) => !allowed.includes(amount))) {
    context.addIssue({ code: "custom", message: "Draft states an amount that was not supplied." });
  }
  if (required !== null && !found.includes(required)) {
    context.addIssue({ code: "custom", message: "Draft omits the supplied total." });
  }
};
