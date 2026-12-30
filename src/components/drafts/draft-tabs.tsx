import Link from "next/link";
import { outboxHref, type TabKey, TABS } from "@/lib/drafts/outbox";

export function DraftTabs({ tab, q, counts }: { tab: TabKey; q: string; counts: Record<TabKey, number> }) {
  return (
    <nav aria-label="Filter drafts" className="flex flex-wrap gap-x-5 gap-y-1">
      {TABS.map((item) => (
        <Link
          key={item.key}
          href={outboxHref(item.key, q)}
          aria-current={item.key === tab ? "page" : undefined}
          className={`border-b-[3px] py-1.5 font-semibold ${
            item.key === tab ? "border-coach" : "border-transparent text-slate hover:text-ink"
          }`}
        >
          {item.label} <span className="font-normal">{counts[item.key]}</span>
        </Link>
      ))}
    </nav>
  );
}
