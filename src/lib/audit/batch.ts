import { and, count, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { artifacts, communicationLogs, reservations, shifts, webhookEvents } from "@/db/schema";
import type { AuditBatch } from "@/lib/audit/prompt";
import { WORKFLOW_CONFIG } from "@/lib/config";
import { ROUTING } from "@/lib/events/types";
import { resolveChannel } from "@/lib/integrations/slack";

/** Everything the audit reads, over the trailing window. */
export async function buildAuditBatch(lookbackHours = WORKFLOW_CONFIG.auditLookbackHours): Promise<AuditBatch> {
  const since = new Date(Date.now() - lookbackHours * 60 * 60 * 1000);
  const until = new Date();
  const arChannel = resolveChannel("ar");

  const [comms, shiftRows, quoteCount, draftCount, arCount, failedCount, shiftTotals, commTotals, invalidCount] = await Promise.all([
    db
      .select()
      .from(communicationLogs)
      .where(gte(communicationLogs.receivedAt, since))
      .orderBy(desc(communicationLogs.receivedAt))
      .limit(150),
    db.select().from(shifts).where(gte(shifts.completedAt, since)).orderBy(desc(shifts.completedAt)).limit(80),
    db
      .select({ value: count() })
      .from(reservations)
      .where(gte(reservations.createdAt, since)),
    db
      .select({ value: count() })
      .from(artifacts)
      .where(and(eq(artifacts.kind, "gmail_draft"), gte(artifacts.createdAt, since))),
    db
      .select({ value: count() })
      .from(artifacts)
      .where(
        and(
          eq(artifacts.kind, "slack_message"),
          eq(artifacts.target, arChannel),
          gte(artifacts.createdAt, since),
        ),
      ),
    db
      .select({ value: count() })
      .from(webhookEvents)
      .where(and(eq(webhookEvents.status, "failed"), gte(webhookEvents.receivedAt, since))),
    db
      .select({
        trips: sql<string>`coalesce(sum(${shifts.tripsCompleted}), 0)`,
        revenue: sql<string>`coalesce(sum(${shifts.totalRevenue}), 0)`,
      })
      .from(shifts)
      .where(gte(shifts.completedAt, since)),
    db
      .select({
        value: count(),
        averageSeconds: sql<string>`coalesce(round(avg(${communicationLogs.responseTimeSeconds})), 0)`,
      })
      .from(communicationLogs)
      .where(and(gte(communicationLogs.receivedAt, since), inArray(communicationLogs.channel, ["email", "phone"]))),
    db
      .select({ value: count() })
      .from(webhookEvents)
      .where(
        and(eq(webhookEvents.status, "failed"), eq(webhookEvents.routing, ROUTING.invalid), gte(webhookEvents.receivedAt, since)),
      ),
  ]);

  return {
    windowStart: since.toISOString(),
    windowEnd: until.toISOString(),
    inquiries: comms
      .filter((row) => row.channel === "email")
      .map((row) => ({
        channel: row.channel,
        customer_name: row.customerName,
        subject: row.subject,
        content: row.content,
        response_time_seconds: row.responseTimeSeconds,
        received_at: row.receivedAt.toISOString(),
      })),
    phone_transcripts: comms
      .filter((row) => row.channel === "phone")
      .map((row) => ({
        customer_name: row.customerName,
        subject: row.subject,
        content: row.content,
        response_time_seconds: row.responseTimeSeconds,
        received_at: row.receivedAt.toISOString(),
      })),
    shifts: shiftRows.map((row) => ({
      driver_id: row.driverId,
      driver_name: row.driverName,
      trips_completed: row.tripsCompleted,
      total_revenue: Number.parseFloat(row.totalRevenue),
      incident_flags: row.incidentFlags,
      completed_at: row.completedAt.toISOString(),
    })),
    totals: {
      total_trips: Number(shiftTotals[0].trips),
      revenue: Number(shiftTotals[0].revenue),
      inquiries: commTotals[0].value,
      average_response_seconds: Number(commTotals[0].averageSeconds),
    },
    operational_context: {
      quotes_processed: quoteCount[0]?.value ?? 0,
      drafts_created: draftCount[0]?.value ?? 0,
      ar_escalations: arCount[0]?.value ?? 0,
      failed_events: failedCount[0]?.value ?? 0,
      invalid_events: invalidCount[0]?.value ?? 0,
    },
  };
}
