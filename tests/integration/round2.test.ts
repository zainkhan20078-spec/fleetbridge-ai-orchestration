import "../helpers/db";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { artifacts, invoices, reservations, shifts, webhookEvents } from "@/db/schema";
import { ingestWebhook } from "@/lib/pipeline";
import { countReservations, getDraftContext, getEvent, getFollowUps, listReservations } from "@/lib/queries";
import { reviewArtifact } from "@/lib/reviews";
import { nativeQuote, pastDue } from "../helpers/fixtures";

const send = (body: unknown) =>
  ingestWebhook({ rawBody: JSON.stringify(body), headers: new Headers(), transport: "simulator" });
const eventRow = async (eventId: string) =>
  (await db.select().from(webhookEvents).where(eq(webhookEvents.eventId, eventId)))[0];
const related = async (eventId: string) => (await getEvent((await eventRow(eventId)).id)).related;
const invoiceRow = async (externalId: string) =>
  (await db.select().from(invoices).where(eq(invoices.externalId, externalId)))[0];
const drafts = () => db.select().from(artifacts).where(eq(artifacts.kind, "gmail_draft")).orderBy(artifacts.createdAt);
const draftFor = async (eventId: string) => (await drafts()).find((row) => row.metadata?.providerEventId === eventId)!;
const reminderOf = async (externalId: string) => {
  const { id } = await invoiceRow(externalId);
  return (await drafts()).filter((row) => row.metadata?.invoiceId === id).at(-1)!;
};
const approve = (id: string) => reviewArtifact(id, { decision: "approved", reviewer: "console" });
const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

const paid = (eventId: string, payload: Record<string, unknown>) => ({
  event_type: "Invoice.Paid",
  event_id: eventId,
  payload,
});
const cancel = (eventId: string, ref: string, extra: Record<string, unknown> = {}) => ({
  event_type: "Reservation.Cancelled",
  event_id: eventId,
  payload: { reservation_id: ref, ...extra },
});
const booking = (eventId: string, ref: string, extra: Record<string, unknown> = {}) => ({
  ...nativeQuote({ reservation_id: ref, ...extra }),
  event_type: "Reservation.Created",
  event_id: eventId,
});

beforeAll(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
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
    const letter = await reminderOf("ext-pp");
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

describe("nothing matched", () => {
  it("is said for a cancellation and a payment", async () => {
    const missing = await send(cancel("n-c", "RES-NONE", { passenger_name: "Ms. Jo Park" }));
    expect(missing.body.routed).toBe("no-match");
    expect((await eventRow("n-c")).normalized).toMatchObject({ passengerName: "Ms. Jo Park" });
    expect(await related("n-c")).toBeNull();
    expect((await send(paid("n-p", { invoice_number: "NOPE" }))).body.routed).toBe("no-match");
  });
});

describe("events lead to their record", () => {
  it("names the passenger of a cancelled booking and links the letter", async () => {
    await send(booking("e-b", "RES-E"));
    const letter = await draftFor("e-b");
    await approve(letter.id);
    await send(cancel("e-c", "RES-E"));
    expect((await eventRow("e-c")).normalized).toMatchObject({ passengerName: "Mr. Marcus Whitcombe" });
    const expected = { kind: "booking", name: "Mr. Marcus Whitcombe", artifactId: letter.id };
    expect(await related("e-c")).toEqual(expected);
    expect(await related("e-b")).toEqual(expected);
  });
});

describe("approved letters that events have overtaken", () => {
  it("lists cancelled trips, paid invoices and lower balances", async () => {
    await send(pastDue("f-paid", { invoice_id: "ext-fp", invoice_number: "FP" }));
    await send(pastDue("f-part", { invoice_id: "ext-fc", invoice_number: "FC" }));
    const [first, second] = [await reminderOf("ext-fp"), await reminderOf("ext-fc")];
    await approve(first.id);
    await approve(second.id);
    const own = async () => (await getFollowUps()).filter((item) => [first.id, second.id].includes(item.artifactId));
    expect(await own()).toEqual([]);

    await tick();
    await send(paid("f-pay", { invoice_id: "ext-fp" }));
    await send(paid("f-pay-part", { invoice_id: "ext-fc", balance_due: 1 }));
    expect((await own()).map((item) => item.reason).sort()).toEqual(["changed", "paid"]);
    const trip = await draftFor("e-b");
    expect(await getFollowUps()).toContainEqual({ artifactId: trip.id, name: "Mr. Marcus Whitcombe", reason: "cancelled" });

    // Old approvals clear themselves; a passed trip does too.
    await db.update(artifacts).set({ reviewedAt: new Date(Date.now() - 8 * 86_400_000) });
    await db.update(reservations).set({ pickupDatetime: new Date(Date.now() - 1000) });
    expect(await getFollowUps()).toEqual([]);
  });
});

describe("bookings list", () => {
  it("shows upcoming first, the dispatch fare only when sent, and earlier cancellations", async () => {
    await db.delete(reservations);
    const at = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
    await send(cancel("l-c", "RES-L"));
    await tick();
    await send(booking("l-past", "RES-P", { pickup_datetime: at(-2) }));
    await send(booking("l-older", "RES-O", { pickup_datetime: at(-9) }));
    await send(booking("l-far", "RES-F", { pickup_datetime: at(9), quoted_fare: undefined }));
    await send(booking("l-soon", "RES-L", { pickup_datetime: at(1) }));
    const rows = await listReservations();
    expect(rows.map((row) => row.externalId)).toEqual(["RES-L", "RES-F", "RES-P", "RES-O"]);
    expect(rows[0]).toMatchObject({ dispatchFare: 135.6, cancelledEarlier: true });
    expect(rows[1]).toMatchObject({ dispatchFare: null, cancelledEarlier: false });
    expect(await countReservations()).toBe(4);
    expect(await listReservations(1)).toHaveLength(1);
  });
});

describe("audit wording", () => {
  it("names the incidents and gives advice that fits the failures", async () => {
    await db.delete(shifts);
    await db.insert(shifts).values({
      externalId: "s-1",
      driverId: "D1",
      driverName: "Marcus Ortega",
      tripsCompleted: 2,
      totalRevenue: "10.00",
      incidentFlags: ["Passenger complained about late pickup"],
      completedAt: new Date(),
    });
    await send({ ...nativeQuote({ passenger_name: "" }), event_id: "a-bad" });
    const { runModuleC } = await import("@/lib/workflows/module-c");
    const { audit } = await runModuleC({ trigger: "manual" });
    expect(audit.recommendations).toContain("Follow up: Marcus Ortega, Passenger complained about late pickup.");
    expect(audit.recommendations).toContain("Correct the rejected events in dispatch and send new ones.");
    expect(audit.recommendations).not.toContain("Clear the failed webhook events.");
    expect(audit.executive_summary).toMatch(/reminders drafted: \d/);
    const [row] = await db.select().from(artifacts).where(eq(artifacts.kind, "sheets_row"));
    expect(row.body).toContain("Marcus Ortega");
  });
});
