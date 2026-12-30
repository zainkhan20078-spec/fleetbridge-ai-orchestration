import "../../helpers/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { getDraftContext } from "@/lib/drafts/context";
import { getEvent } from "@/lib/events/queries";
import { pastDue } from "../../helpers/fixtures";
import {
  allDrafts,
  eventRow,
  invoiceRow,
  latestReminderOf,
  paid,
  remindersOf,
  send,
  tick,
} from "../../helpers/pipeline";

beforeAll(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const related = async (eventId: string) => (await getEvent((await eventRow(eventId)).id)).related;

describe("Invoice.Paid", () => {
  it("resolves the invoice and closes its reminder, once however often it arrives", async () => {
    await send(pastDue("p-1", { invoice_id: "ext-p1", invoice_number: "P-1" }));
    const result = await send(paid("pay-1", { invoice_id: "ext-p1", balance_due: 0 }));
    expect(result).toMatchObject({ httpStatus: 202, body: { routed: "invoice-paid" } });
    expect((await invoiceRow("ext-p1")).status).toBe("resolved");
    expect((await remindersOf("ext-p1"))[0]).toMatchObject({ reviewStatus: "rejected", reviewedBy: "system" });
    const again = await send(paid("pay-1b", { invoice_id: "ext-p1" }));
    expect(again).toMatchObject({ httpStatus: 202, body: { summary: expect.stringMatching(/already/) } });
  });

  it("finds an invoice by number alone", async () => {
    await send(pastDue("p-2", { invoice_id: "ext-p2", invoice_number: "P-2" }));
    await send(paid("pay-2", { invoice_number: "P-2" }));
    expect((await invoiceRow("ext-p2")).status).toBe("resolved");
  });

  it("keeps a balance above zero as a part payment", async () => {
    await send(pastDue("p-3", { invoice_id: "ext-p3", invoice_number: "P-3" }));
    const result = await send(paid("pay-3", { invoice_id: "ext-p3", balance_due: 10 }));
    expect(result).toMatchObject({ httpStatus: 202, body: { routed: "invoice-part-paid" } });
    expect(await invoiceRow("ext-p3")).toMatchObject({ status: "escalated", balanceDue: "10.00" });
  });

  it("requires an id or a number", async () => {
    expect((await send(paid("pay-none", {}))).httpStatus).toBe(422);
  });

  it("remembers a payment for an invoice it has not seen yet", async () => {
    const result = await send(paid("pay-4", { invoice_id: "ext-p4", invoice_number: "P-4" }));
    expect(result).toMatchObject({ httpStatus: 202, body: { summary: expect.stringMatching(/no invoice/i) } });
    const before = (await allDrafts()).length;
    await send(pastDue("p-4", { invoice_id: "ext-p4", invoice_number: "P-4" }));
    expect((await invoiceRow("ext-p4")).status).toBe("resolved");
    expect(await allDrafts()).toHaveLength(before);
  });
});

describe("part payments", () => {
  it("records what is still owed and leaves the reminder out of date", async () => {
    await send(pastDue("pp-1", { invoice_id: "ext-pp", invoice_number: "PP-1" }));
    const result = await send(paid("pp-pay", { invoice_id: "ext-pp", balance_due: 2000 }));
    expect(result).toMatchObject({
      httpStatus: 202,
      body: { routed: "invoice-part-paid", summary: "Part payment recorded for invoice PP-1: $2,000.00 is still owed." },
    });
    expect(await invoiceRow("ext-pp")).toMatchObject({ status: "escalated", balanceDue: "2000.00" });
    const letter = await latestReminderOf("ext-pp");
    expect(letter.reviewStatus).toBe("pending");
    expect((await getDraftContext(letter)).invoice).toMatchObject({ outdated: true, balanceDue: 2000 });
    expect((await eventRow("pp-pay")).normalized).toMatchObject({ corporateName: "Red Rock Gaming Group" });
    expect(await related("pp-pay")).toEqual({ kind: "invoice", name: "Red Rock Gaming Group", artifactId: letter.id });
  });

  it("changes nothing on a paid invoice", async () => {
    await send(pastDue("pp-2", { invoice_id: "ext-pp2", invoice_number: "PP-2" }));
    await send(paid("pp2-full", { invoice_id: "ext-pp2" }));
    const result = await send(paid("pp2-part", { invoice_id: "ext-pp2", balance_due: 5 }));
    expect(result.body).toMatchObject({ routed: "invoice-paid", summary: expect.stringMatching(/already marked as paid/) });
    expect(await invoiceRow("ext-pp2")).toMatchObject({ status: "resolved", balanceDue: "8420.50" });
  });

  it("never counts as paid beforehand", async () => {
    const result = await send(paid("pp3-part", { invoice_id: "ext-pp3", balance_due: 100, corporate_name: "Later Co" }));
    expect(result.body.routed).toBe("no-match");
    expect((await eventRow("pp3-part")).normalized).toMatchObject({ corporateName: "Later Co" });
    await send(pastDue("pp-3", { invoice_id: "ext-pp3", invoice_number: "PP-3" }));
    expect((await invoiceRow("ext-pp3")).status).toBe("escalated");
  });
});

describe("older events", () => {
  const replay = (body: { event_id: string }) => send({ ...body, event_id: `${body.event_id}-replay-1` });

  it("do not overwrite figures from a later one", async () => {
    const first = pastDue("o-1", { invoice_id: "ext-o", invoice_number: "O-1", balance_due: 900, days_past_due: 40 });
    const part = paid("o-part", { invoice_id: "ext-o", balance_due: 500 });
    await send(first);
    await tick();
    await send(part);
    await tick();
    const old = await replay(first);
    expect(old.body).toMatchObject({ routed: "superseded", summary: expect.stringMatching(/newer event already updated/i) });
    expect(await invoiceRow("ext-o")).toMatchObject({ balanceDue: "500.00", daysPastDue: 40 });

    await send(pastDue("o-2", { invoice_id: "ext-o", invoice_number: "O-1", balance_due: 700, days_past_due: 50 }));
    await tick();
    expect((await replay(part)).body.routed).toBe("superseded");
    expect((await replay(paid("o-part", { invoice_id: "ext-o" }))).httpStatus).toBe(200);
    expect(await invoiceRow("ext-o")).toMatchObject({ balanceDue: "700.00", daysPastDue: 50, status: "escalated" });
  });

  it("still apply when nothing newer arrived", async () => {
    const first = pastDue("o-3", { invoice_id: "ext-o3", balance_due: 900 });
    await send(first);
    expect((await replay(first)).body.routed).not.toBe("superseded");
  });
});
