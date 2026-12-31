import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { DraftDetail } from "@/components/drafts/draft-detail";
import { DraftList } from "@/components/drafts/draft-list";
import { DraftTabs } from "@/components/drafts/draft-tabs";
import { Empty, PageHeader, Panel } from "@/components/ui/primitives";
import { getDraftContext, getFollowUps } from "@/lib/drafts/context";
import { activeTab, isWaitingAndOutdated, listFilter, outboxHref, tabCounts } from "@/lib/drafts/outbox";
import { countArtifacts, getArtifact, listArtifacts } from "@/lib/drafts/queries";
import { listInvoices } from "@/lib/invoices/queries";
import { isUuid } from "@/lib/uuid";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Drafts" };

const first = (value: string | string[] | undefined): string => (Array.isArray(value) ? value[0] : value) ?? "";

export default async function DraftsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const q = first(params.q);
  const id = first(params.artifact);
  const requested = first(params.tab);

  const [counts, chosen] = await Promise.all([countArtifacts(), isUuid(id) ? getArtifact(id) : null]);
  const active = activeTab(requested, chosen, counts.pendingReview);
  const tab = active.key;
  const rows = await listArtifacts(listFilter(active, q));
  const selected = id ? chosen : (rows[0] ?? null);
  const context = selected ? await getDraftContext(selected) : null;
  const invoices = new Map((await listInvoices()).map((invoice) => [invoice.id, invoice]));
  const followUps = new Map((await getFollowUps()).map((item) => [item.artifactId, item.reason]));

  // Small screens show the list or one letter, never both.
  const hideWhenReading = id ? "max-lg:hidden" : "";

  return (
    <div className="space-y-5">
      <div className={`space-y-5 ${hideWhenReading}`}>
        <PageHeader title="Drafts" description="Read what was written, then approve it or say what needs to change." />
        <div className="flex flex-col gap-3 border-b border-line pb-3 xl:flex-row xl:items-end xl:justify-between">
          <DraftTabs tab={tab} q={q} counts={tabCounts(counts)} />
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
                <Link href={outboxHref(tab, "")} className="link">
                  Clear search
                </Link>
              ) : null
            }
          />
        </Panel>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[280px_minmax(0,1fr)] xl:grid-cols-[320px_minmax(0,1fr)]">
          <DraftList
            rows={rows}
            label={active.label}
            tab={tab}
            q={q}
            id={id}
            selectedId={selected?.id}
            followUps={followUps}
            outdated={(artifact) => isWaitingAndOutdated(artifact, invoices)}
            className={hideWhenReading}
          />

          <div className={`min-w-0 ${id ? "" : "max-lg:hidden"}`}>
            {id ? (
              <Link href={outboxHref(tab, q)} className="link mb-3 inline-block py-1 lg:hidden">
                Back to drafts
              </Link>
            ) : null}
            {selected ? (
              <DraftDetail
                key={selected.id}
                artifact={selected}
                context={context}
                doneHref={outboxHref(tab, q, selected.id)}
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
