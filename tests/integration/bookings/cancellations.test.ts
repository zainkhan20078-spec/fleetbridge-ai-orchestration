import "../../helpers/db";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { reservations } from "@/db/schema";
import { getDraftContext } from "@/lib/drafts/context";
import { reviewArtifact } from "@/lib/drafts/reviews";
import { nativeQuote } from "../../helpers/fixtures";
import { booking, cancel, draftFor, eventRow, send } from "../../helpers/pipeline";

const trips = (ref: string) => db.select().from(reservations).where(eq(reservations.externalId, ref));
const CLOSED = "Closed automatically: the trip was cancelled.";

beforeAll(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("cancellations", () => {
  it("cancels the trip and closes the pending letter, once however often it arrives", async () => {
    await send(booking("b-1", "RES-1"));
    const result = await send(cancel("c-1", "RES-1", {}, "reservation_canceled"));
    expect(result).toMatchObject({ httpStatus: 202, body: { routed: "booking-cancelled" } });
    expect((await trips("RES-1")).map((row) => row.status)).toEqual(["cancelled"]);
    const letter = await draftFor("b-1");
    expect(letter).toMatchObject({ reviewStatus: "rejected", reviewedBy: "system", reviewNote: CLOSED });
    expect(letter.metadata).toMatchObject({ eventType: "Reservation.Created", reviewReasons: [] });
    expect((await getDraftContext(letter)).tripCancelled).toBe(true);
    expect(await send(cancel("c-1", "RES-1"))).toMatchObject({ httpStatus: 200, body: { duplicate: true } });
    expect((await send(cancel("c-1b", "RES-1", {}, "ReservationCancel"))).httpStatus).toBe(202);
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
