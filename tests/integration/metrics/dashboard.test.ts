import "../../helpers/db";
import { expect, it, vi } from "vitest";
import { db } from "@/db";
import { artifacts, invoices, reservations, shifts, webhookEvents, workflowRuns } from "@/db/schema";

vi.stubEnv("SEED_DEMO_DATA", "false");

const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000);

it("reports every figure of an empty console as zero", async () => {
  const { getDashboardMetrics } = await import("@/lib/metrics");
  const metrics = await getDashboardMetrics();
  expect(Object.entries(metrics).filter(([, value]) => typeof value === "number" && value !== 0)).toEqual([
    ["knowledgeArtifacts", 4],
  ]);
});

it("counts each figure from its own rows, within its own window", async () => {
  const event = (eventId: string, status: string, receivedAt: Date) => ({
    eventId,
    status,
    receivedAt,
    eventType: "Shift.Completed",
    payload: {},
  });
  await db
    .insert(webhookEvents)
    .values([event("a", "processed", ago(1)), event("b", "processed", ago(2)), event("c", "failed", ago(3))]);
  await db.insert(webhookEvents).values([event("d", "received", ago(1)), event("old", "failed", ago(30))]);
  const run = (status: string, startedAt: Date, latencyMs: number) => ({
    module: "daily-audit",
    trigger: "cron",
    status,
    startedAt,
    latencyMs,
    inputTokens: 10,
    outputTokens: 5,
  });
  await db
    .insert(workflowRuns)
    .values([run("succeeded", ago(1), 100), run("succeeded", ago(2), 101), run("failed", ago(3), 200)]);
  await db.insert(workflowRuns).values([run("running", ago(1), 0), run("failed", ago(30), 9000)]);
  const artifact = (kind: string, reviewStatus: string) => ({
    kind,
    reviewStatus,
    provider: "google",
    target: "t",
    title: "t",
    body: "b",
    reference: "r",
  });
  await db
    .insert(artifacts)
    .values([
      artifact("gmail_draft", "pending"),
      artifact("gmail_draft", "pending"),
      artifact("gmail_draft", "approved"),
      artifact("slack_message", "not_required"),
      artifact("sheets_row", "not_required"),
    ]);
  const invoice = (externalId: string, status: string, balanceDue: string) => ({
    externalId,
    status,
    balanceDue,
    invoiceNumber: externalId,
    corporateName: "c",
    billingContactEmail: "a@b.example",
    daysPastDue: 40,
  });
  await db
    .insert(invoices)
    .values([invoice("1", "escalated", "100.50"), invoice("2", "tracked", "20.25"), invoice("3", "resolved", "999.00")]);
  const shift = (externalId: string, tripsCompleted: number, totalRevenue: string) => ({
    externalId,
    tripsCompleted,
    totalRevenue,
    driverId: "D",
    completedAt: ago(100),
  });
  await db.insert(shifts).values([shift("1", 3, "300.10"), shift("2", 4, "99.90")]);
  await db.insert(reservations).values({
    eventId: "a",
    passengerName: "p",
    pickupDatetime: new Date(),
    pickupLocation: "a",
    dropoffLocation: "b",
    vehicleTypeRequested: "Sedan",
    quotedFare: "1",
    calculatedFare: "1",
    quoteBreakdown: {},
  });

  const { getDashboardMetrics } = await import("@/lib/metrics");
  const metrics = await getDashboardMetrics();
  expect(Object.keys(metrics)).toEqual([
    "events24h",
    "eventsFailed",
    "eventsProcessed",
    "runs24h",
    "runsSucceeded",
    "runsFailed",
    "avgLatencyMs",
    "tokensUsed",
    "drafts",
    "pendingReview",
    "slackMessages",
    "auditRows",
    "escalatedInvoices",
    "outstandingBalance",
    "totalTrips",
    "totalRevenue",
    "quotes",
    "knowledgeArtifacts",
    "thresholds",
    "integrations",
  ]);
  expect(metrics).toMatchObject({
    events24h: 4,
    eventsFailed: 1,
    eventsProcessed: 2,
    runs24h: 4,
    runsSucceeded: 2,
    runsFailed: 1,
    avgLatencyMs: 100,
    tokensUsed: 75,
    drafts: 3,
    pendingReview: 2,
    slackMessages: 1,
    auditRows: 1,
    escalatedInvoices: 1,
    outstandingBalance: 120.75,
    totalTrips: 7,
    totalRevenue: 400,
    quotes: 1,
    knowledgeArtifacts: 4,
    thresholds: { arEscalationDays: 30 },
  });
});
