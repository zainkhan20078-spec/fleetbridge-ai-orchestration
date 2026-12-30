import "../../helpers/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { artifacts, reservations } from "@/db/schema";
import { getFollowUps } from "@/lib/drafts/context";
import { getEvent } from "@/lib/events/queries";
import { pastDue } from "../../helpers/fixtures";
import {
  approve,
  booking,
  cancel,
  draftFor,
  eventRow,
  latestReminderOf,
  paid,
  send,
  tick,
} from "../../helpers/pipeline";

const related = async (eventId: string) => (await getEvent((await eventRow(eventId)).id)).related;

beforeAll(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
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
    const [first, second] = [await latestReminderOf("ext-fp"), await latestReminderOf("ext-fc")];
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
