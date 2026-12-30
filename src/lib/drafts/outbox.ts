/** Which drafts the Drafts page shows, and what it says about each. */
import type { ArtifactRow } from "@/lib/drafts/artifacts";
import { reminderMetadata } from "@/lib/drafts/metadata";
import { isOutdated } from "@/lib/invoices/reminders";

export const TABS = [
  { key: "waiting", label: "Waiting", filter: { reviewStatus: "pending" } },
  { key: "approved", label: "Approved", filter: { reviewStatus: "approved" } },
  { key: "rejected", label: "Rejected", filter: { reviewStatus: "rejected" } },
  { key: "slack", label: "Slack messages", filter: { kind: "slack_message" } },
  { key: "sheets", label: "Sheets rows", filter: { kind: "sheets_row" } },
  { key: "all", label: "All", filter: {} },
] as const;

export type TabKey = (typeof TABS)[number]["key"];

export const tabFor = (draft: Pick<ArtifactRow, "kind" | "reviewStatus">): TabKey => {
  if (draft.kind === "slack_message") return "slack";
  if (draft.kind === "sheets_row") return "sheets";
  if (draft.reviewStatus === "pending") return "waiting";
  if (draft.reviewStatus === "approved" || draft.reviewStatus === "rejected") return draft.reviewStatus;
  return "all";
};

/** The tab asked for; else the one holding the chosen draft; else whatever needs a decision. */
export const activeTab = (
  requested: string,
  chosen: Pick<ArtifactRow, "kind" | "reviewStatus"> | null,
  pendingReview: number,
) => {
  const key = TABS.find((tab) => tab.key === requested)?.key ?? (chosen ? tabFor(chosen) : pendingReview > 0 ? "waiting" : "all");
  return TABS.find((tab) => tab.key === key) ?? TABS[0];
};

/** What the list query is asked for. Drafts waiting longest come first. */
export const listFilter = (tab: (typeof TABS)[number], q: string) => ({
  ...tab.filter,
  q,
  limit: 200,
  order: tab.key === "waiting" ? ("oldest" as const) : ("newest" as const),
});

export const tabCounts = (counts: {
  total: number;
  pendingReview: number;
  byKind: Record<string, number>;
  byReviewStatus: Record<string, number>;
}): Record<TabKey, number> => ({
  waiting: counts.pendingReview,
  approved: counts.byReviewStatus.approved ?? 0,
  rejected: counts.byReviewStatus.rejected ?? 0,
  slack: counts.byKind.slack_message ?? 0,
  sheets: counts.byKind.sheets_row ?? 0,
  all: counts.total,
});

export const outboxHref = (tab: TabKey, q: string, artifact?: string): string => {
  const params = new URLSearchParams({ tab });
  if (q) params.set("q", q);
  if (artifact) params.set("artifact", artifact);
  return `/outbox?${params}`;
};

/** A reminder still waiting whose invoice has moved on since it was written. */
export const isWaitingAndOutdated = (
  draft: Pick<ArtifactRow, "reviewStatus" | "metadata">,
  invoices: ReadonlyMap<string, Parameters<typeof isOutdated>[1]>,
): boolean => {
  const invoice = invoices.get(reminderMetadata(draft.metadata)?.invoiceId ?? "");
  return draft.reviewStatus === "pending" && invoice !== undefined && isOutdated(draft, invoice);
};
