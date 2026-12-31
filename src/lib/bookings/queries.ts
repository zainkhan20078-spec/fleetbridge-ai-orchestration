import { count, desc, sql } from "drizzle-orm";
import { db } from "@/db";
import { rowLimit, scalar } from "@/db/query";
import { reservations } from "@/db/schema";
import { EARLIER_CANCELLATION } from "@/lib/bookings/cancellations";
import { ensureSeeded } from "@/lib/seed";

export type ReservationRow = typeof reservations.$inferSelect & {
  /** What dispatch sent; never the calculated fare. */
  dispatchFare: number | null;
  /** Drafted although a cancellation for its reference had already arrived. */
  cancelledEarlier: boolean;
};

/** Upcoming pickups first, soonest first; then past ones, newest first. */
export async function listReservations(limit = 100): Promise<ReservationRow[]> {
  await ensureSeeded();
  const upcoming = sql`${reservations.pickupDatetime} >= now()`;
  const rows = await db
    .select()
    .from(reservations)
    .orderBy(
      sql`case when ${upcoming} then 0 else 1 end`,
      sql`case when ${upcoming} then ${reservations.pickupDatetime} end asc`,
      desc(reservations.pickupDatetime),
    )
    .limit(rowLimit(limit, 100));
  return rows.map((row) => {
    const breakdown = row.quoteBreakdown as { dispatchFare?: unknown; reviewReasons?: unknown };
    return {
      ...row,
      dispatchFare: typeof breakdown.dispatchFare === "number" ? breakdown.dispatchFare : null,
      cancelledEarlier:
        Array.isArray(breakdown.reviewReasons) && breakdown.reviewReasons.includes(EARLIER_CANCELLATION),
    };
  });
}

export async function countReservations(): Promise<number> {
  await ensureSeeded();
  return scalar(db.select({ value: count() }).from(reservations));
}
