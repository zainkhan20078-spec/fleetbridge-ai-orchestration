import { desc } from "drizzle-orm";
import { db } from "@/db";
import { communicationLogs, dispatchAudits, shifts } from "@/db/schema";
import { ensureSeeded } from "@/lib/seed";

export async function listShifts(limit = 20): Promise<Array<typeof shifts.$inferSelect>> {
  await ensureSeeded();
  return db.select().from(shifts).orderBy(desc(shifts.completedAt)).limit(limit);
}

export async function listAudits(limit = 10): Promise<Array<typeof dispatchAudits.$inferSelect>> {
  await ensureSeeded();
  return db.select().from(dispatchAudits).orderBy(desc(dispatchAudits.auditDate)).limit(limit);
}

export async function listCommunications(limit = 12): Promise<Array<typeof communicationLogs.$inferSelect>> {
  await ensureSeeded();
  return db
    .select()
    .from(communicationLogs)
    .orderBy(desc(communicationLogs.receivedAt))
    .limit(limit);
}
