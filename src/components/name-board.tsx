import Link from "next/link";
import { formatDateTime } from "@/components/ui";
import { formatUsd } from "@/lib/pricing";
import type { ArtifactRow } from "@/lib/queries";

type Board = { name: string; purpose: string; amount: string; caution: string | null };

export function describeDraft(draft: ArtifactRow): Board {
  const data = (draft.metadata ?? {}) as Record<string, unknown>;
  if (data.module === "B") {
    return {
      name: String(data.corporateName ?? draft.title),
      purpose: `Invoice reminder, ${String(data.daysPastDue ?? "?")} days overdue`,
      amount: formatUsd(data.balanceDue as number | null),
      caution: null,
    };
  }
  return {
    name: String(data.passenger ?? draft.title),
    purpose: "Booking confirmation",
    amount: formatUsd(data.total as number | null),
    caution: data.guardrail === "review" ? "Check the fare" : null,
  };
}

export function NameBoard({ draft }: { draft: ArtifactRow }) {
  const board = describeDraft(draft);
  return (
    <Link href={`/outbox?artifact=${draft.id}`} className="name-board group px-5 pb-4 pt-6">
      <span className="flex flex-1 flex-col items-center justify-center">
        <span className="name-board-name">{board.name}</span>
        <span className="mt-2 text-slate">{board.purpose}</span>
      </span>
      {board.caution ? (
        <span className="mx-auto mt-3 rounded bg-lamp-wash px-2 py-0.5 text-sm font-bold text-lamp-ink">
          {board.caution}
        </span>
      ) : null}
      <span className="mt-5 flex items-baseline justify-between gap-3 border-t border-line pt-3 text-left">
        <span className="text-lg font-bold">{board.amount}</span>
        <span className="text-[13px] text-slate">{formatDateTime(draft.createdAt)}</span>
      </span>
      <span className="link mt-3 text-left group-hover:decoration-2">Read and decide</span>
    </Link>
  );
}
