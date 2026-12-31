import { eq } from "drizzle-orm";
import { db } from "@/db";
import { invoices } from "@/db/schema";
import { type ArtifactRow, recordArtifact } from "@/lib/drafts/artifacts";
import type { DeliveryResult } from "@/lib/integrations/google/auth";
import type { WrittenReminder } from "@/lib/invoices/reminder/draft";
import { closePendingReminders } from "@/lib/invoices/reminders";
import { WORKFLOW } from "@/lib/workflows/names";

const reminderRecord = (
  runId: string,
  invoiceId: string,
  { facts, draft, meta, riskFlags, notes }: WrittenReminder,
  delivery: DeliveryResult,
): Parameters<typeof recordArtifact>[0] => ({
  runId,
  kind: "gmail_draft",
  provider: "google",
  target: delivery.target,
  title: draft.subject,
  body: draft.body,
  reference: delivery.reference,
  url: delivery.url,
  mode: delivery.mode,
  metadata: {
    module: WORKFLOW.invoiceReminder,
    escalationLevel: draft.escalation_level,
    invoiceId,
    invoiceNumber: facts.invoiceNumber,
    corporateName: facts.corporateName,
    balanceDue: facts.balanceDue,
    daysPastDue: facts.daysPastDue,
    recipient: facts.billingContactEmail,
    recommendedActions: draft.recommended_actions ?? [],
    riskFlags,
    notes,
    claudeMode: meta.mode,
    model: meta.model,
    inputTokens: meta.inputTokens,
    outputTokens: meta.outputTokens,
  },
});

/** The row lock makes simultaneous requests queue, so only the later letter stays pending. */
export const saveReminder = (
  runId: string,
  invoiceId: string,
  written: WrittenReminder,
  delivery: DeliveryResult,
): Promise<ArtifactRow> =>
  db.transaction(async (tx) => {
    const [row] = await tx.select({ status: invoices.status }).from(invoices).where(eq(invoices.id, invoiceId)).for("update");
    // A payment recorded while the letter was being drafted wins.
    const paid = row?.status === "resolved";
    if (!paid) await closePendingReminders(tx, invoiceId, "Closed automatically: replaced by a newer reminder.");
    const record = reminderRecord(runId, invoiceId, written, delivery);
    const artifact = await recordArtifact({ ...record, createdAt: new Date() }, tx);
    // That payment came before this draft existed, so it could not close it.
    if (paid) await closePendingReminders(tx, invoiceId);
    else {
      await tx.update(invoices).set({ status: "escalated", lastEventAt: new Date() }).where(eq(invoices.id, invoiceId));
    }
    return artifact;
  });
