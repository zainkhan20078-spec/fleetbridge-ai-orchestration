import { parseMetadata } from "@/lib/drafts/metadata";
import { WORKFLOW } from "@/lib/workflows/names";

// Terms that apply to an account are information, not something to put right.
const NOTE = /^Corporate account .+ terms apply\.?$/;

const nonBlank = (items: string[] | undefined): string[] => (items ?? []).filter(Boolean);

/** What a person has to check before approving a draft, and what is only worth knowing. */
export function draftChecks(stored: unknown): {
  heading: string | null;
  problems: string[];
  notes: string[];
  claudeNotes: string[];
} {
  const data = parseMetadata(stored);
  const letter = data.module === WORKFLOW.bookingLetter ? data : undefined;
  const flagged = data.module === WORKFLOW.dailyAudit ? undefined : data;
  const review = letter?.guardrail === "review";
  let reasons = nonBlank(letter?.reviewReasons);
  // Drafts written before reasons were stored one by one hold a single sentence.
  if (reasons.length === 0 && letter?.reviewReason) reasons = [letter.reviewReason];
  if (!review) reasons = [];
  const flags = nonBlank(flagged?.riskFlags);
  // Older drafts kept account terms among the flags.
  const notes = flagged?.notes ? nonBlank(flagged.notes) : flags.filter((flag) => NOTE.test(flag));
  const all = [...new Set([...reasons, ...flags.filter((flag) => !notes.includes(flag))])];
  // Claude writes its own flags, so one of them may repeat a calculated reason at greater length.
  const problems = all.filter((item) => !all.some((other) => other !== item && other.includes(item)));
  const fareOnly = problems.every((item) => /\bfare\b/i.test(item));
  return {
    heading: review || problems.length > 0 ? (fareOnly ? "Check the fare" : "Check before you approve") : null,
    problems,
    notes,
    claudeNotes: nonBlank(letter?.claudeNotes),
  };
}
