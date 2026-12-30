import { and, eq, lt, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { webhookEvents } from "@/db/schema";
import type { WebhookEnvelope } from "@/lib/events/envelope";
import type { SignatureStatus } from "@/lib/events/signature";
import { ROUTING } from "@/lib/events/types";

const SOURCE = "limo-anywhere";

/** How long a `received` event is assumed to still have a worker on it. */
const STALE_AFTER_MS = 5 * 60 * 1000;

const sameDelivery = (eventId: string) => and(eq(webhookEvents.source, SOURCE), eq(webhookEvents.eventId, eventId));

/** An earlier delivery that failed for a passing reason, or whose worker is gone. */
const unfinished = () => {
  const staleBefore = new Date(Date.now() - STALE_AFTER_MS);
  const claimedAt = sql`coalesce(${webhookEvents.processedAt}, ${webhookEvents.receivedAt})`;
  return or(
    and(eq(webhookEvents.status, "failed"), ne(webhookEvents.routing, ROUTING.invalid)),
    and(eq(webhookEvents.status, "received"), lt(claimedAt, sql`${staleBefore.toISOString()}::timestamptz`)),
  );
};

/**
 * Inserts the event, or takes over an earlier delivery that did not finish. Returns its row id, or
 * null when there is nothing to do. Each branch is a single statement, so concurrent redeliveries
 * have one winner. While a row is `received`, `processedAt` holds the time it was last claimed.
 */
export async function claimEvent(
  envelope: WebhookEnvelope,
  signatureStatus: SignatureStatus,
  payload: Record<string, unknown>,
): Promise<string | null> {
  const values = {
    eventType: envelope.eventType,
    transport: envelope.transport,
    signatureStatus,
    status: "received",
    routing: ROUTING.pending,
    payload,
  };
  const [inserted] = await db
    .insert(webhookEvents)
    .values({ ...values, eventId: envelope.eventId, source: SOURCE, attempts: 1 })
    .onConflictDoNothing({ target: [webhookEvents.source, webhookEvents.eventId] })
    .returning({ id: webhookEvents.id });
  if (inserted) return inserted.id;

  const [reclaimed] = await db
    .update(webhookEvents)
    .set({ ...values, error: null, processedAt: new Date(), attempts: sql`${webhookEvents.attempts} + 1` })
    .where(and(sameDelivery(envelope.eventId), unfinished()))
    .returning({ id: webhookEvents.id });
  return reclaimed?.id ?? null;
}

export async function findDelivery(eventId: string): Promise<{ id: string; status: string } | undefined> {
  const [existing] = await db
    .select({ id: webhookEvents.id, status: webhookEvents.status })
    .from(webhookEvents)
    .where(sameDelivery(eventId))
    .limit(1);
  return existing;
}
