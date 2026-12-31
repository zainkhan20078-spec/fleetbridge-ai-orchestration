import Link from "next/link";
import type { ArtifactRow } from "@/lib/drafts/artifacts";
import { describeDraft } from "@/lib/drafts/summary";
import { formatShortDateTime } from "@/lib/time";

export function Caution({ children, className = "" }: { children: string; className?: string }) {
  return (
    <span className={`rounded bg-lamp-wash px-2 py-0.5 text-sm font-bold text-lamp-ink ${className}`}>{children}</span>
  );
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
        <Caution className="mx-auto mt-3">{board.caution}</Caution>
      ) : null}
      <span className="mt-5 flex items-baseline justify-between gap-3 border-t border-line pt-3 text-left">
        <span className="text-lg font-bold">{board.amount}</span>
        <span className="text-[13px] text-slate">{formatShortDateTime(draft.createdAt)}</span>
      </span>
      <span className="link mt-3 text-left group-hover:decoration-2">Read and decide</span>
    </Link>
  );
}
