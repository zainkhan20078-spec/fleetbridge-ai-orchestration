import type { BookingLetterJob, WrittenLetter } from "@/lib/bookings/letter/draft";
import { draftNotes } from "@/lib/bookings/letter/template";
import { recordArtifact } from "@/lib/drafts/artifacts";
import type { DeliveryResult } from "@/lib/integrations/google/auth";
import { WORKFLOW } from "@/lib/workflows/names";

export async function saveLetter(
  runId: string,
  { providerEventId, reservation, reservationRowId, breakdown }: BookingLetterJob,
  { draft, meta, recipient, riskFlags, remarks }: WrittenLetter,
  delivery: DeliveryResult,
): Promise<void> {
  await recordArtifact({
    runId,
    kind: "gmail_draft",
    provider: "google",
    target: delivery.target,
    title: draft.subject,
    body: draft.body,
    reference: delivery.reference,
    url: delivery.url,
    mode: delivery.mode,
    metadata: {
      module: WORKFLOW.bookingLetter,
      eventType: reservation.eventType,
      recipient,
      passenger: reservation.passengerName,
      reservationRowId,
      providerEventId,
      guardrail: breakdown.guardrail,
      total: breakdown.total,
      dispatchFare: breakdown.dispatchFare,
      variancePct: breakdown.variancePct,
      reviewReason: breakdown.reviewReason,
      reviewReasons: breakdown.reviewReasons,
      quotable: breakdown.quotable,
      riskFlags,
      claudeNotes: remarks,
      notes: draftNotes(reservation, breakdown),
      internalNote: draft.internal_note ?? "",
      claudeMode: meta.mode,
      model: meta.model,
      inputTokens: meta.inputTokens,
      outputTokens: meta.outputTokens,
      retries: meta.retries,
      latencyMs: meta.latencyMs,
    },
  });
}
