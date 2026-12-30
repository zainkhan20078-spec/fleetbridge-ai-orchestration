/**
 * MODULE A — Instant Luxury Quote Drafting
 *
 * Quote.Requested / Reservation.Created
 *   → deterministic pricing guardrail
 *   → Claude concierge draft (JSON validated)
 *   → Gmail DRAFT (never sent)
 *   → artefact persisted for dispatch review
 */
import { runClaudeJson } from "@/lib/claude/client";
import { draftNotes, fallbackQuoteDraft } from "@/lib/claude/fallbacks";
import {
  appProblems,
  buildQuoteDraftPrompt,
  buildSystemPrompt,
  claudeNotes,
  quoteDraftSchema,
  type EmailDraft,
} from "@/lib/claude/prompts";
import { BRAND } from "@/lib/config";
import type { NormalizedQuoteEvent } from "@/lib/events";
import { createGmailDraft } from "@/lib/integrations/google";
import { recordArtifact } from "@/lib/artifacts";
import type { QuoteBreakdown } from "@/lib/pricing";
import { settleTrip } from "@/lib/trips";
import {
  attempt,
  failRun,
  finishRun,
  loadKnowledgeContext,
  startRun,
  noteClaude,
  type Connections,
  type RunMode,
} from "@/lib/workflows/shared";
import type { ClaudeMeta } from "@/lib/claude/client";

export type ModuleAResult = {
  runId: string;
  status: "succeeded" | "failed";
  summary: string;
  draft: EmailDraft;
  mode: RunMode;
};

export async function runModuleA(input: {
  providerEventId: string;
  reservation: NormalizedQuoteEvent;
  reservationRowId: string;
  breakdown: QuoteBreakdown;
}): Promise<ModuleAResult> {
  const run = await startRun({ module: "A", trigger: "webhook", eventId: input.providerEventId });

  const connections: Connections = {};
  let written: ClaudeMeta | undefined;
  try {
    const knowledge = await loadKnowledgeContext();
    const prompt = buildQuoteDraftPrompt(input.reservation, input.breakdown);
    const system = buildSystemPrompt(knowledge);

    const { data: draft, meta } = await runClaudeJson<EmailDraft>({
      system,
      prompt,
      schema: quoteDraftSchema(input.breakdown, input.reservation.eventType, input.reservation),
      fallback: () => fallbackQuoteDraft(input.reservation, input.breakdown),
      maxTokens: 1800,
    });
    written = meta;
    noteClaude(connections, meta);

    const riskFlags = appProblems(input.reservation, input.breakdown);
    // The template's own flags are the app's, so only a live answer adds remarks.
    const remarks = meta.mode === "live" ? claudeNotes(draft.risk_flags ?? [], riskFlags) : [];

    const recipient = input.reservation.passengerEmail ?? BRAND.dispatchEmail;
    const delivery = await attempt(connections, "Gmail", () =>
      createGmailDraft({ to: recipient, subject: draft.subject, body: draft.body }),
    );

    await recordArtifact({
      runId: run.id,
      kind: "gmail_draft",
      provider: "google",
      target: delivery.target,
      title: draft.subject,
      body: draft.body,
      reference: delivery.reference,
      url: delivery.url,
      mode: delivery.mode,
      metadata: {
        module: "A",
        eventType: input.reservation.eventType,
        recipient,
        passenger: input.reservation.passengerName,
        reservationRowId: input.reservationRowId,
        providerEventId: input.providerEventId,
        guardrail: input.breakdown.guardrail,
        total: input.breakdown.total,
        dispatchFare: input.breakdown.dispatchFare,
        variancePct: input.breakdown.variancePct,
        reviewReason: input.breakdown.reviewReason,
        reviewReasons: input.breakdown.reviewReasons,
        quotable: input.breakdown.quotable,
        riskFlags,
        claudeNotes: remarks,
        notes: draftNotes(input.reservation, input.breakdown),
        internalNote: draft.internal_note ?? "",
        claudeMode: meta.mode,
        model: meta.model,
        inputTokens: meta.inputTokens,
        outputTokens: meta.outputTokens,
        retries: meta.retries,
        latencyMs: meta.latencyMs,
      },
    });

    const settled = await settleTrip(input.reservationRowId, input.providerEventId);

    const fare = input.breakdown.quotable
      ? `$${input.breakdown.total.toFixed(2)}, ${input.breakdown.guardrail === "match" ? "fare matches" : "check the fare"}`
      : "fare to confirm";
    const summary = `Letter drafted for ${input.reservation.passengerName}: ${fare}${
      settled === "cancelled" ? ". The trip was cancelled, so the letter was closed" : ""
    }`;
    await finishRun(run.id, {
      summary,
      meta,
      connections,
      output: {
        subject: draft.subject,
        recipient,
        guardrail: input.breakdown.guardrail,
        total: input.breakdown.total,
        internalNote: draft.internal_note ?? "",
        riskFlags,
        claudeNotes: remarks,
        draftReference: delivery.reference,
        deliveryMode: delivery.mode,
      },
    });

    return { runId: run.id, status: "succeeded", summary, draft, mode: meta.mode };
  } catch (error) {
    await failRun(run.id, error, "Booking letter workflow failed before Gmail draft creation.", {
      meta: written,
      connections,
    });
    throw error;
  }
}
