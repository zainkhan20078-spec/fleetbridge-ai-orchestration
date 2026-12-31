import "../../helpers/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { reservations } from "@/db/schema";
import { countReservations, listReservations } from "@/lib/bookings/queries";
import { booking, cancel, send, tick } from "../../helpers/pipeline";

beforeAll(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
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
