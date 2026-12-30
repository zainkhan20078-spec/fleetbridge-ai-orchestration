import { and, desc, eq, gt, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { artifacts, invoices, workflowRuns } from "@/db/schema";
import { isReminderFor, mayDraftOnRequest, REMINDER_EXISTS } from "@/lib/invoices/reminders";
import { WORKFLOW } from "@/lib/workflows/names";

/** How long a running draft holds its invoice; after that its worker is assumed dead. */
const CLAIM_MS = 5 * 60 * 1000;

/**
 * Reserves the invoice for this run before any letter is written, or says why
 * not. The row lock makes simultaneous requests decide one after the other.
 */
export const claimInvoice = (invoiceId: string, runId: string, requested: boolean): Promise<string | null> =>
  db.transaction(async (tx) => {
    const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, invoiceId)).for("update");
    if (!invoice) return "The invoice no longer exists.";

    const [drafting] = await tx
      .select({ id: workflowRuns.id })
      .from(workflowRuns)
      .where(
        and(
          eq(workflowRuns.module, WORKFLOW.invoiceReminder),
          eq(workflowRuns.status, "running"),
          ne(workflowRuns.id, runId),
          gt(workflowRuns.startedAt, new Date(Date.now() - CLAIM_MS)),
          sql`${workflowRuns.output}->>'invoiceId' = ${invoiceId}`,
        ),
      )
      .limit(1);
    if (drafting) return REMINDER_EXISTS;

    if (requested) {
      const reminders = await tx
        .select()
        .from(artifacts)
        .where(isReminderFor([invoiceId]))
        .orderBy(desc(artifacts.createdAt));
      if (!mayDraftOnRequest(invoice, reminders)) return REMINDER_EXISTS;
    } else {
      const moved = await tx
        .update(invoices)
        .set({ status: "escalated" })
        .where(and(eq(invoices.id, invoiceId), eq(invoices.status, "tracked")))
        .returning({ id: invoices.id });
      if (moved.length === 0) return "already escalated";
    }

    await tx.update(workflowRuns).set({ output: { invoiceId } }).where(eq(workflowRuns.id, runId));
    return null;
  });

/** The note on the newest reminder, when a person rejected it. */
export const rejectionNote = async (invoiceId: string): Promise<string | null> => {
  const [last] = await db
    .select()
    .from(artifacts)
    .where(isReminderFor([invoiceId]))
    .orderBy(desc(artifacts.createdAt))
    .limit(1);
  return last?.reviewStatus === "rejected" && last.reviewedBy !== "system" ? last.reviewNote : null;
};

/** Gives a sweep's claim back when no letter came of it. */
export const releaseClaim = async (invoiceId: string): Promise<void> => {
  await db
    .update(invoices)
    .set({ status: "tracked" })
    .where(and(eq(invoices.id, invoiceId), eq(invoices.status, "escalated")));
};
