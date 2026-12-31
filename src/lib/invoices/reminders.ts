import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { artifacts, invoices } from "@/db/schema";
import { WORKFLOW_CONFIG } from "@/lib/config";
import { reminderMetadata } from "@/lib/drafts/metadata";
import { metadataText } from "@/lib/drafts/metadata-sql";

type Reminder = Pick<typeof artifacts.$inferSelect, "reviewStatus" | "reviewedBy" | "metadata">;

type Owed = Pick<typeof invoices.$inferSelect, "status" | "balanceDue" | "daysPastDue">;

export const REMINDER_EXISTS = "This invoice already has a reminder waiting or approved. Open Drafts to see it.";

/** The letter's days or balance no longer match the invoice. */
export const isOutdated = (reminder: Pick<Reminder, "metadata">, invoice: Owed): boolean => {
  const written = reminderMetadata(reminder.metadata);
  return written?.daysPastDue !== invoice.daysPastDue || written?.balanceDue !== Number(invoice.balanceDue);
};

export const isReminderFor = (invoiceIds: string[]) =>
  and(eq(artifacts.kind, "gmail_draft"), inArray(metadataText("invoiceId"), invoiceIds));

/** Whether a new reminder may be offered. `reminders` are this invoice's, newest first. */
export const canRedraft = (invoice: Owed, reminders: Reminder[]): boolean => {
  if (invoice.status !== "escalated" || Number(invoice.balanceDue) <= 0) return false;
  if (invoice.daysPastDue <= WORKFLOW_CONFIG.reminderAfterDays) return false;
  const rejectedByPerson = reminders[0]?.reviewStatus === "rejected" && reminders[0].reviewedBy !== "system";
  return rejectedByPerson || !reminders.some((item) => item.reviewStatus === "pending" || item.reviewStatus === "approved");
};

/** Whether a request for a letter is accepted. An outdated pending one may always be replaced. */
export const mayDraftOnRequest = (invoice: Owed, reminders: Reminder[]): boolean =>
  invoice.status !== "escalated" ||
  canRedraft(invoice, reminders) ||
  (reminders[0]?.reviewStatus === "pending" && isOutdated(reminders[0], invoice));

/** A reminder for a paid or re-drafted invoice must not remain approvable. */
export const closePendingReminders = async (
  executor: Pick<typeof db, "update">,
  invoiceId: string,
  note = "Closed automatically: the invoice was marked as paid.",
): Promise<void> => {
  await executor
    .update(artifacts)
    .set({
      reviewStatus: "rejected",
      reviewedBy: "system",
      reviewNote: note,
      reviewedAt: new Date(),
    })
    .where(and(isReminderFor([invoiceId]), eq(artifacts.reviewStatus, "pending")));
};
