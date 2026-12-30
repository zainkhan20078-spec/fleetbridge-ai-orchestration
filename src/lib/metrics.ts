import { and, count, eq, gte, ne, type SQL, sql } from "drizzle-orm";
import { db } from "@/db";
import { since24h } from "@/db/query";
import {
  artifacts,
  invoices,
  knowledgeDocuments,
  reservations,
  shifts,
  webhookEvents,
  workflowRuns,
} from "@/db/schema";
import { INTEGRATION_STATUS, WORKFLOW_CONFIG } from "@/lib/config";
import { ensureSeeded } from "@/lib/seed";

type DashboardMetrics = {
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

/** `count(*)` of the rows that match, as a number. */
const countWhere = (condition: SQL | undefined) => sql<number>`count(*) filter (where ${condition})`.mapWith(Number);

/** A sum or average, zero where there are no rows. */
const total = (expression: SQL) => sql<number>`coalesce(${expression}, 0)`.mapWith(Number);

const eventFigures = async (since: Date) => {
  const recent = gte(webhookEvents.receivedAt, since);
  const [row] = await db
    .select({
      events24h: countWhere(recent),
      eventsFailed: countWhere(and(eq(webhookEvents.status, "failed"), recent)),
      eventsProcessed: countWhere(and(eq(webhookEvents.status, "processed"), recent)),
    })
    .from(webhookEvents);
  return row;
};

const runFigures = async (since: Date) => {
  const recent = gte(workflowRuns.startedAt, since);
  const [row] = await db
    .select({
      runs24h: countWhere(recent),
      runsSucceeded: countWhere(and(eq(workflowRuns.status, "succeeded"), recent)),
      runsFailed: countWhere(and(eq(workflowRuns.status, "failed"), recent)),
      avgLatencyMs: total(sql`avg(${workflowRuns.latencyMs}) filter (where ${recent})`),
      tokensUsed: total(sql`sum(${workflowRuns.inputTokens} + ${workflowRuns.outputTokens})`),
    })
    .from(workflowRuns);
  return { ...row, avgLatencyMs: Math.round(row.avgLatencyMs), tokensUsed: Math.round(row.tokensUsed) };
};

const draftFigures = async () => {
  const [row] = await db
    .select({
      drafts: countWhere(eq(artifacts.kind, "gmail_draft")),
      pendingReview: countWhere(eq(artifacts.reviewStatus, "pending")),
      slackMessages: countWhere(eq(artifacts.kind, "slack_message")),
      auditRows: countWhere(eq(artifacts.kind, "sheets_row")),
    })
    .from(artifacts);
  return row;
};

const invoiceFigures = async () => {
  const [row] = await db
    .select({
      escalatedInvoices: countWhere(eq(invoices.status, "escalated")),
      outstandingBalance: total(sql`sum(${invoices.balanceDue}) filter (where ${ne(invoices.status, "resolved")})`),
    })
    .from(invoices);
  return row;
};

const shiftFigures = async () => {
  const [row] = await db
    .select({
      totalTrips: total(sql`sum(${shifts.tripsCompleted})`),
      totalRevenue: total(sql`sum(${shifts.totalRevenue})`),
    })
    .from(shifts);
  return row;
};

export async function getDashboardMetrics(): Promise<DashboardMetrics> {
  await ensureSeeded();
  const since = since24h();
  const [events, runs, drafts, billing, work, quotes, knowledge] = await Promise.all([
    eventFigures(since),
    runFigures(since),
    draftFigures(),
    invoiceFigures(),
    shiftFigures(),
    db.select({ value: count() }).from(reservations),
    db.select({ value: count() }).from(knowledgeDocuments).where(eq(knowledgeDocuments.isActive, true)),
  ]);

  return {
    events24h: events.events24h,
    eventsFailed: events.eventsFailed,
    eventsProcessed: events.eventsProcessed,
    runs24h: runs.runs24h,
    runsSucceeded: runs.runsSucceeded,
    runsFailed: runs.runsFailed,
    avgLatencyMs: runs.avgLatencyMs,
    tokensUsed: runs.tokensUsed,
    drafts: drafts.drafts,
    pendingReview: drafts.pendingReview,
    slackMessages: drafts.slackMessages,
    auditRows: drafts.auditRows,
    escalatedInvoices: billing.escalatedInvoices,
    outstandingBalance: billing.outstandingBalance,
    totalTrips: work.totalTrips,
    totalRevenue: work.totalRevenue,
    quotes: quotes[0].value,
    knowledgeArtifacts: knowledge[0].value,
    thresholds: { arEscalationDays: WORKFLOW_CONFIG.reminderAfterDays },
    integrations: INTEGRATION_STATUS,
  };
}
