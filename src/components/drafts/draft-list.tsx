import Link from "next/link";
import { Caution } from "@/components/drafts/name-board";
import { FOLLOW_UPS } from "@/components/labels";
import { ScrollList } from "@/components/ui/scroll-list";
import type { ArtifactRow } from "@/lib/drafts/artifacts";
import type { FollowUp } from "@/lib/drafts/context";
import { outboxHref, type TabKey } from "@/lib/drafts/outbox";
import { describeDraft } from "@/lib/drafts/summary";
import { formatShortDateTime } from "@/lib/time";

const rowText = (artifact: ArtifactRow) =>
  artifact.kind === "gmail_draft"
    ? describeDraft(artifact)
    : { name: artifact.title, purpose: artifact.target, amount: null, caution: null };

export function DraftList({
  rows,
  label,
  tab,
  q,
  id,
  selectedId,
  followUps,
  outdated,
  className,
}: {
  rows: ArtifactRow[];
  label: string;
  tab: TabKey;
  q: string;
  /** The draft named in the address, if any. */
  id: string;
  selectedId: string | undefined;
  followUps: ReadonlyMap<string, FollowUp["reason"]>;
  outdated: (artifact: ArtifactRow) => boolean;
  className: string;
}) {
  return (
    <nav aria-label={`${label} list`} className={`panel min-w-0 overflow-hidden ${className}`}>
      {rows.length === 0 ? (
        <p className="p-4 text-slate">{q ? "Nothing matches that search." : "Nothing left in this view."}</p>
      ) : (
        <ScrollList current={selectedId} className="divide-y divide-line lg:max-h-[75vh] lg:overflow-y-auto">
          {rows.map((artifact) => {
            const text = rowText(artifact);
            const current = artifact.id === selectedId;
            const followUp = followUps.get(artifact.id);
            const caution = followUp ? FOLLOW_UPS[followUp] : outdated(artifact) ? "Out of date" : text.caution;
            return (
              <li key={artifact.id}>
                <Link
                  href={outboxHref(tab, q, artifact.id)}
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
                    <span className="text-[13px] text-slate">{formatShortDateTime(artifact.createdAt)}</span>
                    {text.amount ? <span className="font-semibold">{text.amount}</span> : null}
                  </span>
                </Link>
              </li>
            );
          })}
        </ScrollList>
      )}
    </nav>
  );
}
