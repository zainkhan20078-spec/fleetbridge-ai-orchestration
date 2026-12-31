import { z } from "zod";
import { checkAmounts } from "@/lib/claude/amounts";
import { paymentLine, type ReminderInput, reminderLevel } from "@/lib/invoices/reminder/terms";

const reminderSchema = z.object({
  subject: z.string().trim().min(4).max(180),
  body: z.string().trim().min(40),
  escalation_level: z.enum(["courtesy", "firm", "final"]),
  recommended_actions: z.array(z.string().trim()).max(6).optional().default([]),
  internal_note: z.string().trim().max(600).optional().default(""),
});

export type ReminderDraft = z.infer<typeof reminderSchema>;

export const reminderDraftSchema = (input: ReminderInput) =>
  reminderSchema.superRefine((draft, context) => {
    const line = paymentLine(input);
    if (!draft.body.includes(line)) {
      context.addIssue({ code: "custom", message: "Draft does not carry the payment sentence as supplied." });
    }
    // The operator's own instructions may name amounts, such as a wire fee.
    const written = `${draft.subject}\n${draft.body.split(line).join(" ")}`;
    checkAmounts(written, [input.balanceDue], input.balanceDue, context);
    if (draft.escalation_level !== reminderLevel(input.daysPastDue)) {
      context.addIssue({ code: "custom", message: "Escalation level does not match the days past due." });
    }
  });
