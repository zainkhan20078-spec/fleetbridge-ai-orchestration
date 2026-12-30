import Link from "next/link";
import { formatDateTime } from "@/components/ui";
import { formatUsd } from "@/lib/pricing";
import type { ArtifactRow } from "@/lib/queries";

type Data = Record<string, unknown>;

type Board = { name: string; purpose: string; amount: string | null; caution: string | null };

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.map(String).filter(Boolean) : []);

// Terms that apply to an account are information, not something to put right.
const NOTE = /^Corporate account .+ terms apply\.?$/;

/** What a person has to check before approving a draft, and what is only worth knowing. */
export function draftChecks(data: Data): {
  heading: string | null;
  problems: string[];
  notes: string[];
  claudeNotes: string[];
} {
  const review = data.guardrail === "review";
  let reasons = strings(data.reviewReasons);
  // Drafts written before reasons were stored one by one hold a single sentence.
  if (reasons.length === 0 && typeof data.reviewReason === "string" && data.reviewReason) reasons = [data.reviewReason];
  if (!review) reasons = [];
  const flags = strings(data.riskFlags);
  // Older drafts kept account terms among the flags.
  const notes = Array.isArray(data.notes) ? strings(data.notes) : flags.filter((flag) => NOTE.test(flag));
  const all = [...new Set([...reasons, ...flags.filter((flag) => !notes.includes(flag))])];
  // Claude writes its own flags, so one of them may repeat a calculated reason at greater length.
  const problems = all.filter((item) => !all.some((other) => other !== item && other.includes(item)));
  const fareOnly = problems.every((item) => /\bfare\b/i.test(item));
  return {
    heading: review || problems.length > 0 ? (fareOnly ? "Check the fare" : "Check before you approve") : null,
    problems,
    notes,
    claudeNotes: strings(data.claudeNotes),
  };
}

const LETTERS: Record<string, string> = { "Quote.Requested": "Quote", "Reservation.Created": "Booking request" };

export function describeDraft(draft: ArtifactRow): Board {
  const data = (draft.metadata ?? {}) as Data;
  const caution = draft.reviewStatus === "pending" ? draftChecks(data).heading : null;
  if (data.module === "B") {
    return {
      name: String(data.corporateName ?? draft.title),
      purpose: `Invoice reminder, ${String(data.daysPastDue ?? "?")} days overdue`,
      amount: formatUsd(data.balanceDue as number | null),
      caution,
    };
  }
  return {
    name: String(data.passenger ?? draft.title),
    purpose: LETTERS[String(data.eventType)] ?? "Booking letter",
    amount: data.quotable === false ? "Fare to confirm" : formatUsd(data.total as number | null),
    caution,
  };
}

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
        <span className="text-[13px] text-slate">{formatDateTime(draft.createdAt)}</span>
      </span>
      <span className="link mt-3 text-left group-hover:decoration-2">Read and decide</span>
    </Link>
  );
}
