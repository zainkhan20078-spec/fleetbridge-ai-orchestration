import { and, asc, desc, eq, gt, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { artifacts, invoices, reservations } from "@/db/schema";
import type { ArtifactRow } from "@/lib/drafts/artifacts";
import { letterMetadata, reminderMetadata } from "@/lib/drafts/metadata";
import { metadataText } from "@/lib/drafts/metadata-sql";
import { remindersFor } from "@/lib/invoices/queries";
import { canRedraft, isOutdated } from "@/lib/invoices/reminders";
import { ensureSeeded } from "@/lib/seed";

export type FollowUp = { artifactId: string; name: string; reason: "cancelled" | "paid" | "changed" };

const RECENT_MS = 7 * 24 * 60 * 60 * 1000;

/** Approved letters that later events have overtaken. */
export async function getFollowUps(): Promise<FollowUp[]> {
  await ensureSeeded();
  const approved = and(eq(artifacts.kind, "gmail_draft"), eq(artifacts.reviewStatus, "approved"));

  // A cancelled trip stays listed until its pickup time has passed.
  const cancelled = await db
    .select({ artifactId: artifacts.id, name: reservations.passengerName })
    .from(artifacts)
    .innerJoin(reservations, sql`${metadataText("reservationRowId")} = ${reservations.id}::text`)
    .where(and(approved, eq(reservations.status, "cancelled"), gt(reservations.pickupDatetime, new Date())))
    .orderBy(asc(reservations.pickupDatetime));

  const billed = await db
    .select({ letter: artifacts, invoice: invoices })
    .from(artifacts)
    .innerJoin(invoices, sql`${metadataText("invoiceId")} = ${invoices.id}::text`)
    .where(and(approved, gte(artifacts.reviewedAt, new Date(Date.now() - RECENT_MS))))
    .orderBy(desc(artifacts.reviewedAt));

  const money = billed.flatMap(({ letter, invoice }): FollowUp[] => {
    const item = { artifactId: letter.id, name: invoice.corporateName };
    if (invoice.status === "resolved") {
      return letter.reviewedAt && invoice.lastEventAt > letter.reviewedAt ? [{ ...item, reason: "paid" }] : [];
    }
    const stated = reminderMetadata(letter.metadata)?.balanceDue;
    return stated !== undefined && Number(invoice.balanceDue) < stated ? [{ ...item, reason: "changed" }] : [];
  });

  return [...cancelled.map((row): FollowUp => ({ ...row, reason: "cancelled" })), ...money];
}

export type DraftContext = {
  tripCancelled: boolean;
  invoice: {
    id: string;
    paid: boolean;
    daysPastDue: number;
    balanceDue: number;
    /** The letter's days or balance no longer match the invoice. */
    outdated: boolean;
    canRedraft: boolean;
  } | null;
};

/** What has changed since a draft was written. */
export async function getDraftContext(artifact: ArtifactRow): Promise<DraftContext> {
  await ensureSeeded();
  const reservationRowId = letterMetadata(artifact.metadata)?.reservationRowId;
  const invoiceId = reminderMetadata(artifact.metadata)?.invoiceId;
  const [trip] =
    reservationRowId !== undefined
      ? await db.select({ status: reservations.status }).from(reservations).where(eq(reservations.id, reservationRowId))
      : [];
  const [invoice] =
    invoiceId !== undefined ? await db.select().from(invoices).where(eq(invoices.id, invoiceId)) : [];
  const balanceDue = invoice ? Number(invoice.balanceDue) : 0;

  return {
    tripCancelled: trip?.status === "cancelled",
    invoice: invoice
      ? {
          id: invoice.id,
          paid: invoice.status === "resolved",
          daysPastDue: invoice.daysPastDue,
          balanceDue,
          outdated: isOutdated(artifact, invoice),
          canRedraft: canRedraft(invoice, await remindersFor([invoice.id])),
        }
      : null,
  };
}
