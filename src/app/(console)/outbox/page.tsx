import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { DraftDetail } from "@/components/draft-detail";
import { Caution, describeDraft } from "@/components/name-board";
import { FOLLOW_UPS } from "@/components/labels";
import { ScrollList } from "@/components/scroll-list";
import { Empty, formatDateTime, PageHeader, Panel } from "@/components/ui";
import type { ArtifactRow } from "@/lib/queries";
import { countArtifacts, getArtifact, getDraftContext, getFollowUps, listArtifacts, listInvoices } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Drafts" };

const TABS = [
  { key: "waiting", label: "Waiting", filter: { reviewStatus: "pending" } },
  { key: "approved", label: "Approved", filter: { reviewStatus: "approved" } },
  { key: "rejected", label: "Rejected", filter: { reviewStatus: "rejected" } },
  { key: "slack", label: "Slack messages", filter: { kind: "slack_message" } },
  { key: "sheets", label: "Sheets rows", filter: { kind: "sheets_row" } },
  { key: "all", label: "All", filter: {} },
] as const;

type TabKey = (typeof TABS)[number]["key"];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const first = (value: string | string[] | undefined): string => (Array.isArray(value) ? value[0] : value) ?? "";

const tabFor = (artifact: ArtifactRow): TabKey => {
  if (artifact.kind === "slack_message") return "slack";
  if (artifact.kind === "sheets_row") return "sheets";
  if (artifact.reviewStatus === "pending") return "waiting";
  if (artifact.reviewStatus === "approved" || artifact.reviewStatus === "rejected") return artifact.reviewStatus;
  return "all";
};

const href = (tab: TabKey, q: string, artifact?: string): string => {
  const params = new URLSearchParams({ tab });
  if (q) params.set("q", q);
  if (artifact) params.set("artifact", artifact);
  return `/outbox?${params}`;
};

const rowText = (artifact: ArtifactRow) =>
  artifact.kind === "gmail_draft"
    ? describeDraft(artifact)
    : { name: artifact.title, purpose: artifact.target, amount: null, caution: null };

export default async function DraftsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const q = first(params.q);
  const id = first(params.artifact);
  const requested = first(params.tab);

  const [counts, chosen] = await Promise.all([countArtifacts(), UUID.test(id) ? getArtifact(id) : null]);
  const tab: TabKey =
    TABS.find((item) => item.key === requested)?.key ??
    (chosen ? tabFor(chosen) : counts.pendingReview > 0 ? "waiting" : "all");
  const active = TABS.find((item) => item.key === tab) ?? TABS[0];
  const rows = await listArtifacts({ ...active.filter, q, limit: 200, order: tab === "waiting" ? "oldest" : "newest" });
  const selected = id ? chosen : (rows[0] ?? null);
  const context = selected ? await getDraftContext(selected) : null;
  const invoices = new Map((await listInvoices()).map((invoice) => [invoice.id, invoice]));
  const followUps = new Map((await getFollowUps()).map((item) => [item.artifactId, item.reason]));
  const outdated = ({ reviewStatus, metadata }: ArtifactRow): boolean => {
    const invoice = invoices.get(String(metadata?.invoiceId));
    if (reviewStatus !== "pending" || !invoice) return false;
    return metadata?.daysPastDue !== invoice.daysPastDue || metadata?.balanceDue !== Number(invoice.balanceDue);
  };

  const tabCounts: Record<TabKey, number> = {
    waiting: counts.pendingReview,
    approved: counts.byReviewStatus.approved ?? 0,
    rejected: counts.byReviewStatus.rejected ?? 0,
    slack: counts.byKind.slack_message ?? 0,
    sheets: counts.byKind.sheets_row ?? 0,
    all: counts.total,
  };

  // Small screens show the list or one letter, never both.
  const hideWhenReading = id ? "max-lg:hidden" : "";

  return (
    <div className="space-y-5">
      <div className={`space-y-5 ${hideWhenReading}`}>
        <PageHeader title="Drafts" description="Read what was written, then approve it or say what needs to change." />
        <div className="flex flex-col gap-3 border-b border-line pb-3 xl:flex-row xl:items-end xl:justify-between">
          <nav aria-label="Filter drafts" className="flex flex-wrap gap-x-5 gap-y-1">
            {TABS.map((item) => (
              <Link
                key={item.key}
                href={href(item.key, q)}
                aria-current={item.key === tab ? "page" : undefined}
                className={`border-b-[3px] py-1.5 font-semibold ${
                  item.key === tab ? "border-coach" : "border-transparent text-slate hover:text-ink"
                }`}
              >
                {item.label} <span className="font-normal">{tabCounts[item.key]}</span>
              </Link>
            ))}
          </nav>
          <Form key={`${tab}|${q}`} action="/outbox" role="search" className="flex gap-2 xl:w-80">
            <input type="hidden" name="tab" value={tab} />
            <input type="search" name="q" defaultValue={q} aria-label="Search drafts" className="field" placeholder="Search drafts" />
            <button type="submit" className="btn btn-secondary">
              Search
            </button>
          </Form>
        </div>
      </div>

      {rows.length === 0 && !id ? (
        <Panel>
          <Empty
            title={q ? "Nothing matches that search" : tab === "waiting" ? "Nothing is waiting for you" : "Nothing here yet"}
            body={
              q
                ? "Try another name or clear the search."
                : tab === "waiting"
                  ? "New drafts appear here as bookings and invoices arrive."
                  : "Items appear here once there is something in this view."
            }
            action={
              q ? (
                <Link href={href(tab, "")} className="link">
                  Clear search
                </Link>
              ) : null
            }
          />
        </Panel>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[280px_minmax(0,1fr)] xl:grid-cols-[320px_minmax(0,1fr)]">
          <nav aria-label={`${active.label} list`} className={`panel min-w-0 overflow-hidden ${hideWhenReading}`}>
            {rows.length === 0 ? (
              <p className="p-4 text-slate">{q ? "Nothing matches that search." : "Nothing left in this view."}</p>
            ) : (
              <ScrollList current={selected?.id} className="divide-y divide-line lg:max-h-[75vh] lg:overflow-y-auto">
                {rows.map((artifact) => {
                  const text = rowText(artifact);
                  const current = artifact.id === selected?.id;
                  const followUp = followUps.get(artifact.id);
                  const caution = followUp ? FOLLOW_UPS[followUp] : outdated(artifact) ? "Out of date" : text.caution;
                  return (
                    <li key={artifact.id}>
                      <Link
                        href={href(tab, q, artifact.id)}
                        aria-current={current ? "true" : undefined}
                        className={`block border-l-4 px-4 py-3 ${
                          // Without a chosen draft a phone shows only the list, so nothing is current there.
                          !current
                            ? "border-transparent hover:bg-sunken"
                            : id
                              ? "border-lamp bg-page"
                              : "border-transparent lg:border-lamp lg:bg-page"
                        }`}
                      >
                        <span className="block break-words font-bold">{text.name}</span>
                        <span className="block text-sm text-slate">{text.purpose}</span>
                        {caution ? <Caution className="mt-1 inline-block">{caution}</Caution> : null}
                        {artifact.reviewedBy === "system" ? (
                          <span className="block text-sm text-slate">Closed automatically</span>
                        ) : null}
                        <span className="mt-1 flex items-baseline justify-between gap-3 text-sm">
                          <span className="text-[13px] text-slate">{formatDateTime(artifact.createdAt)}</span>
                          {text.amount ? <span className="font-semibold">{text.amount}</span> : null}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ScrollList>
            )}
          </nav>

          <div className={`min-w-0 ${id ? "" : "max-lg:hidden"}`}>
            {id ? (
              <Link href={href(tab, q)} className="link mb-3 inline-block py-1 lg:hidden">
                Back to drafts
              </Link>
            ) : null}
            {selected ? (
              <DraftDetail
                key={selected.id}
                artifact={selected}
                context={context}
                doneHref={href(tab, q, selected.id)}
              />
            ) : (
              <Panel>
                <Empty
                  title={id ? "That draft does not exist" : "Nothing to show"}
                  body={id ? "Choose another from the list." : "Choose an item from the list."}
                />
              </Panel>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
