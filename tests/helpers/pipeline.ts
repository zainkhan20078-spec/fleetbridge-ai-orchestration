/** Events sent through the real intake, and the rows they leave. */
import "./db";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { artifacts, invoices, webhookEvents } from "@/db/schema";
import { reviewArtifact } from "@/lib/drafts/reviews";
import { ingestWebhook } from "@/lib/events/ingest";
import { nativeQuote } from "./fixtures";

export const send = (body: unknown) =>
  ingestWebhook({ rawBody: JSON.stringify(body), headers: new Headers(), transport: "simulator" });

export const booking = (eventId: string, ref: string, extra: Record<string, unknown> = {}) => ({
  ...nativeQuote({ reservation_id: ref, ...extra }),
  event_type: "Reservation.Created",
  event_id: eventId,
});

export const cancel = (
  eventId: string,
  ref: string,
  extra: Record<string, unknown> = {},
  type = "Reservation.Cancelled",
) => ({ event_type: type, event_id: eventId, payload: { ReservationID: ref, ...extra } });

export const paid = (eventId: string, payload: Record<string, unknown>) => ({
  event_type: "Invoice.Paid",
  event_id: eventId,
  payload,
});

export const eventRow = async (eventId: string) =>
  (await db.select().from(webhookEvents).where(eq(webhookEvents.eventId, eventId)))[0];

export const invoiceRow = async (externalId: string) =>
  (await db.select().from(invoices).where(eq(invoices.externalId, externalId)))[0];

/** Every Gmail draft, oldest first. */
export const allDrafts = () =>
  db.select().from(artifacts).where(eq(artifacts.kind, "gmail_draft")).orderBy(artifacts.createdAt);

export const draftsFor = async (eventId: string) =>
  (await allDrafts()).filter((row) => row.metadata?.providerEventId === eventId);

export const draftFor = async (eventId: string) => (await draftsFor(eventId))[0]!;

export const remindersOf = async (externalId: string) => {
  const { id } = await invoiceRow(externalId);
  return (await allDrafts()).filter((row) => row.metadata?.invoiceId === id);
};

export const latestReminderOf = async (externalId: string) => (await remindersOf(externalId)).at(-1)!;

export const approve = (id: string) => reviewArtifact(id, { decision: "approved", reviewer: "console" });

/** Long enough for two events to differ in arrival time. */
export const tick = () => new Promise((resolve) => setTimeout(resolve, 20));
