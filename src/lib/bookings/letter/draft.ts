import { buildQuoteDraftPrompt } from "@/lib/bookings/letter/prompt";
import { type LetterDraft, quoteDraftSchema } from "@/lib/bookings/letter/schema";
import { templateLetter } from "@/lib/bookings/letter/template";
import { appProblems, claudeNotes } from "@/lib/bookings/letter/wording";
import type { QuoteBreakdown } from "@/lib/bookings/pricing";
import type { ClaudeMeta } from "@/lib/claude/client";
import { BRAND } from "@/lib/config";
import type { NormalizedQuoteEvent } from "@/lib/events/types";
import { askClaude, type Progress } from "@/lib/workflows/claude-step";

export type BookingLetterJob = {
  providerEventId: string;
  reservation: NormalizedQuoteEvent;
  reservationRowId: string;
  breakdown: QuoteBreakdown;
};

export type WrittenLetter = {
  draft: LetterDraft;
  meta: ClaudeMeta;
  recipient: string;
  riskFlags: string[];
  remarks: string[];
};

export async function draftLetter(job: BookingLetterJob, progress: Progress): Promise<WrittenLetter> {
  const { reservation, breakdown } = job;
  const { data: draft, meta } = await askClaude<LetterDraft>(progress, {
    prompt: buildQuoteDraftPrompt(reservation, breakdown),
    schema: quoteDraftSchema(breakdown, reservation.eventType, reservation),
    fallback: () => templateLetter(reservation, breakdown),
    maxTokens: 1800,
  });
  const riskFlags = appProblems(reservation, breakdown);
  // The template's own flags are the app's, so only a live answer adds remarks.
  const remarks = meta.mode === "live" ? claudeNotes(draft.risk_flags ?? [], riskFlags) : [];
  return { draft, meta, recipient: reservation.passengerEmail ?? BRAND.dispatchEmail, riskFlags, remarks };
}
