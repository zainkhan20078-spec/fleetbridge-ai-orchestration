import "../../helpers/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { draftOverdueReminders } from "@/app/api/_jobs";
import { db } from "@/db";
import { invoices } from "@/db/schema";
import { getDraftContext } from "@/lib/drafts/context";
import { reviewArtifact } from "@/lib/drafts/reviews";
import { listInvoices } from "@/lib/invoices/queries";
import { runInvoiceReminder } from "@/lib/invoices/reminder/workflow";
import { pastDue } from "../../helpers/fixtures";
import { invoiceRow, remindersOf, send } from "../../helpers/pipeline";

beforeAll(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("new reminders", () => {
  const redraft = async (externalId: string, eventId: string) =>
    runInvoiceReminder({ providerEventId: eventId, invoice: await invoiceRow(externalId), trigger: "manual" });
  const listed = async (externalId: string) => (await listInvoices()).find((row) => row.externalId === externalId)!;

  const click = async (externalId: string) => {
    const { POST } = await import("@/app/api/invoices/[id]/escalate/route");
    const { id } = await invoiceRow(externalId);
    return POST(new Request("http://localhost/api", { method: "POST" }), { params: Promise.resolve({ id }) });
  };

  it("is refused by the server while a current reminder is waiting", async () => {
    await send(pastDue("r-0", { invoice_id: "ext-r0" }));
    const response = await click("ext-r0");
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: "reminder_exists",
      message: "This invoice already has a reminder waiting or approved. Open Drafts to see it.",
    });
    const [letter] = await remindersOf("ext-r0");
    await reviewArtifact(letter.id, { decision: "approved", reviewer: "console" });
    expect((await click("ext-r0")).status).toBe(409);
    expect(await remindersOf("ext-r0")).toHaveLength(1);
  });

  it("replaces an outdated pending one once when two clerks click together", async () => {
    await send(pastDue("r-1", { invoice_id: "ext-r1" }));
    expect((await listed("ext-r1")).canRedraft).toBe(false);
    await send(pastDue("r-1b", { invoice_id: "ext-r1", days_past_due: 61 }));
    const responses = await Promise.all([click("ext-r1"), click("ext-r1")]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    const reminders = await remindersOf("ext-r1");
    expect(reminders.map((row) => row.reviewStatus)).toEqual(["rejected", "pending"]);
    expect(reminders[0]).toMatchObject({
      reviewedBy: "system",
      reviewNote: "Closed automatically: replaced by a newer reminder.",
    });
  });

  it("drafts one letter for two clicks on an invoice with none yet", async () => {
    await db.insert(invoices).values({
      externalId: "ext-r4",
      invoiceNumber: "R-4",
      corporateName: "Four Co",
      billingContactEmail: "ap@four.example",
      balanceDue: "50.00",
      daysPastDue: 40,
    });
    const responses = await Promise.all([click("ext-r4"), click("ext-r4")]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(await remindersOf("ext-r4")).toHaveLength(1);
  });

  it("is offered after a person rejects, and the sweep still does not redraft", async () => {
    await send(pastDue("r-2", { invoice_id: "ext-r2" }));
    const [first] = await remindersOf("ext-r2");
    await reviewArtifact(first.id, { decision: "rejected", note: "Too stern <b>", reviewer: "console" });
    expect((await listed("ext-r2")).canRedraft).toBe(true);
    expect((await getDraftContext(first)).invoice).toMatchObject({ canRedraft: true, outdated: false, paid: false });

    await draftOverdueReminders();
    expect(await remindersOf("ext-r2")).toHaveLength(1);

    await redraft("ext-r2", "r-2a");
    expect(await remindersOf("ext-r2")).toHaveLength(2);
    expect((await listed("ext-r2")).canRedraft).toBe(false);
  });

  it("reports a letter as outdated when the invoice has moved on", async () => {
    await send(pastDue("r-3", { invoice_id: "ext-r3" }));
    await send(pastDue("r-3b", { invoice_id: "ext-r3", days_past_due: 61, balance_due: 9000 }));
    const [letter] = await remindersOf("ext-r3");
    expect((await getDraftContext(letter)).invoice).toEqual({
      id: (await invoiceRow("ext-r3")).id,
      paid: false,
      daysPastDue: 61,
      balanceDue: 9000,
      outdated: true,
      canRedraft: false,
    });
    expect(letter.metadata).toMatchObject({
      riskFlags: [],
      notes: ["No payment instructions are set, so this letter does not say how to pay."],
    });
  });

  it("leaves an invoice with nothing owed out of the sweep", async () => {
    await db.insert(invoices).values({
      externalId: "ext-nil",
      invoiceNumber: "NIL",
      corporateName: "Nil Co",
      billingContactEmail: "ap@nil.example",
      balanceDue: "0.00",
      daysPastDue: 90,
    });
    const { results } = await (await draftOverdueReminders()).json();
    expect(results.map((item: { invoiceNumber: string }) => item.invoiceNumber)).not.toContain("NIL");
  });
});
