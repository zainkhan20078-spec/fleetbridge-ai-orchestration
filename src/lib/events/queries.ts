import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { rowLimit, search } from "@/db/query";
import { artifacts, invoices, reservations, webhookEvents, workflowRuns } from "@/db/schema";
import type { ArtifactRow } from "@/lib/drafts/artifacts";
import { metadataText } from "@/lib/drafts/metadata-sql";
import { ROUTING } from "@/lib/events/types";
import { ensureSeeded } from "@/lib/seed";
import type { RunRow } from "@/lib/workflows/runs";

export type EventRow = typeof webhookEvents.$inferSelect;

export async function listEvents(
  filter: { limit?: number; status?: string; eventType?: string; q?: string } = {},
): Promise<EventRow[]> {
  await ensureSeeded();
  return db
    .select()
    .from(webhookEvents)
    .where(
      and(
        filter.status ? eq(webhookEvents.status, filter.status) : undefined,
        filter.eventType ? eq(webhookEvents.eventType, filter.eventType) : undefined,
        search(filter.q, [
          webhookEvents.eventId,
          webhookEvents.eventType,
          webhookEvents.error,
          sql`${webhookEvents.payload}::text`,
        ]),
      ),
    )
    .orderBy(desc(webhookEvents.receivedAt))
    .limit(rowLimit(filter.limit, 40));
}

type RelatedRecord = { kind: "booking" | "invoice"; name: string; artifactId: string | null };

const newestLetter = async (key: "reservationRowId" | "invoiceId", id: string): Promise<string | null> => {
  const [letter] = await db
    .select({ id: artifacts.id })
    .from(artifacts)
    .where(and(eq(artifacts.kind, "gmail_draft"), eq(metadataText(key), id)))
    .orderBy(desc(artifacts.createdAt))
    .limit(1);
  return letter?.id ?? null;
};

/** The booking or invoice an event is about, so that the event page can lead to it. */
const relatedRecord = async (event: EventRow): Promise<RelatedRecord | null> => {
  const data = event.normalized;
  if (!data || event.routing === ROUTING.noMatch) return null;

  if (data.kind === "quote" || data.kind === "cancellation") {
    const [trip] = await db
      .select({ id: reservations.id, name: reservations.passengerName })
      .from(reservations)
      .where(
        data.kind === "quote"
          ? eq(reservations.eventId, event.eventId)
          : eq(reservations.externalId, String(data.externalId)),
      )
      .orderBy(desc(reservations.createdAt))
      .limit(1);
    return trip ? { kind: "booking", name: trip.name, artifactId: await newestLetter("reservationRowId", trip.id) } : null;
  }

  // Events stored before `invoiceRowId` carry only the reference.
  const match =
    typeof data.invoiceRowId === "string"
      ? eq(invoices.id, data.invoiceRowId)
      : data.kind === "invoice"
        ? eq(invoices.externalId, String(data.externalId))
        : null;
  if (!match) return null;
  const [invoice] = await db.select().from(invoices).where(match).limit(1);
  return invoice
    ? { kind: "invoice", name: invoice.corporateName, artifactId: await newestLetter("invoiceId", invoice.id) }
    : null;
};

export async function getEvent(id: string): Promise<{
  related: RelatedRecord | null;
  event: EventRow | null;
  runs: RunRow[];
  artifacts: ArtifactRow[];
}> {
  await ensureSeeded();
  const [event] = await db.select().from(webhookEvents).where(eq(webhookEvents.id, id)).limit(1);
  if (!event) return { event: null, runs: [], artifacts: [], related: null };
  const runs = await db
    .select()
    .from(workflowRuns)
    .where(eq(workflowRuns.eventId, event.eventId))
    .orderBy(desc(workflowRuns.startedAt));
  const runIds = runs.map((run) => run.id);
  const relatedArtifacts =
    runIds.length > 0
      ? await db
          .select()
          .from(artifacts)
          .where(inArray(artifacts.runId, runIds))
          .orderBy(desc(artifacts.createdAt))
      : [];
  return { event, runs, artifacts: relatedArtifacts, related: await relatedRecord(event) };
}
