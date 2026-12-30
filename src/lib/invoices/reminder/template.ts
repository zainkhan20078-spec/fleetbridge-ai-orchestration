import { BRAND } from "@/lib/config";
import type { ReminderDraft } from "@/lib/invoices/reminder/schema";
import { paymentLine, type ReminderInput, reminderLevel } from "@/lib/invoices/reminder/terms";
import { formatUsd } from "@/lib/money";
import { formatDueDay } from "@/lib/time";

export function templateReminder(input: ReminderInput): ReminderDraft {
  const level = reminderLevel(input.daysPastDue);

  const opening =
    level === "courtesy"
      ? "We write to bring a past-due balance to your attention, as we suspect it may simply be awaiting processing."
      : level === "firm"
        ? "Our records indicate that the balance below remains outstanding, and we respectfully request a confirmed remittance date."
        : "Despite earlier notices, the balance below remains outstanding. We must now request immediate remittance to keep the account in its current standing.";

  const action =
    level === "courtesy"
      ? "Kindly arrange remittance at your earliest convenience and advise us once payment has been issued."
      : level === "firm"
        ? "Kindly confirm a remittance date within five business days."
        : "Kindly remit the full balance within five business days. Absent remittance, the account will be placed on prepayment terms and we will request a call with your account executive.";

  const payment = input.paymentInstructions
    ? `${paymentLine(input)}

For remittance confirmation or a copy of the invoice, kindly contact Accounts Receivable at ${BRAND.phone} or reply to this message.`
    : paymentLine(input);

  const body = `Dear Accounts Payable, ${input.corporateName},

${opening}

We value working with ${input.corporateName}.

Invoice: ${input.invoiceNumber}${input.dueDate ? `\nOriginal due date: ${formatDueDay(input.dueDate)}` : ""}
Days past due: ${input.daysPastDue}
Balance due: ${formatUsd(input.balanceDue)} USD

${action}

${payment}

Respectfully,
Accounts Receivable
${BRAND.name}, Las Vegas, Nevada
${BRAND.phone}`;

  return {
    subject: `Outstanding Balance: Invoice ${input.invoiceNumber} (${input.daysPastDue} Days Past Due)`,
    body,
    escalation_level: level,
    recommended_actions:
      level === "final"
        ? ["Hold new reservations pending remittance", "Schedule account executive call", "Prepare prepayment terms letter"]
        : level === "firm"
          ? ["Obtain written remittance date", "Verify invoice receipt with AP"]
          : ["Confirm invoice was received", "Offer a duplicate copy of the invoice"],
    internal_note: `${input.daysPastDue} days past due, ${formatUsd(input.balanceDue)} outstanding.`,
  };
}
