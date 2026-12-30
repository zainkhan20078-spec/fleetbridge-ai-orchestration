import { and, eq, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { artifacts, invoices } from "@/db/schema";

export type MarkPaidResult =
  | { ok: true; invoice: typeof invoices.$inferSelect }
  | { ok: false; reason: "not_found" | "already_paid" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A reminder for a paid invoice must not remain approvable. */
export const closePendingReminders = async (executor: Pick<typeof db, "update">, invoiceId: string): Promise<void> => {
  await executor
    .update(artifacts)
    .set({
      reviewStatus: "rejected",
      reviewedBy: "system",
      reviewNote: "Closed automatically: the invoice was marked as paid.",
      reviewedAt: new Date(),
    })
    .where(
      and(
        eq(artifacts.kind, "gmail_draft"),
        eq(artifacts.reviewStatus, "pending"),
        sql`${artifacts.metadata}->>'invoiceId' = ${invoiceId}`,
      ),
    );
};

/** Resolves a receivable, which removes it from the balance and from further reminders. */
export async function markInvoicePaid(id: string): Promise<MarkPaidResult> {
  if (!UUID.test(id)) return { ok: false, reason: "not_found" };

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(invoices)
      .set({ status: "resolved", lastEventAt: new Date() })
      .where(and(eq(invoices.id, id), ne(invoices.status, "resolved")))
      .returning();
    if (row) await closePendingReminders(tx, id);
    return row;
  });
  if (updated) return { ok: true, invoice: updated };

  const [existing] = await db.select({ id: invoices.id }).from(invoices).where(eq(invoices.id, id)).limit(1);
  return { ok: false, reason: existing ? "already_paid" : "not_found" };
}
