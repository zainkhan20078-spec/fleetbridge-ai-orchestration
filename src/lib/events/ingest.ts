import { toJsonRecord } from "@/db/query";
import { claimEvent, findDelivery } from "@/lib/events/claim";
import { processEvent } from "@/lib/events/process";
import { type Delivery, readDelivery } from "@/lib/events/request";
import { duplicate, type IngestResult } from "@/lib/events/responses";

export async function ingestWebhook(delivery: Delivery): Promise<IngestResult> {
  const read = readDelivery(delivery);
  if (read.refusal) return read.refusal;

  const { envelope, signature, body } = read;
  const eventRowId = await claimEvent(envelope, signature, toJsonRecord(body));
  if (!eventRowId) return duplicate(envelope.eventId, await findDelivery(envelope.eventId));
  return processEvent(eventRowId, envelope, signature);
}
