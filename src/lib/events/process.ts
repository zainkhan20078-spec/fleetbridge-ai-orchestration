import { eq } from "drizzle-orm";
import { db } from "@/db";
import { toJsonRecord } from "@/db/query";
import { webhookEvents } from "@/db/schema";
import type { WebhookEnvelope } from "@/lib/events/envelope";
import { handleEvent } from "@/lib/events/handle";
import { normalizeEvent } from "@/lib/events/normalize";
import { accepted, failed, type IngestResult } from "@/lib/events/responses";
import type { SignatureStatus } from "@/lib/events/signature";
import { EventValidationError, ROUTING } from "@/lib/events/types";

const update = (eventRowId: string, patch: Partial<typeof webhookEvents.$inferInsert>) =>
  db.update(webhookEvents).set(patch).where(eq(webhookEvents.id, eventRowId));

/** What the console shows for a rejected event: each field and what is wrong with it. */
const fieldProblems = (error: EventValidationError): string =>
  error.issues
    .map(({ path, message }) => `${path}: ${/received undefined/.test(message) ? "Is missing." : message}`)
    .join("; ");

const recordFailure = async (eventRowId: string, error: unknown): Promise<void> => {
  const invalid = error instanceof EventValidationError;
  const message = error instanceof Error ? error.message : String(error);
  const stored = invalid ? fieldProblems(error) : message;
  const routing = invalid ? ROUTING.invalid : ROUTING.none;
  await update(eventRowId, { status: "failed", error: stored.slice(0, 1200), routing, processedAt: new Date() });
};

/** Runs a claimed event's workflow and records how it ended. */
export async function processEvent(
  eventRowId: string,
  envelope: WebhookEnvelope,
  signature: SignatureStatus,
): Promise<IngestResult> {
  const { eventId, eventType } = envelope;
  const identity = { eventId, eventRowId, eventType };
  try {
    const event = normalizeEvent(eventType, envelope.payload);
    // Saved first: a booking or past-due event running alongside looks for it.
    if (event.kind === "cancellation" || event.kind === "payment") {
      await update(eventRowId, { normalized: toJsonRecord(event) });
    }
    const outcome = await handleEvent(event, eventId);
    const normalized = toJsonRecord({ ...event, ...outcome.matched });
    await update(eventRowId, { status: "processed", routing: outcome.routed, normalized, processedAt: new Date() });
    return accepted(identity, envelope, signature, outcome);
  } catch (error) {
    if (!(error instanceof EventValidationError)) {
      console.error("[events] processing failed", { eventId, eventType }, error);
    }
    await recordFailure(eventRowId, error);
    return failed(identity, error);
  }
}
