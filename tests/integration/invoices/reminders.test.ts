import "../../helpers/db";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { draftOverdueReminders } from "@/app/api/_jobs";
import { db } from "@/db";
import { invoices, workflowRuns } from "@/db/schema";
import { listArtifacts } from "@/lib/drafts/queries";
import { reviewArtifact } from "@/lib/drafts/reviews";
import { markInvoicePaid } from "@/lib/invoices/payments";
import { runInvoiceReminder } from "@/lib/invoices/reminder/workflow";
import { getDashboardMetrics } from "@/lib/metrics";
import { pastDue } from "../../helpers/fixtures";
import { allDrafts, invoiceRow, send } from "../../helpers/pipeline";

beforeAll(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("accounts receivable", () => {
  it("escalates a past-due invoice once", async () => {
    const before = (await allDrafts()).length;
    expect(await send(pastDue("ar-1"))).toMatchObject({ httpStatus: 202, body: { routed: "invoice-reminder" } });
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
    expect((await runInvoiceReminder({ providerEventId: "c", invoice, trigger: "cron" })).status).toBe("skipped");
    // Its letter still states the old figures, so it may be replaced.
    expect((await runInvoiceReminder({ providerEventId: "m", invoice, trigger: "manual" })).status).toBe("succeeded");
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
    const result = await runInvoiceReminder({ providerEventId: "below", invoice, trigger: "manual" });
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
    const { results } = await (await draftOverdueReminders()).json();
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
    const result = await runInvoiceReminder({ providerEventId: "paid-manual", invoice: stale, trigger: "manual" });
    expect(result).toMatchObject({ status: "skipped", summary: expect.stringContaining("marked paid") });
    expect(await allDrafts()).toHaveLength(drafts);
  });
});

describe("payment and console runs", () => {
  const remindersOf = async (externalId: string) => {
    const { id } = await invoiceRow(externalId);
    return (await allDrafts()).filter((row) => row.metadata?.invoiceId === id);
  };

  it("closes that invoice's pending reminder and no other draft", async () => {
    // Same number on both: the match has to be on the id.
    await send(pastDue("close-a", { invoice_id: "ext-close-a", invoice_number: "SAME" }));
    await send(pastDue("close-b", { invoice_id: "ext-close-b", invoice_number: "SAME" }));
    const [mine] = await remindersOf("ext-close-a");
    const others = async () => (await allDrafts()).filter((row) => row.id !== mine.id);
    const before = await others();

    await markInvoicePaid((await invoiceRow("ext-close-a")).id);

    const [closed] = await remindersOf("ext-close-a");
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
    const result = await runInvoiceReminder({ providerEventId: "sweep", invoice, trigger: "manual", reescalate: false });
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
