import { describe, expect, it } from "vitest";
import {
  activeTab,
  isWaitingAndOutdated,
  listFilter,
  outboxHref,
  tabCounts,
  tabFor,
} from "@/lib/drafts/outbox";

const draft = (reviewStatus: string, kind = "gmail_draft") => ({ kind, reviewStatus });

describe("choosing a tab", () => {
  it.each([
    [draft("pending"), "waiting"],
    [draft("approved"), "approved"],
    [draft("rejected"), "rejected"],
    [draft("not_required"), "all"],
    [draft("not_required", "slack_message"), "slack"],
    [draft("not_required", "sheets_row"), "sheets"],
  ])("files %o under %s", (row, tab) => {
    expect(tabFor(row)).toBe(tab);
  });

  it("prefers the tab asked for, then the chosen draft's, then whatever is waiting", () => {
    expect(activeTab("sheets", draft("pending"), 3).key).toBe("sheets");
    expect(activeTab("", draft("approved"), 3).key).toBe("approved");
    expect(activeTab("nonsense", null, 3).key).toBe("waiting");
    expect(activeTab("", null, 0).key).toBe("all");
  });
});

describe("the list", () => {
  it("shows the longest wait first, and elsewhere the newest", () => {
    expect(listFilter(activeTab("waiting", null, 0), "wynn")).toEqual({
      reviewStatus: "pending",
      q: "wynn",
      limit: 200,
      order: "oldest",
    });
    expect(listFilter(activeTab("slack", null, 0), "")).toEqual({ kind: "slack_message", q: "", limit: 200, order: "newest" });
  });

  it("counts each tab, zero where nothing is stored", () => {
    const counts = { total: 4, pendingReview: 3, byKind: { sheets_row: 1 }, byReviewStatus: { pending: 3 } };
    expect(tabCounts(counts)).toEqual({ waiting: 3, approved: 0, rejected: 0, slack: 0, sheets: 1, all: 4 });
  });

  it("keeps the tab, the search and the chosen draft in the address", () => {
    expect(outboxHref("all", "")).toBe("/outbox?tab=all");
    expect(outboxHref("waiting", "Red & Co", "abc")).toBe("/outbox?tab=waiting&q=Red+%26+Co&artifact=abc");
  });
});

describe("a waiting reminder whose invoice has moved on", () => {
  const invoices = new Map([["i-1", { status: "escalated", daysPastDue: 50, balanceDue: "900.00" }]]);
  const reminder = (daysPastDue: number, balanceDue: number, reviewStatus = "pending") => ({
    reviewStatus,
    metadata: { module: "invoice-reminder", invoiceId: "i-1", daysPastDue, balanceDue },
  });

  it("is out of date when the days or the balance differ", () => {
    expect(isWaitingAndOutdated(reminder(50, 900), invoices)).toBe(false);
    expect(isWaitingAndOutdated(reminder(40, 900), invoices)).toBe(true);
    expect(isWaitingAndOutdated(reminder(50, 800), invoices)).toBe(true);
  });

  it("is not marked once decided, or when it points at no listed invoice", () => {
    expect(isWaitingAndOutdated(reminder(40, 900, "approved"), invoices)).toBe(false);
    expect(isWaitingAndOutdated({ reviewStatus: "pending", metadata: null }, invoices)).toBe(false);
  });
});
