import { and, count, desc, eq, gte, inArray, type SQL, sql } from "drizzle-orm";
import { db } from "@/db";
import { artifacts, communicationLogs, reservations, shifts, webhookEvents } from "@/db/schema";
import type { AuditBatch } from "@/lib/audit/prompt";
import { WORKFLOW_CONFIG } from "@/lib/config";
import { ROUTING } from "@/lib/events/types";
import { resolveChannel } from "@/lib/integrations/slack";

const inboundMessage = (row: typeof communicationLogs.$inferSelect) => ({
  customer_name: row.customerName,
  subject: row.subject,
  content: row.content,
  response_time_seconds: row.responseTimeSeconds,
  received_at: row.receivedAt.toISOString(),
});

const messagesSince = async (since: Date) => {
  const rows = await db
    .select()
    .from(communicationLogs)
    .where(gte(communicationLogs.receivedAt, since))
    .orderBy(desc(communicationLogs.receivedAt))
    .limit(150);
  return {
    inquiries: rows.filter((row) => row.channel === "email").map((row) => ({ channel: row.channel, ...inboundMessage(row) })),
    phone_transcripts: rows.filter((row) => row.channel === "phone").map(inboundMessage),
  };
};

const shiftsSince = async (since: Date) => {
  const rows = await db.select().from(shifts).where(gte(shifts.completedAt, since)).orderBy(desc(shifts.completedAt)).limit(80);
  return rows.map((row) => ({
    driver_id: row.driverId,
    driver_name: row.driverName,
    trips_completed: row.tripsCompleted,
    total_revenue: Number.parseFloat(row.totalRevenue),
    incident_flags: row.incidentFlags,
    completed_at: row.completedAt.toISOString(),
  }));
};

/** Summed over the whole window, not over the capped lists. */
const totalsSince = async (since: Date): Promise<AuditBatch["totals"]> => {
  const [[work], [messages]] = await Promise.all([
    db
      .select({
        trips: sql<number>`coalesce(sum(${shifts.tripsCompleted}), 0)`.mapWith(Number),
        revenue: sql<number>`coalesce(sum(${shifts.totalRevenue}), 0)`.mapWith(Number),
      })
      .from(shifts)
      .where(gte(shifts.completedAt, since)),
    db
      .select({
        inquiries: count(),
        averageSeconds: sql<number>`coalesce(round(avg(${communicationLogs.responseTimeSeconds})), 0)`.mapWith(Number),
      })
      .from(communicationLogs)
      .where(and(gte(communicationLogs.receivedAt, since), inArray(communicationLogs.channel, ["email", "phone"]))),
  ]);
  return {
    total_trips: work.trips,
    revenue: work.revenue,
    inquiries: messages.inquiries,
    average_response_seconds: messages.averageSeconds,
  };
};

/** `count(*)` of the rows that match, as a number. */
const countWhere = (condition: SQL | undefined) => sql<number>`count(*) filter (where ${condition})`.mapWith(Number);

const activitySince = async (since: Date): Promise<AuditBatch["operational_context"]> => {
  const recentDraft = gte(artifacts.createdAt, since);
  const recentEvent = gte(webhookEvents.receivedAt, since);
  const failed = and(eq(webhookEvents.status, "failed"), recentEvent);
  const [[quotes], [sent], [events]] = await Promise.all([
    db.select({ processed: count() }).from(reservations).where(gte(reservations.createdAt, since)),
    db
      .select({
        drafts: countWhere(and(eq(artifacts.kind, "gmail_draft"), recentDraft)),
        reminderAlerts: countWhere(
          and(eq(artifacts.kind, "slack_message"), eq(artifacts.target, resolveChannel("ar")), recentDraft),
        ),
      })
      .from(artifacts),
    db
      .select({ failed: countWhere(failed), invalid: countWhere(and(failed, eq(webhookEvents.routing, ROUTING.invalid))) })
      .from(webhookEvents),
  ]);
  return {
    quotes_processed: quotes.processed,
    drafts_created: sent.drafts,
    ar_escalations: sent.reminderAlerts,
    failed_events: events.failed,
    invalid_events: events.invalid,
  };
};

/** Everything the audit reads, over the trailing window. */
export async function buildAuditBatch(lookbackHours = WORKFLOW_CONFIG.auditLookbackHours): Promise<AuditBatch> {
  const since = new Date(Date.now() - lookbackHours * 60 * 60 * 1000);
  const until = new Date();
  const [messages, shiftRows, totals, activity] = await Promise.all([
    messagesSince(since),
    shiftsSince(since),
    totalsSince(since),
    activitySince(since),
  ]);
  return {
    windowStart: since.toISOString(),
    windowEnd: until.toISOString(),
    ...messages,
    shifts: shiftRows,
    totals,
    operational_context: activity,
  };
}
