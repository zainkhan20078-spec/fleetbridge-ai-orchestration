/**
 * Read model for the operations console. All queries are intentionally explicit
 * so the dashboard cost stays predictable as volume grows.
 */
import { and, asc, count, desc, eq, gt, gte, ilike, inArray, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { db } from "@/db";
import {
  artifacts,
  communicationLogs,
  dispatchAudits,
  invoices,
  knowledgeDocuments,
  knowledgeRevisions,
  pricingRules,
  reservations,
  shifts,
  webhookEvents,
  workflowRuns,
} from "@/db/schema";
import { ensureSeeded } from "@/lib/bootstrap";
import { INTEGRATION_STATUS, SLACK_CONFIG, WORKFLOW_CONFIG } from "@/lib/config";
import { canRedraft, isOutdated, isReminderFor } from "@/lib/invoices";
import { EARLIER_CANCELLATION } from "@/lib/trips";
import type { Connections, Service } from "@/lib/workflows/shared";

export type EventRow = typeof webhookEvents.$inferSelect;
export type RunRow = typeof workflowRuns.$inferSelect;
export type ArtifactRow = typeof artifacts.$inferSelect;

const since24h = (): Date => new Date(Date.now() - 24 * 60 * 60 * 1000);

const rowLimit = (limit: number | undefined, fallback: number): number =>
  limit !== undefined && Number.isFinite(limit) && limit >= 1 ? Math.min(Math.floor(limit), 500) : fallback;

/** Case-insensitive substring match across columns, with LIKE wildcards taken literally. */
const search = (q: string | undefined, columns: Array<AnyColumn | SQL>): SQL | undefined => {
  const term = q?.trim();
  if (!term) return undefined;
  const pattern = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
  return or(...columns.map((column) => ilike(column, pattern)));
};

const scalar = async (query: Promise<Array<{ value: number | string | null }>>): Promise<number> => {
  const [row] = await query;
  const value = row?.value ?? 0;
  return typeof value === "string" ? Number.parseFloat(value) || 0 : value;
};

export type DashboardMetrics = {
  events24h: number;
  eventsFailed: number;
  eventsProcessed: number;
  runs24h: number;
  runsSucceeded: number;
  runsFailed: number;
  avgLatencyMs: number;
  tokensUsed: number;
  drafts: number;
  pendingReview: number;
  slackMessages: number;
  auditRows: number;
  escalatedInvoices: number;
  outstandingBalance: number;
  totalTrips: number;
  totalRevenue: number;
  quotes: number;
  knowledgeArtifacts: number;
  thresholds: { arEscalationDays: number };
  integrations: typeof INTEGRATION_STATUS;
};

export async function getDashboardMetrics(): Promise<DashboardMetrics> {
  await ensureSeeded();
  const window = since24h();

  const [
    events24h,
    eventsFailed,
    eventsProcessed,
    runs24h,
    runsSucceeded,
    runsFailed,
    avgLatency,
    tokens,
    drafts,
    slackMessages,
    auditRows,
    escalatedInvoices,
    outstanding,
    trips,
    revenue,
    quotes,
    knowledge,
    pendingReview,
  ] = await Promise.all([
    scalar(db.select({ value: count() }).from(webhookEvents).where(gte(webhookEvents.receivedAt, window))),
    scalar(
      db
        .select({ value: count() })
        .from(webhookEvents)
        .where(and(eq(webhookEvents.status, "failed"), gte(webhookEvents.receivedAt, window))),
    ),
    scalar(
      db
        .select({ value: count() })
        .from(webhookEvents)
        .where(and(eq(webhookEvents.status, "processed"), gte(webhookEvents.receivedAt, window))),
    ),
    scalar(db.select({ value: count() }).from(workflowRuns).where(gte(workflowRuns.startedAt, window))),
    scalar(
      db
        .select({ value: count() })
        .from(workflowRuns)
        .where(and(eq(workflowRuns.status, "succeeded"), gte(workflowRuns.startedAt, window))),
    ),
    scalar(
      db
        .select({ value: count() })
        .from(workflowRuns)
        .where(and(eq(workflowRuns.status, "failed"), gte(workflowRuns.startedAt, window))),
    ),
    scalar(
      db
        .select({ value: sql<string>`coalesce(avg(${workflowRuns.latencyMs}), 0)` })
        .from(workflowRuns)
        .where(gte(workflowRuns.startedAt, window)),
    ),
    scalar(
      db
        .select({
          value: sql<string>`coalesce(sum(${workflowRuns.inputTokens} + ${workflowRuns.outputTokens}), 0)`,
        })
        .from(workflowRuns),
    ),
    scalar(db.select({ value: count() }).from(artifacts).where(eq(artifacts.kind, "gmail_draft"))),
    scalar(db.select({ value: count() }).from(artifacts).where(eq(artifacts.kind, "slack_message"))),
    scalar(db.select({ value: count() }).from(artifacts).where(eq(artifacts.kind, "sheets_row"))),
    scalar(db.select({ value: count() }).from(invoices).where(eq(invoices.status, "escalated"))),
    scalar(
      db
        .select({ value: sql<string>`coalesce(sum(${invoices.balanceDue}), 0)` })
        .from(invoices)
        .where(sql`${invoices.status} <> 'resolved'`),
    ),
    scalar(db.select({ value: sql<string>`coalesce(sum(${shifts.tripsCompleted}), 0)` }).from(shifts)),
    scalar(db.select({ value: sql<string>`coalesce(sum(${shifts.totalRevenue}), 0)` }).from(shifts)),
    scalar(db.select({ value: count() }).from(reservations)),
    scalar(
      db
        .select({ value: count() })
        .from(knowledgeDocuments)
        .where(eq(knowledgeDocuments.isActive, true)),
    ),
    scalar(db.select({ value: count() }).from(artifacts).where(eq(artifacts.reviewStatus, "pending"))),
  ]);

  return {
    events24h,
    eventsFailed,
    eventsProcessed,
    runs24h,
    runsSucceeded,
    runsFailed,
    avgLatencyMs: Math.round(avgLatency),
    tokensUsed: Math.round(tokens),
    drafts,
    pendingReview,
    slackMessages,
    auditRows,
    escalatedInvoices,
    outstandingBalance: outstanding,
    totalTrips: trips,
    totalRevenue: revenue,
    quotes,
    knowledgeArtifacts: knowledge,
    thresholds: { arEscalationDays: WORKFLOW_CONFIG.arEscalationDays },
    integrations: INTEGRATION_STATUS,
  };
}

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

export type RelatedRecord = { kind: "booking" | "invoice"; name: string; artifactId: string | null };

const newestLetter = async (key: "reservationRowId" | "invoiceId", id: string): Promise<string | null> => {
  const [letter] = await db
    .select({ id: artifacts.id })
    .from(artifacts)
    .where(and(eq(artifacts.kind, "gmail_draft"), sql`${artifacts.metadata}->>${sql.raw(`'${key}'`)} = ${id}`))
    .orderBy(desc(artifacts.createdAt))
    .limit(1);
  return letter?.id ?? null;
};

/** The booking or invoice an event is about, so that the event page can lead to it. */
const relatedRecord = async (event: EventRow): Promise<RelatedRecord | null> => {
  const data = event.normalized;
  if (!data || event.routing === "no-match") return null;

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

export async function listRuns(
  filter: { limit?: number; module?: string; status?: string } = {},
): Promise<RunRow[]> {
  await ensureSeeded();
  return db
    .select()
    .from(workflowRuns)
    .where(
      and(
        filter.module ? eq(workflowRuns.module, filter.module) : undefined,
        filter.status ? eq(workflowRuns.status, filter.status) : undefined,
      ),
    )
    .orderBy(desc(workflowRuns.startedAt))
    .limit(rowLimit(filter.limit, 40));
}

export async function getRun(id: string): Promise<{
  run: RunRow | null;
  artifacts: ArtifactRow[];
}> {
  await ensureSeeded();
  const [run] = await db.select().from(workflowRuns).where(eq(workflowRuns.id, id)).limit(1);
  if (!run) return { run: null, artifacts: [] };
  const rows = await db
    .select()
    .from(artifacts)
    .where(eq(artifacts.runId, id))
    .orderBy(desc(artifacts.createdAt));
  return { run, artifacts: rows };
}

export async function listArtifacts(
  filter: { limit?: number; kind?: string; reviewStatus?: string; q?: string; order?: "oldest" | "newest" } = {},
): Promise<ArtifactRow[]> {
  await ensureSeeded();
  return db
    .select()
    .from(artifacts)
    .where(
      and(
        filter.kind ? eq(artifacts.kind, filter.kind) : undefined,
        filter.reviewStatus ? eq(artifacts.reviewStatus, filter.reviewStatus) : undefined,
        search(filter.q, [artifacts.title, artifacts.body, artifacts.target, artifacts.reference]),
      ),
    )
    .orderBy(filter.order === "oldest" ? asc(artifacts.createdAt) : desc(artifacts.createdAt))
    .limit(rowLimit(filter.limit, 60));
}

export async function countArtifacts(): Promise<{
  total: number;
  byKind: Record<string, number>;
  pendingReview: number;
  byReviewStatus: Record<string, number>;
}> {
  await ensureSeeded();
  const rows = await db
    .select({ kind: artifacts.kind, reviewStatus: artifacts.reviewStatus, value: count() })
    .from(artifacts)
    .groupBy(artifacts.kind, artifacts.reviewStatus);
  const tally = (key: "kind" | "reviewStatus") =>
    rows.reduce<Record<string, number>>((totals, row) => {
      totals[row[key]] = (totals[row[key]] ?? 0) + row.value;
      return totals;
    }, {});
  const byReviewStatus = tally("reviewStatus");
  return {
    total: rows.reduce((sum, row) => sum + row.value, 0),
    byKind: tally("kind"),
    pendingReview: byReviewStatus.pending ?? 0,
    byReviewStatus,
  };
}

export async function listKnowledgeRevisions(
  slug: string,
): Promise<Array<typeof knowledgeRevisions.$inferSelect>> {
  await ensureSeeded();
  return db
    .select()
    .from(knowledgeRevisions)
    .where(eq(knowledgeRevisions.slug, slug))
    .orderBy(desc(knowledgeRevisions.version));
}

export async function getArtifact(id: string): Promise<ArtifactRow | null> {
  await ensureSeeded();
  const [row] = await db.select().from(artifacts).where(eq(artifacts.id, id)).limit(1);
  return row ?? null;
}

export type ReservationRow = typeof reservations.$inferSelect & {
  /** What dispatch sent; never the calculated fare. */
  dispatchFare: number | null;
  /** Drafted although a cancellation for its reference had already arrived. */
  cancelledEarlier: boolean;
};

/** Upcoming pickups first, soonest first; then past ones, newest first. */
export async function listReservations(limit = 100): Promise<ReservationRow[]> {
  await ensureSeeded();
  const upcoming = sql`${reservations.pickupDatetime} >= now()`;
  const rows = await db
    .select()
    .from(reservations)
    .orderBy(
      sql`case when ${upcoming} then 0 else 1 end`,
      sql`case when ${upcoming} then ${reservations.pickupDatetime} end asc`,
      desc(reservations.pickupDatetime),
    )
    .limit(rowLimit(limit, 100));
  return rows.map((row) => {
    const breakdown = row.quoteBreakdown as { dispatchFare?: unknown; reviewReasons?: unknown };
    return {
      ...row,
      dispatchFare: typeof breakdown.dispatchFare === "number" ? breakdown.dispatchFare : null,
      cancelledEarlier:
        Array.isArray(breakdown.reviewReasons) && breakdown.reviewReasons.includes(EARLIER_CANCELLATION),
    };
  });
}

export async function countReservations(): Promise<number> {
  await ensureSeeded();
  return scalar(db.select({ value: count() }).from(reservations));
}

export type FollowUp = { artifactId: string; name: string; reason: "cancelled" | "paid" | "changed" };

const RECENT_MS = 7 * 24 * 60 * 60 * 1000;

/** Approved letters that later events have overtaken. */
export async function getFollowUps(): Promise<FollowUp[]> {
  await ensureSeeded();
  const approved = and(eq(artifacts.kind, "gmail_draft"), eq(artifacts.reviewStatus, "approved"));

  // A cancelled trip stays listed until its pickup time has passed.
  const cancelled = await db
    .select({ artifactId: artifacts.id, name: reservations.passengerName })
    .from(artifacts)
    .innerJoin(reservations, sql`${artifacts.metadata}->>'reservationRowId' = ${reservations.id}::text`)
    .where(and(approved, eq(reservations.status, "cancelled"), gt(reservations.pickupDatetime, new Date())))
    .orderBy(asc(reservations.pickupDatetime));

  const billed = await db
    .select({ letter: artifacts, invoice: invoices })
    .from(artifacts)
    .innerJoin(invoices, sql`${artifacts.metadata}->>'invoiceId' = ${invoices.id}::text`)
    .where(and(approved, gte(artifacts.reviewedAt, new Date(Date.now() - RECENT_MS))))
    .orderBy(desc(artifacts.reviewedAt));

  const money = billed.flatMap(({ letter, invoice }): FollowUp[] => {
    const item = { artifactId: letter.id, name: invoice.corporateName };
    if (invoice.status === "resolved") {
      return letter.reviewedAt && invoice.lastEventAt > letter.reviewedAt ? [{ ...item, reason: "paid" }] : [];
    }
    const stated = letter.metadata?.balanceDue;
    return typeof stated === "number" && Number(invoice.balanceDue) < stated ? [{ ...item, reason: "changed" }] : [];
  });

  return [...cancelled.map((row): FollowUp => ({ ...row, reason: "cancelled" })), ...money];
}

export type InvoiceRow = typeof invoices.$inferSelect & { canRedraft: boolean };

/** Reminder letters for these invoices, newest first. */
const remindersFor = async (invoiceIds: string[]): Promise<ArtifactRow[]> =>
  invoiceIds.length === 0
    ? []
    : db.select().from(artifacts).where(isReminderFor(invoiceIds)).orderBy(desc(artifacts.createdAt));

export async function listInvoices(): Promise<InvoiceRow[]> {
  await ensureSeeded();
  const rows = await db.select().from(invoices).orderBy(desc(invoices.daysPastDue)).limit(40);
  const reminders = await remindersFor(rows.map((row) => row.id));
  return rows.map((row) => ({
    ...row,
    canRedraft: canRedraft(row, reminders.filter((item) => item.metadata?.invoiceId === row.id)),
  }));
}

export type DraftContext = {
  tripCancelled: boolean;
  invoice: {
    id: string;
    paid: boolean;
    daysPastDue: number;
    balanceDue: number;
    /** The letter's days or balance no longer match the invoice. */
    outdated: boolean;
    canRedraft: boolean;
  } | null;
};

/** What has changed since a draft was written. */
export async function getDraftContext(artifact: ArtifactRow): Promise<DraftContext> {
  await ensureSeeded();
  const meta = artifact.metadata ?? {};
  const [trip] =
    typeof meta.reservationRowId === "string"
      ? await db.select({ status: reservations.status }).from(reservations).where(eq(reservations.id, meta.reservationRowId))
      : [];
  const [invoice] =
    typeof meta.invoiceId === "string" ? await db.select().from(invoices).where(eq(invoices.id, meta.invoiceId)) : [];
  const balanceDue = invoice ? Number(invoice.balanceDue) : 0;

  return {
    tripCancelled: trip?.status === "cancelled",
    invoice: invoice
      ? {
          id: invoice.id,
          paid: invoice.status === "resolved",
          daysPastDue: invoice.daysPastDue,
          balanceDue,
          outdated: isOutdated(artifact, invoice),
          canRedraft: canRedraft(invoice, await remindersFor([invoice.id])),
        }
      : null,
  };
}

export async function listShifts(limit = 20): Promise<Array<typeof shifts.$inferSelect>> {
  await ensureSeeded();
  return db.select().from(shifts).orderBy(desc(shifts.completedAt)).limit(limit);
}

export async function listAudits(limit = 10): Promise<Array<typeof dispatchAudits.$inferSelect>> {
  await ensureSeeded();
  return db.select().from(dispatchAudits).orderBy(desc(dispatchAudits.auditDate)).limit(limit);
}

export async function listKnowledge(): Promise<Array<typeof knowledgeDocuments.$inferSelect>> {
  await ensureSeeded();
  return db
    .select()
    .from(knowledgeDocuments)
    .orderBy(knowledgeDocuments.category, knowledgeDocuments.name);
}

export async function listPricingRules(): Promise<Array<typeof pricingRules.$inferSelect>> {
  await ensureSeeded();
  return db.select().from(pricingRules).orderBy(pricingRules.vehicleClass);
}

export async function listCommunications(limit = 12): Promise<Array<typeof communicationLogs.$inferSelect>> {
  await ensureSeeded();
  return db
    .select()
    .from(communicationLogs)
    .orderBy(desc(communicationLogs.receivedAt))
    .limit(limit);
}

export type ConnectionProblem = { service: Service; advice: string; since: Date; runId: string };

const SERVICES: Service[] = ["Claude", "Gmail", "Google Sheets", "Slack, invoice alerts", "Slack, daily audit"];
const SLACK_USES: Service[] = ["Slack, invoice alerts", "Slack, daily audit"];

/** Services whose latest call in the last day failed. The next call that works clears one. */
export async function getConnectionProblems(): Promise<ConnectionProblem[]> {
  await ensureSeeded();
  const runs = await db
    .select({
      id: workflowRuns.id,
      finishedAt: workflowRuns.finishedAt,
      connections: sql<Connections>`${workflowRuns.output}->'connections'`,
    })
    .from(workflowRuns)
    .where(and(gte(workflowRuns.startedAt, since24h()), sql`${workflowRuns.output}->'connections' <> '{}'::jsonb`))
    .orderBy(desc(workflowRuns.finishedAt));

  // With one webhook for both, a post that works proves it for both.
  const shared = Boolean(SLACK_CONFIG.arWebhookUrl) && SLACK_CONFIG.arWebhookUrl === SLACK_CONFIG.dispatchWebhookUrl;

  return SERVICES.flatMap((service) => {
    const proof = shared && SLACK_USES.includes(service) ? SLACK_USES : [service];
    const worked = runs.findIndex((run) => proof.some((name) => run.connections[name] === null));
    const failures = runs.slice(0, worked === -1 ? runs.length : worked).filter((run) => run.connections[service]);
    if (failures.length === 0) return [];
    const [latest] = failures;
    return [{ service, advice: latest.connections[service]!, since: failures.at(-1)!.finishedAt!, runId: latest.id }];
  });
}
