import { settleTrip } from "@/lib/bookings/cancellations";
import { type BookingLetterJob, draftLetter, type WrittenLetter } from "@/lib/bookings/letter/draft";
import { saveLetter } from "@/lib/bookings/letter/save";
import type { LetterDraft } from "@/lib/bookings/letter/schema";
import type { DeliveryResult } from "@/lib/integrations/google/auth";
import { createGmailDraft } from "@/lib/integrations/google/gmail";
import type { Progress } from "@/lib/workflows/claude-step";
import { attempt } from "@/lib/workflows/connections";
import { WORKFLOW } from "@/lib/workflows/names";
import { failRun, finishRun, type RunMode, startRun } from "@/lib/workflows/runs";

type BookingLetterResult = {
  runId: string;
  status: "succeeded";
  summary: string;
  draft: LetterDraft;
  mode: RunMode;
};

const summarize = ({ reservation, breakdown }: BookingLetterJob, settled: "drafted" | "cancelled"): string => {
  const fare = breakdown.quotable
    ? `$${breakdown.total.toFixed(2)}, ${breakdown.guardrail === "match" ? "fare matches" : "check the fare"}`
    : "fare to confirm";
  const closed = settled === "cancelled" ? ". The trip was cancelled, so the letter was closed" : "";
  return `Letter drafted for ${reservation.passengerName}: ${fare}${closed}`;
};

const runOutput = (
  { breakdown }: BookingLetterJob,
  { draft, recipient, riskFlags, remarks }: WrittenLetter,
  delivery: DeliveryResult,
) => ({
  subject: draft.subject,
  recipient,
  guardrail: breakdown.guardrail,
  total: breakdown.total,
  internalNote: draft.internal_note ?? "",
  riskFlags,
  claudeNotes: remarks,
  draftReference: delivery.reference,
  deliveryMode: delivery.mode,
});

export async function runBookingLetter(job: BookingLetterJob): Promise<BookingLetterResult> {
  const run = await startRun({ module: WORKFLOW.bookingLetter, trigger: "webhook", eventId: job.providerEventId });
  const progress: Progress = { connections: {} };
  try {
    const letter = await draftLetter(job, progress);
    const { draft, meta, recipient } = letter;
    const delivery = await attempt(progress.connections, "Gmail", () =>
      createGmailDraft({ to: recipient, subject: draft.subject, body: draft.body }),
    );
    await saveLetter(run.id, job, letter, delivery);
    const summary = summarize(job, await settleTrip(job.reservationRowId, job.providerEventId));
    const output = runOutput(job, letter, delivery);
    await finishRun(run.id, { summary, meta, connections: progress.connections, output });
    return { runId: run.id, status: "succeeded", summary, draft, mode: meta.mode };
  } catch (error) {
    await failRun(run.id, error, "Booking letter workflow failed before Gmail draft creation.", progress);
    throw error;
  }
}
