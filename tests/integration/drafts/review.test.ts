import "../../helpers/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { countArtifacts, listArtifacts } from "@/lib/drafts/queries";
import { reviewArtifact } from "@/lib/drafts/reviews";
import { listEvents } from "@/lib/events/queries";
import { nativeQuote, pastDue } from "../../helpers/fixtures";
import { draftsFor, send } from "../../helpers/pipeline";

beforeAll(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("review", () => {
  it("has exactly one winner when two reviewers act together", async () => {
    await send({ ...nativeQuote(), event_id: "evt-review" });
    const [draft] = await draftsFor("evt-review");
    const results = await Promise.all([
      reviewArtifact(draft.id, { decision: "approved", reviewer: "console" }),
      reviewArtifact(draft.id, { decision: "rejected", note: "wrong time", reviewer: "console" }),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.find((result) => !result.ok)).toEqual({ ok: false, reason: "already_reviewed" });
  });

  it("reports unknown and non-reviewable artifacts", async () => {
    await send(pastDue("ar-slack", { invoice_id: "ext-slack" }));
    const [slack] = await listArtifacts({ kind: "slack_message" });
    const decide = (id: string) => reviewArtifact(id, { decision: "approved", reviewer: "console" });
    expect(await decide(slack.id)).toEqual({ ok: false, reason: "not_reviewable" });
    expect(await decide("00000000-0000-0000-0000-000000000000")).toEqual({ ok: false, reason: "not_found" });
    expect(await decide("nope")).toEqual({ ok: false, reason: "not_found" });
  });
});

describe("read model", () => {
  it("filters in SQL before the limit and takes wildcards literally", async () => {
    expect(await listEvents({ q: "%" })).toEqual([]);
    expect((await listEvents({ q: "EVT-REVIEW", limit: 1 })).map((row) => row.eventId)).toEqual(["evt-review"]);
    expect(await listArtifacts({ limit: Number.NaN, reviewStatus: "rejected" })).toBeInstanceOf(Array);
    const counts = await countArtifacts();
    expect(counts.total).toBe(Object.values(counts.byKind).reduce((a, b) => a + b, 0));
    expect(counts.pendingReview).toBeGreaterThan(0);
  });
});

it("counts artifacts by kind and by review status", async () => {
  const counts = await countArtifacts();
  const sum = (record: Record<string, number>) => Object.values(record).reduce((a, b) => a + b, 0);
  expect(sum(counts.byKind)).toBe(counts.total);
  expect(sum(counts.byReviewStatus)).toBe(counts.total);
  expect(counts.pendingReview).toBe(counts.byReviewStatus.pending);
});
