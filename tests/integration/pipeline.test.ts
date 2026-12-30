import "../helpers/db";
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { arEscalationSweep } from "@/app/api/cron/_jobs";
import { db } from "@/db";
import {
  artifacts,
  invoices,
  knowledgeDocuments,
  knowledgeRevisions,
  pricingRules,
  reservations,
  webhookEvents,
  workflowRuns,
} from "@/db/schema";
import { ensureSeeded } from "@/lib/bootstrap";
import { markInvoicePaid } from "@/lib/invoices";
import { updateKnowledge } from "@/lib/knowledge";
import { ingestWebhook } from "@/lib/pipeline";
import { countArtifacts, getDashboardMetrics, listArtifacts, listEvents, listKnowledgeRevisions } from "@/lib/queries";
import { reviewArtifact } from "@/lib/reviews";
import { runModuleB } from "@/lib/workflows/module-b";
import { nativeQuote, pastDue } from "../helpers/fixtures";

const send = (body: unknown) =>
  ingestWebhook({ rawBody: JSON.stringify(body), headers: new Headers(), transport: "simulator" });
const eventRow = async (eventId: string) =>
  (await db.select().from(webhookEvents).where(eq(webhookEvents.eventId, eventId)))[0];
const draftsFor = async (eventId: string) =>
  (await db.select().from(artifacts).where(eq(artifacts.kind, "gmail_draft"))).filter(
    (row) => row.metadata?.providerEventId === eventId,
  );
const allDrafts = async () => db.select().from(artifacts).where(eq(artifacts.kind, "gmail_draft"));
const invoiceRow = async (externalId: string) =>
  (await db.select().from(invoices).where(eq(invoices.externalId, externalId)))[0];

beforeAll(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

// Runs first: the database is still empty.
it("seeds pricing when the first request is a webhook", async () => {
  const result = await send(nativeQuote());
  expect(result.httpStatus).toBe(202);
  expect((await db.select().from(pricingRules)).length).toBeGreaterThan(0);
  const [reservation] = await db.select().from(reservations);
  expect(Number(reservation.calculatedFare)).toBeGreaterThan(0);
});

it("turns a quote into one pending draft and suppresses the redelivery", async () => {
  const body = { ...nativeQuote(), event_id: "evt-q2" };
  await send(body);
  const again = await send(body);
  expect(again).toMatchObject({ httpStatus: 200, body: { duplicate: true } });
  const drafts = await draftsFor("evt-q2");
  expect(drafts).toHaveLength(1);
  expect(drafts[0].reviewStatus).toBe("pending");
  // The reviewer needs both fares: the letter states `total`, dispatch quoted `dispatchFare`.
  expect(drafts[0].metadata).toMatchObject({
    total: expect.any(Number),
    dispatchFare: 135.6,
    variancePct: expect.any(Number),
    reviewReason: null,
    quotable: true,
  });
});

describe("redelivery of an unfinished event", () => {
  const setEvent = (eventId: string, patch: Partial<typeof webhookEvents.$inferInsert>) =>
    db.update(webhookEvents).set(patch).where(eq(webhookEvents.eventId, eventId));

  it("reprocesses a failed event without leaking the internal error", async () => {
    const body = { ...nativeQuote(), event_id: "evt-fail" };
    await db.execute(sql`alter table reservations rename to reservations_gone`);
    const failed = await send(body);
    await db.execute(sql`alter table reservations_gone rename to reservations`);

    expect(failed).toMatchObject({ httpStatus: 500, body: { error: "processing_error" } });
    expect(JSON.stringify(failed.body)).not.toMatch(/reservations|relation|insert/i);
    expect((await eventRow("evt-fail")).error).toBeTruthy();

    const retried = await send(body);
    expect(retried.httpStatus).toBe(202);
    expect(await eventRow("evt-fail")).toMatchObject({ status: "processed", attempts: 2, error: null });
    expect(await draftsFor("evt-fail")).toHaveLength(1);
  });

  it("reclaims an event left in received by a crash, but not a fresh one", async () => {
    const body = { ...nativeQuote(), event_id: "evt-stuck" };
    await send(body);
    await db.delete(artifacts);
    await db.delete(reservations).where(eq(reservations.eventId, "evt-stuck"));

    await setEvent("evt-stuck", { status: "received", processedAt: null, receivedAt: new Date() });
    expect(await send(body)).toMatchObject({ httpStatus: 200, body: { duplicate: true } });

    await setEvent("evt-stuck", { receivedAt: new Date(Date.now() - 6 * 60_000) });
    const [first, second] = await Promise.all([send(body), send(body)]);
    expect([first.httpStatus, second.httpStatus].sort()).toEqual([200, 202]);
    expect(await draftsFor("evt-stuck")).toHaveLength(1);
  });

  it("does not draft a second letter when the first one already exists", async () => {
    const body = { ...nativeQuote(), event_id: "evt-half" };
    await send(body);
    await setEvent("evt-half", { status: "failed" });
    expect((await send(body)).httpStatus).toBe(202);
    expect(await draftsFor("evt-half")).toHaveLength(1);
  });

  it("does not reprocess a validation failure", async () => {
    const body = { ...nativeQuote({ passenger_name: "" }), event_id: "evt-invalid" };
    expect((await send(body)).httpStatus).toBe(422);
    expect((await send(body)).httpStatus).toBe(200);
    expect((await eventRow("evt-invalid")).attempts).toBe(1);
  });
});

describe("accounts receivable", () => {
  it("escalates a past-due invoice once", async () => {
    const before = (await allDrafts()).length;
    expect(await send(pastDue("ar-1"))).toMatchObject({ httpStatus: 202, body: { routed: "module-b" } });
    expect(await invoiceRow("ext-900")).toMatchObject({ status: "escalated" });

    await send(pastDue("ar-2", { days_past_due: 61, balance_due: 8000 }));
    expect(await allDrafts()).toHaveLength(before + 1);
    expect(await invoiceRow("ext-900")).toMatchObject({ daysPastDue: 61, balanceDue: "8000.00" });
    const runs = await db.select().from(workflowRuns).where(eq(workflowRuns.eventId, "ar-2"));
    expect(runs.map((run) => run.status)).toEqual(["skipped"]);
  });

  it("lets a controller escalate again by hand, but not a cron sweep", async () => {
    const invoice = await invoiceRow("ext-900");
    const before = (await allDrafts()).length;
    expect((await runModuleB({ providerEventId: "c", invoice, trigger: "cron" })).status).toBe("skipped");
    // Its letter still states the old figures, so it may be replaced.
    expect((await runModuleB({ providerEventId: "m", invoice, trigger: "manual" })).status).toBe("succeeded");
    expect(await allDrafts()).toHaveLength(before + 1);
  });

  it("drafts one letter when two past-due events race", async () => {
    const before = (await allDrafts()).length;
    await Promise.all([
      send(pastDue("race-1", { invoice_id: "ext-race" })),
      send(pastDue("race-2", { invoice_id: "ext-race" })),
    ]);
    expect(await allDrafts()).toHaveLength(before + 1);
  });

  it("states no relationship length it does not know", async () => {
    await send(pastDue("ar-years", { invoice_id: "ext-years" }));
    const [draft] = (await allDrafts()).filter((row) => row.body.includes("Red Rock"));
    expect(draft.body).not.toMatch(/\d+ years/);
  });

  it("does not demand payment of a zero balance", async () => {
    const before = (await allDrafts()).length;
    await send(pastDue("ar-zero", { invoice_id: "ext-zero", balance_due: 0 }));
    expect(await allDrafts()).toHaveLength(before);
  });

  it("records the below-threshold path as skipped or untouched", async () => {
    const invoice = { ...(await invoiceRow("ext-900")), daysPastDue: 3 };
    const result = await runModuleB({ providerEventId: "below", invoice, trigger: "manual" });
    const [run] = await db.select().from(workflowRuns).where(eq(workflowRuns.id, result.runId));
    expect(run.status).toBe("skipped");
  });
});

describe("paid invoices", () => {
  const paid = { invoice_id: "ext-paid", invoice_number: "INV-PAID" };

  it("resolves once and leaves the outstanding balance", async () => {
    await send(pastDue("paid-1", paid));
    const { id } = await invoiceRow("ext-paid");
    const before = (await getDashboardMetrics()).outstandingBalance;

    const results = await Promise.all([markInvoicePaid(id), markInvoicePaid(id)]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.find((result) => !result.ok)).toEqual({ ok: false, reason: "already_paid" });
    expect((await getDashboardMetrics()).outstandingBalance).toBeCloseTo(before - 8420.5, 2);
    expect(await markInvoicePaid("nope")).toEqual({ ok: false, reason: "not_found" });
    expect(await markInvoicePaid("00000000-0000-0000-0000-000000000000")).toEqual({ ok: false, reason: "not_found" });
  });

  it("is left out of the sweep", async () => {
    await db.update(invoices).set({ daysPastDue: 90 }).where(eq(invoices.externalId, "ext-paid"));
    const { results } = await (await arEscalationSweep()).json();
    expect(results.map((item: { invoiceNumber: string }) => item.invoiceNumber)).not.toContain("INV-PAID");
  });

  it.each([
    ["paid-2", 61],
    ["paid-3", 3],
  ])("keeps it resolved when %s reports it past due again", async (eventId, days_past_due) => {
    const drafts = (await allDrafts()).length;
    const result = await send(pastDue(eventId, { ...paid, days_past_due }));
    expect(result.body.summary).toMatch(/marked paid and stays resolved/);
    const [run] = await db.select().from(workflowRuns).where(eq(workflowRuns.eventId, eventId));
    expect(run).toMatchObject({ status: "skipped", summary: result.body.summary });
    expect(await invoiceRow("ext-paid")).toMatchObject({ status: "resolved", daysPastDue: days_past_due });
    expect(await allDrafts()).toHaveLength(drafts);
  });

  it("refuses a manual reminder, even from a row read before the payment", async () => {
    const drafts = (await allDrafts()).length;
    const stale = { ...(await invoiceRow("ext-paid")), status: "escalated", daysPastDue: 61 };
    const result = await runModuleB({ providerEventId: "paid-manual", invoice: stale, trigger: "manual" });
    expect(result).toMatchObject({ status: "skipped", summary: expect.stringContaining("marked paid") });
    expect(await allDrafts()).toHaveLength(drafts);
  });
});

describe("payment and console runs", () => {
  const remindersFor = async (externalId: string) => {
    const { id } = await invoiceRow(externalId);
    return (await allDrafts()).filter((row) => row.metadata?.invoiceId === id);
  };

  it("closes that invoice's pending reminder and no other draft", async () => {
    // Same number on both: the match has to be on the id.
    await send(pastDue("close-a", { invoice_id: "ext-close-a", invoice_number: "SAME" }));
    await send(pastDue("close-b", { invoice_id: "ext-close-b", invoice_number: "SAME" }));
    const [mine] = await remindersFor("ext-close-a");
    const others = async () => (await allDrafts()).filter((row) => row.id !== mine.id);
    const before = await others();

    await markInvoicePaid((await invoiceRow("ext-close-a")).id);

    const [closed] = await remindersFor("ext-close-a");
    expect(closed).toMatchObject({
      reviewStatus: "rejected",
      reviewedBy: "system",
      reviewNote: "Closed automatically: the invoice was marked as paid.",
    });
    expect(await reviewArtifact(closed.id, { decision: "approved", reviewer: "console" })).toEqual({
      ok: false,
      reason: "already_reviewed",
    });
    expect(await others()).toEqual(before);
  });

  it("records a hand-started sweep as manual without re-escalating", async () => {
    const invoice = await invoiceRow("ext-close-b");
    const drafts = (await allDrafts()).length;
    const result = await runModuleB({ providerEventId: "sweep", invoice, trigger: "manual", reescalate: false });
    const [run] = await db.select().from(workflowRuns).where(eq(workflowRuns.id, result.runId));
    expect(run).toMatchObject({ trigger: "manual", status: "skipped" });
    expect(await allDrafts()).toHaveLength(drafts);
  });

  it("orders before limiting", async () => {
    const all = await listArtifacts({ limit: 500 });
    expect((await listArtifacts({ limit: 1, order: "oldest" }))[0].id).toBe(all.at(-1)!.id);
    expect((await listArtifacts({ limit: 1 }))[0].id).toBe(all[0].id);
  });
});

describe("review", () => {
  it("has exactly one winner when two reviewers act together", async () => {
    await send({ ...nativeQuote(), event_id: "evt-review" });
    const [draft] = await draftsFor("evt-review");
    const results = await Promise.all([
      reviewArtifact(draft.id, { decision: "approved", reviewer: "console" }),
      reviewArtifact(draft.id, { decision: "rejected", note: "wrong time", reviewer: "console" }),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.find((result) => !result.ok)).toEqual({ ok: false, reason: "already_reviewed" });
  });

  it("reports unknown and non-reviewable artifacts", async () => {
    await send(pastDue("ar-slack", { invoice_id: "ext-slack" }));
    const [slack] = await listArtifacts({ kind: "slack_message" });
    const decide = (id: string) => reviewArtifact(id, { decision: "approved", reviewer: "console" });
    expect(await decide(slack.id)).toEqual({ ok: false, reason: "not_reviewable" });
    expect(await decide("00000000-0000-0000-0000-000000000000")).toEqual({ ok: false, reason: "not_found" });
    expect(await decide("nope")).toEqual({ ok: false, reason: "not_found" });
  });
});

describe("read model", () => {
  it("filters in SQL before the limit and takes wildcards literally", async () => {
    expect(await listEvents({ q: "%" })).toEqual([]);
    expect((await listEvents({ q: "EVT-REVIEW", limit: 1 })).map((row) => row.eventId)).toEqual(["evt-review"]);
    expect(await listArtifacts({ limit: Number.NaN, reviewStatus: "rejected" })).toBeInstanceOf(Array);
    const counts = await countArtifacts();
    expect(counts.total).toBe(Object.values(counts.byKind).reduce((a, b) => a + b, 0));
    expect(counts.pendingReview).toBeGreaterThan(0);
  });
});

describe("knowledge", () => {
  it("keeps each outgoing version as a revision", async () => {
    await ensureSeeded();
    const [doc] = await db.select().from(knowledgeDocuments);
    await updateKnowledge(doc.slug, "<a>second</a>");
    const latest = await updateKnowledge(doc.slug, "<a>third</a>");
    expect(latest).toMatchObject({ version: doc.version + 2, xmlContent: "<a>third</a>" });
    const revisions = await listKnowledgeRevisions(doc.slug);
    expect(revisions.map((row) => [row.version, row.xmlContent])).toEqual([
      [doc.version + 1, "<a>second</a>"],
      [doc.version, doc.xmlContent],
    ]);
    expect(await updateKnowledge("missing", "<a/>")).toBeNull();
    expect(await db.select().from(knowledgeRevisions)).toHaveLength(2);
  });
});

it("counts artifacts by kind and by review status", async () => {
  const counts = await countArtifacts();
  const sum = (record: Record<string, number>) => Object.values(record).reduce((a, b) => a + b, 0);
  expect(sum(counts.byKind)).toBe(counts.total);
  expect(sum(counts.byReviewStatus)).toBe(counts.total);
  expect(counts.pendingReview).toBe(counts.byReviewStatus.pending);
});
