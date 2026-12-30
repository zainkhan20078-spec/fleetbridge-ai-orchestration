import "../helpers/db";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { arEscalationSweep } from "@/app/api/cron/_jobs";
import { db } from "@/db";
import { artifacts, invoices, reservations, webhookEvents } from "@/db/schema";
import { ingestWebhook } from "@/lib/pipeline";
import { getDraftContext, listInvoices } from "@/lib/queries";
import { reviewArtifact } from "@/lib/reviews";
import { runModuleB } from "@/lib/workflows/module-b";
import { nativeQuote, pastDue } from "../helpers/fixtures";

const send = (body: unknown) =>
  ingestWebhook({ rawBody: JSON.stringify(body), headers: new Headers(), transport: "simulator" });
const eventRow = async (eventId: string) =>
  (await db.select().from(webhookEvents).where(eq(webhookEvents.eventId, eventId)))[0];
const invoiceRow = async (externalId: string) =>
  (await db.select().from(invoices).where(eq(invoices.externalId, externalId)))[0];
const drafts = () => db.select().from(artifacts).where(eq(artifacts.kind, "gmail_draft")).orderBy(artifacts.createdAt);
const draftFor = async (eventId: string) => (await drafts()).find((row) => row.metadata?.providerEventId === eventId)!;
const trips = (ref: string) => db.select().from(reservations).where(eq(reservations.externalId, ref));
const remindersOf = async (externalId: string) => {
  const { id } = await invoiceRow(externalId);
  return (await drafts()).filter((row) => row.metadata?.invoiceId === id);
};

const booking = (eventId: string, ref: string) => ({
  ...nativeQuote({ reservation_id: ref }),
  event_type: "Reservation.Created",
  event_id: eventId,
});
const cancel = (eventId: string, ref: string, type = "Reservation.Cancelled") => ({
  event_type: type,
  event_id: eventId,
  payload: { ReservationID: ref },
});
const paid = (eventId: string, payload: Record<string, unknown>) => ({
  event_type: "Invoice.Paid",
  event_id: eventId,
  payload,
});
const CLOSED = "Closed automatically: the trip was cancelled.";

beforeAll(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("cancellations", () => {
  it("cancels the trip and closes the pending letter, once however often it arrives", async () => {
    await send(booking("b-1", "RES-1"));
    const result = await send(cancel("c-1", "RES-1", "reservation_canceled"));
    expect(result).toMatchObject({ httpStatus: 202, body: { routed: "booking-cancelled" } });
    expect((await trips("RES-1")).map((row) => row.status)).toEqual(["cancelled"]);
    const letter = await draftFor("b-1");
    expect(letter).toMatchObject({ reviewStatus: "rejected", reviewedBy: "system", reviewNote: CLOSED });
    expect(letter.metadata).toMatchObject({ eventType: "Reservation.Created", reviewReasons: [] });
    expect((await getDraftContext(letter)).tripCancelled).toBe(true);
    expect(await send(cancel("c-1", "RES-1"))).toMatchObject({ httpStatus: 200, body: { duplicate: true } });
    expect((await send(cancel("c-1b", "RES-1", "ReservationCancel"))).httpStatus).toBe(202);
  });

  it("keeps account information apart from problems", async () => {
    await send({ ...nativeQuote({ corporate_account_id: "CORP-9", flight_number: "DL1" }), event_id: "n-1" });
    expect((await draftFor("n-1")).metadata).toMatchObject({
      riskFlags: [],
      notes: ["Corporate account CORP-9 terms apply."],
    });
  });

  it("says when a letter had already been approved", async () => {
    await send(booking("b-2", "RES-2"));
    const letter = await draftFor("b-2");
    await reviewArtifact(letter.id, { decision: "approved", reviewer: "console" });
    const result = await send(cancel("c-2", "RES-2"));
    expect(result.body.summary).toMatch(/already been approved.*tell the customer/i);
    expect((await draftFor("b-2")).reviewStatus).toBe("approved");
    expect((await getDraftContext(await draftFor("b-2"))).tripCancelled).toBe(true);
  });

  it("closes a letter that was being drafted when the cancellation arrived", async () => {
    await Promise.all([send(booking("b-3", "RES-3")), send(cancel("c-3", "RES-3"))]);
    expect((await trips("RES-3")).map((row) => row.status)).toEqual(["cancelled"]);
    expect((await draftFor("b-3")).reviewStatus).toBe("rejected");
  });

  it("processes an unknown reference, then flags a booking that arrives afterwards", async () => {
    const result = await send(cancel("c-4", "RES-4"));
    expect(result).toMatchObject({ httpStatus: 202, body: { summary: expect.stringMatching(/no booking/i) } });
    expect((await eventRow("c-4")).status).toBe("processed");

    await send(booking("b-4", "RES-4"));
    expect((await trips("RES-4")).map((row) => row.status)).toEqual(["quote_drafted"]);
    const letter = await draftFor("b-4");
    expect(letter.reviewStatus).toBe("pending");
    expect(letter.metadata).toMatchObject({
      guardrail: "review",
      reviewReasons: ["A cancellation for this booking reference arrived earlier. Check that the trip is still wanted."],
    });
  });

  it("does not cancel a re-booking when the old cancellation is replayed", async () => {
    await send(booking("b-5", "RES-5"));
    await send(cancel("c-5", "RES-5"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    await send(booking("b-5-again", "RES-5"));
    await send(cancel("c-5-replay-1", "RES-5"));
    expect((await draftFor("b-5-again")).reviewStatus).toBe("pending");
    expect((await trips("RES-5")).map((row) => row.status).sort()).toEqual(["cancelled", "quote_drafted"]);
  });

  it("requires a reservation id", async () => {
    expect((await send({ event_type: "Reservation.Cancelled", event_id: "c-bad", payload: {} })).httpStatus).toBe(422);
  });
});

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
    const before = (await drafts()).length;
    await send(pastDue("p-4", { invoice_id: "ext-p4", invoice_number: "P-4" }));
    expect((await invoiceRow("ext-p4")).status).toBe("resolved");
    expect(await drafts()).toHaveLength(before);
  });
});

describe("new reminders", () => {
  const redraft = async (externalId: string, eventId: string) =>
    runModuleB({ providerEventId: eventId, invoice: await invoiceRow(externalId), trigger: "manual" });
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

    await arEscalationSweep();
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
    const { results } = await (await arEscalationSweep()).json();
    expect(results.map((item: { invoiceNumber: string }) => item.invoiceNumber)).not.toContain("NIL");
  });
});

describe("messages", () => {
  it("stores the field problems of a failed event", async () => {
    const result = await send({ ...nativeQuote({ pickup_datetime: "2027-01-05", quoted_fare: -1 }), event_id: "f-1" });
    expect(result).toMatchObject({ httpStatus: 422, body: { message: "Event payload failed validation." } });
    expect((await eventRow("f-1")).error).toBe(
      "pickup_datetime: Must include a pickup time.; quoted_fare: Must be an amount of zero or more.",
    );
  });

  it("says a shift is already saved", async () => {
    const shift = (event_id: string) => ({
      event_type: "Shift.Completed",
      event_id,
      payload: { driver_id: "D1", trips_completed: 1, total_revenue: 10, shift_id: "S-1" },
    });
    await send(shift("s-1"));
    expect((await send(shift("s-2"))).body.summary).toMatch(/already saved; it is not counted twice/);
  });

  it("rejects short knowledge text in plain words", async () => {
    const { PUT } = await import("@/app/api/knowledge/route");
    const response = await PUT(
      new Request("http://localhost/api/knowledge", { method: "PUT", body: JSON.stringify({ slug: "a", xmlContent: "x" }) }),
    );
    expect((await response.json()).message).toBe("The text must be at least 40 characters.");
  });

  it("lists anomalies in the daily summary, with advice that fits the failure", async () => {
    const { runModuleC } = await import("@/lib/workflows/module-c");
    const { shifts } = await import("@/db/schema");
    await db.insert(shifts).values(
      ["A", "B", "C", "D", "E"].map((driver) => ({
        externalId: `inc-${driver}`,
        driverId: driver,
        tripsCompleted: 1,
        totalRevenue: "10.00",
        incidentFlags: ["Late arrival"],
        completedAt: new Date(),
      })),
    );
    const { runId, audit } = await runModuleC({ trigger: "manual" });
    const [post] = (await db.select().from(artifacts).where(and(eq(artifacts.runId, runId), eq(artifacts.kind, "slack_message"))));
    expect(audit.anomalies.length).toBeGreaterThan(5);
    expect(post.body).toContain(`and ${audit.anomalies.length - 5} more under Workflows, Audit history`);
    const listed = post.body.split("\n").filter((line) => /^(Critical|Elevated|Watch), /.test(line));
    expect(listed).toHaveLength(5);
    expect(listed[0]).toMatch(/^Critical, /);
    expect(listed.join("\n")).toContain("Critical, Automation failure");
    expect(listed.findIndex((line) => line.startsWith("Elevated"))).toBeGreaterThan(0);
    expect(audit.anomalies.find((item) => item.category === "Automation failure")!.recommended_action).toMatch(
      /send a new event/,
    );
  });
});
