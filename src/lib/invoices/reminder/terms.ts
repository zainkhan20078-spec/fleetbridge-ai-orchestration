import { BRAND } from "@/lib/config";
import type { ReminderDraft } from "@/lib/invoices/reminder/schema";

export type ReminderInput = {
  corporateName: string;
  billingContactEmail: string;
  invoiceNumber: string;
  balanceDue: number;
  daysPastDue: number;
  dueDate: string | null;
  /** The operator's own wording. Without it no letter describes a way to pay. */
  paymentInstructions?: string | null;
  /** Why the controller rejected the last reminder. */
  reviewerNote?: string | null;
};

export const paymentLine = (input: ReminderInput): string =>
  input.paymentInstructions
    ? `How to pay: ${input.paymentInstructions}`
    : `To arrange payment, call ${BRAND.phone} or reply to this message.`;

export const reminderLevel = (daysPastDue: number): ReminderDraft["escalation_level"] =>
  daysPastDue <= 45 ? "courtesy" : daysPastDue <= 75 ? "firm" : "final";
