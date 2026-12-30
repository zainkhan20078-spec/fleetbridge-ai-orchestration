import { eq } from "drizzle-orm";
import { db } from "@/db";
import { webhookEvents } from "@/db/schema";

const REPLAY_SUFFIX = /(-replay-\d+)+$/;

/** When an event first arrived: a replay stands for the original, not for today. */
export const firstReceived = async (eventId: string): Promise<Date> => {
  const [original] = await db
    .select({ receivedAt: webhookEvents.receivedAt })
    .from(webhookEvents)
    .where(eq(webhookEvents.eventId, eventId.replace(REPLAY_SUFFIX, "")))
    .limit(1);
  return original?.receivedAt ?? new Date();
};
