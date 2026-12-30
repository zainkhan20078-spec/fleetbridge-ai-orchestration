/** Processes a stored event again under a new event id, so that it does not count as a redelivery. */
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { webhookEvents } from "@/db/schema";
import { ingestWebhook } from "@/lib/events/ingest";
import { fail } from "@/lib/http";
import { isUuid } from "@/lib/uuid";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  if (!isUuid(id)) return fail("not_found", "Event not found.", 404);
  const [event] = await db.select().from(webhookEvents).where(eq(webhookEvents.id, id)).limit(1);

  if (!event) return fail("not_found", "Event not found.", 404);

  const payload = event.payload;
  const replayBody = {
    ...payload,
    event_type: payload.event_type ?? event.eventType,
    event_id: `${event.eventId}-replay-${Date.now()}`,
  };

  const result = await ingestWebhook({
    rawBody: JSON.stringify(replayBody),
    headers: new Headers({ "content-type": "application/json" }),
    transport: "simulator",
  });

  return Response.json(
    { ...result.body, replayOf: event.id, originalEventId: event.eventId },
    { status: result.httpStatus, headers: { "Cache-Control": "no-store" } },
  );
}
