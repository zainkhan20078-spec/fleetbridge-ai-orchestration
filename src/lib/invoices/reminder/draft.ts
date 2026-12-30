import type { invoices } from "@/db/schema";
import type { ClaudeMeta } from "@/lib/claude/client";
import { WORKFLOW_CONFIG } from "@/lib/config";
import { rejectionNote } from "@/lib/invoices/reminder/claim";
import { buildReminderPrompt } from "@/lib/invoices/reminder/prompt";
import { type ReminderDraft, reminderDraftSchema } from "@/lib/invoices/reminder/schema";
import { templateReminder } from "@/lib/invoices/reminder/template";
import type { ReminderInput } from "@/lib/invoices/reminder/terms";
import { askClaude, type Progress } from "@/lib/workflows/claude-step";

const NO_PAYMENT_DETAILS = "No payment instructions are set, so this letter does not say how to pay.";

const NOTE_NOT_APPLIED =
  "The last reminder was rejected and this template cannot act on the note. Edit the letter before you send it.";

export type WrittenReminder = {
  facts: ReminderInput;
  draft: ReminderDraft;
  meta: ClaudeMeta;
  riskFlags: string[];
  notes: string[];
};

const factsOf = async (invoice: typeof invoices.$inferSelect): Promise<ReminderInput> => ({
  corporateName: invoice.corporateName,
  billingContactEmail: invoice.billingContactEmail,
  invoiceNumber: invoice.invoiceNumber,
  balanceDue: Number.parseFloat(invoice.balanceDue),
  daysPastDue: invoice.daysPastDue,
  dueDate: invoice.dueDate ? invoice.dueDate.toISOString() : null,
  paymentInstructions: WORKFLOW_CONFIG.paymentInstructions || null,
  reviewerNote: await rejectionNote(invoice.id),
});

export async function draftReminder(
  invoice: typeof invoices.$inferSelect,
  progress: Progress,
): Promise<WrittenReminder> {
  const facts = await factsOf(invoice);
  const { data: draft, meta } = await askClaude<ReminderDraft>(progress, {
    prompt: buildReminderPrompt(facts),
    schema: reminderDraftSchema(facts),
    fallback: () => templateReminder(facts),
    maxTokens: 1400,
  });
  const riskFlags = facts.reviewerNote && meta.mode !== "live" ? [NOTE_NOT_APPLIED] : [];
  // Not a warning on each letter: with the setting empty every reminder would be flagged.
  const notes = facts.paymentInstructions ? [] : [NO_PAYMENT_DETAILS];
  return { facts, draft, meta, riskFlags, notes };
}
