import { z } from "zod";
import {
  arrivalSentence,
  letterStatus,
  type QuoteEventType,
  withheldRate,
} from "@/lib/bookings/letter/wording";
import type { QuoteBreakdown } from "@/lib/bookings/pricing";
import { checkAmounts } from "@/lib/claude/amounts";
import type { NormalizedQuoteEvent } from "@/lib/events/types";

export const letterSchema = z.object({
  subject: z.string().trim().min(4).max(180),
  body: z.string().trim().min(40),
  internal_note: z.string().trim().max(600).optional().default(""),
  // Uncapped here: a surplus remark is dropped by claudeNotes, not a reason to lose the letter.
  risk_flags: z.array(z.string().trim()).optional().default([]),
});

export type LetterDraft = z.infer<typeof letterSchema>;

const AIRPORT_PROCEDURE = /curbside|outer curb|baggage claim|between pillars|limousine lot|level 0|wheels.down/i;

export const quoteDraftSchema = (breakdown: QuoteBreakdown, eventType: QuoteEventType, reservation?: NormalizedQuoteEvent) =>
  letterSchema.superRefine((draft, context) => {
    if (reservation) {
      const sentence = arrivalSentence(reservation, breakdown);
      if (!draft.body.includes(sentence)) {
        context.addIssue({ code: "custom", message: "Draft does not carry the arrival sentence as supplied." });
      }
      // An address may use the same words, so both are set aside first.
      const rest = [sentence, reservation.pickupLocation.raw, reservation.dropoffLocation.raw].reduce(
        (body, known) => body.split(known).join(" "),
        draft.body,
      );
      if (AIRPORT_PROCEDURE.test(rest)) context.addIssue({ code: "custom", message: "Draft adds airport pickup procedure." });
    }
    const allowed = breakdown.quotable
      ? [...breakdown.lines.map((line) => line.amount), breakdown.subtotal, breakdown.total]
      : [];
    const required = breakdown.guardrail === "match" ? breakdown.total : null;
    checkAmounts(`${draft.subject}\n${draft.body}`, allowed, required, context);
    const unmatched = breakdown.unmatchedVehicle?.toLowerCase();
    if (unmatched && `${draft.subject}\n${draft.body}`.toLowerCase().includes(unmatched)) {
      context.addIssue({ code: "custom", message: "Draft repeats a vehicle that matched no rate." });
    }
    if (!breakdown.quotable && !draft.body.includes(withheldRate(breakdown))) {
      context.addIssue({ code: "custom", message: "Draft does not say who will write with the fare." });
    }
    if (/confirm/i.test(draft.subject)) {
      context.addIssue({ code: "custom", message: "Subject reads as a confirmation." });
    }
    if (!draft.body.includes(letterStatus(eventType, breakdown.quotable))) {
      context.addIssue({ code: "custom", message: "Draft does not say that nothing is booked yet." });
    }
  });
