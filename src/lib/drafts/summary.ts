import type { ArtifactRow } from "@/lib/drafts/artifacts";
import { draftChecks } from "@/lib/drafts/checks";
import { parseMetadata } from "@/lib/drafts/metadata";
import { formatUsd } from "@/lib/money";
import { WORKFLOW } from "@/lib/workflows/names";

type Board = { name: string; purpose: string; amount: string | null; caution: string | null };

const LETTERS: Record<string, string> = { "Quote.Requested": "Quote", "Reservation.Created": "Booking request" };

/** How a draft is named on its board and in the list. */
export function describeDraft(draft: ArtifactRow): Board {
  const data = parseMetadata(draft.metadata);
  const caution = draft.reviewStatus === "pending" ? draftChecks(draft.metadata).heading : null;
  if (data.module === WORKFLOW.invoiceReminder) {
    return {
      name: data.corporateName ?? draft.title,
      purpose: `Invoice reminder, ${data.daysPastDue ?? "?"} days overdue`,
      amount: formatUsd(data.balanceDue),
      caution,
    };
  }
  const letter = data.module === WORKFLOW.bookingLetter ? data : undefined;
  return {
    name: letter?.passenger ?? draft.title,
    purpose: LETTERS[letter?.eventType ?? ""] ?? "Booking letter",
    amount: letter?.quotable === false ? "Fare to confirm" : formatUsd(letter?.total),
    caution,
  };
}
