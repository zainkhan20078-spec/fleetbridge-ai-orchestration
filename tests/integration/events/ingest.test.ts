import "../../helpers/db";
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { artifacts, pricingRules, reservations, webhookEvents } from "@/db/schema";
import { getEvent } from "@/lib/events/queries";
import { nativeQuote } from "../../helpers/fixtures";
import { cancel, draftsFor, eventRow, paid, send } from "../../helpers/pipeline";

beforeAll(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const related = async (eventId: string) => (await getEvent((await eventRow(eventId)).id)).related;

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

describe("nothing matched", () => {
  it("is said for a cancellation and a payment", async () => {
    const missing = await send(cancel("n-c", "RES-NONE", { passenger_name: "Ms. Jo Park" }));
    expect(missing.body.routed).toBe("no-match");
    expect((await eventRow("n-c")).normalized).toMatchObject({ passengerName: "Ms. Jo Park" });
    expect(await related("n-c")).toBeNull();
    expect((await send(paid("n-p", { invoice_number: "NOPE" }))).body.routed).toBe("no-match");
  });
});

describe("what a failed or repeated event says", () => {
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

});
