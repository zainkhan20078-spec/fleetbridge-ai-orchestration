import { desc } from "drizzle-orm";
import { db } from "@/db";
import { artifacts, invoices } from "@/db/schema";
import type { ArtifactRow } from "@/lib/drafts/artifacts";
import { reminderMetadata } from "@/lib/drafts/metadata";
import { canRedraft, isReminderFor } from "@/lib/invoices/reminders";
import { ensureSeeded } from "@/lib/seed";

export type InvoiceRow = typeof invoices.$inferSelect & { canRedraft: boolean };

/** Reminder letters for these invoices, newest first. */
export const remindersFor = async (invoiceIds: string[]): Promise<ArtifactRow[]> =>
  invoiceIds.length === 0
    ? []
    : db.select().from(artifacts).where(isReminderFor(invoiceIds)).orderBy(desc(artifacts.createdAt));

export async function listInvoices(): Promise<InvoiceRow[]> {
  await ensureSeeded();
  const rows = await db.select().from(invoices).orderBy(desc(invoices.daysPastDue)).limit(40);
  const reminders = await remindersFor(rows.map((row) => row.id));
  return rows.map((row) => ({
    ...row,
    canRedraft: canRedraft(row, reminders.filter((item) => reminderMetadata(item.metadata)?.invoiceId === row.id)),
  }));
}
