/**
 * MODULE B — Accounts Receivable Corporate Escalation
 *
 * Triggered by Invoice.PastDue webhooks or the scheduled AR sweep once
 * days_past_due exceeds the configured threshold (default 30).
 *   → Claude escalation draft (JSON validated)
 *   → Gmail DRAFT for the controller
 *   → high-priority Slack card in #ar-alerts with a link to the draft
 *   → invoice status moves to `escalated`
 *
 * An escalated invoice is re-drafted only on a request for that invoice; a resolved one never is.
 */
import { and, eq, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { invoices } from "@/db/schema";
import { runClaudeJson } from "@/lib/claude/client";
import { fallbackArDraft } from "@/lib/claude/fallbacks";
import {
  arDraftSchema,
  buildArEscalationPrompt,
  buildSystemPrompt,
  type ArEscalationDraft,
} from "@/lib/claude/prompts";
import { BRAND, WORKFLOW_CONFIG } from "@/lib/config";
import { closePendingReminders } from "@/lib/invoices";
import { artifactUrl, recordArtifact } from "@/lib/artifacts";
import type { NormalizedInvoiceEvent } from "@/lib/events";
import { createGmailDraft } from "@/lib/integrations/google";
import {
  buildArEscalationBlocks,
  escapeSlack,
  postSlackMessage,
  resolveChannel,
} from "@/lib/integrations/slack";
import { formatUsd } from "@/lib/pricing";
import { failRun, finishRun, loadKnowledgeContext, skipRun, startRun, type RunMode } from "@/lib/workflows/shared";

export type ModuleBResult = {
  runId: string;
  status: "succeeded" | "skipped";
  mode: RunMode;
  summary: string;
  draft?: ArEscalationDraft;
};

export async function runModuleB(input: {
  providerEventId: string;
  invoice: typeof invoices.$inferSelect;
  trigger: "webhook" | "cron" | "manual";
  /** Defaults to true for manual runs. A sweep started by hand passes false. */
  reescalate?: boolean;
}): Promise<ModuleBResult> {
  const run = await startRun({
    module: "B",
    trigger: input.trigger,
    eventId: input.providerEventId,
  });

  const skip = async (summary: string): Promise<ModuleBResult> => {
    await skipRun(run.id, summary, { daysPastDue: input.invoice.daysPastDue });
    return { runId: run.id, status: "skipped", mode: "simulated", summary };
  };

  const { invoiceNumber, daysPastDue } = input.invoice;
  const threshold = WORKFLOW_CONFIG.arEscalationDays;
  // Read again: the caller's row may predate a payment.
  const [current] = await db
    .select({ status: invoices.status })
    .from(invoices)
    .where(eq(invoices.id, input.invoice.id))
    .limit(1);
  if (current?.status === "resolved") {
    return skip(`Invoice ${invoiceNumber} is marked paid and stays resolved. No reminder drafted.`);
  }
  if (daysPastDue <= threshold) {
    return skip(`Invoice ${invoiceNumber} is ${daysPastDue} days past due, below the ${threshold}-day escalation threshold. Monitoring only.`);
  }
  if (Number.parseFloat(input.invoice.balanceDue) <= 0) {
    return skip(`Invoice ${invoiceNumber} has no balance due. No letter drafted.`);
  }

  // Claimed before drafting, so two concurrent events cannot both produce a letter.
  let claimed = false;
  if (!(input.reescalate ?? input.trigger === "manual")) {
    const rows = await db
      .update(invoices)
      .set({ status: "escalated" })
      .where(and(eq(invoices.id, input.invoice.id), eq(invoices.status, "tracked")))
      .returning({ id: invoices.id });
    if (rows.length === 0) {
      return skip(`Invoice ${invoiceNumber} is already escalated. No new letter drafted.`);
    }
    claimed = true;
  }

  let drafted = false;
  try {
    const receipt = {
      corporateName: input.invoice.corporateName,
      billingContactEmail: input.invoice.billingContactEmail,
      invoiceNumber: input.invoice.invoiceNumber,
      balanceDue: Number.parseFloat(input.invoice.balanceDue),
      daysPastDue: input.invoice.daysPastDue,
      dueDate: input.invoice.dueDate ? input.invoice.dueDate.toISOString() : null,
    };

    const knowledge = await loadKnowledgeContext();
    const system = buildSystemPrompt(knowledge);
    const prompt = buildArEscalationPrompt(receipt);

    const { data: draft, meta } = await runClaudeJson<ArEscalationDraft>({
      system,
      prompt,
      schema: arDraftSchema(receipt),
      fallback: () => fallbackArDraft(receipt),
      maxTokens: 1400,
      temperature: 0.25,
    });

    const delivery = await createGmailDraft({
      to: input.invoice.billingContactEmail,
      subject: draft.subject,
      body: draft.body,
      cc: BRAND.dispatchEmail,
    });

    const draftArtifact = await recordArtifact({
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
        module: "B",
        escalationLevel: draft.escalation_level,
        invoiceId: input.invoice.id,
        invoiceNumber: input.invoice.invoiceNumber,
        corporateName: input.invoice.corporateName,
        balanceDue: receipt.balanceDue,
        daysPastDue: receipt.daysPastDue,
        recipient: input.invoice.billingContactEmail,
        recommendedActions: draft.recommended_actions ?? [],
        claudeMode: meta.mode,
        model: meta.model,
        inputTokens: meta.inputTokens,
        outputTokens: meta.outputTokens,
      },
    });

    drafted = true;
    const escalated = await db
      .update(invoices)
      .set({ status: "escalated", lastEventAt: new Date() })
      // A payment recorded while the letter was being drafted wins.
      .where(and(eq(invoices.id, input.invoice.id), ne(invoices.status, "resolved")))
      .returning({ id: invoices.id });
    // That payment came before this draft existed, so it could not close it.
    if (escalated.length === 0) await closePendingReminders(db, input.invoice.id);

    const alertText = `AR reminder: ${input.invoice.corporateName}, invoice ${input.invoice.invoiceNumber}, ${formatUsd(receipt.balanceDue)}, ${receipt.daysPastDue} days past due (${draft.escalation_level}). Draft: ${draft.subject}`;

    // A failed alert must not fail the run: a retry would draft the letter again.
    let slackReference: string | null = null;
    try {
      const slack = await postSlackMessage({
        target: "ar",
        text: escapeSlack(alertText),
        blocks: buildArEscalationBlocks({
          corporateName: input.invoice.corporateName,
          invoiceNumber: input.invoice.invoiceNumber,
          balanceDue: formatUsd(receipt.balanceDue),
          daysPastDue: receipt.daysPastDue,
          escalationLevel: draft.escalation_level,
          draftUrl: artifactUrl(draftArtifact.id),
          gmailUrl: delivery.url,
        }),
      });
      slackReference = slack.reference;

      await recordArtifact({
        runId: run.id,
        kind: "slack_message",
        provider: "slack",
        target: slack.channel,
        title: `AR reminder: ${input.invoice.corporateName}`,
        body: `${alertText}\n\nDraft console link: ${artifactUrl(draftArtifact.id)}`,
        reference: slack.reference,
        url: null,
        mode: slack.mode,
        metadata: {
          module: "B",
          channelResolved: resolveChannel("ar"),
          invoiceNumber: input.invoice.invoiceNumber,
          draftArtifactId: draftArtifact.id,
          escalationLevel: draft.escalation_level,
        },
      });
    } catch (error) {
      console.error("[module-b] Slack alert failed", { invoiceNumber }, error);
    }

    const summary = `AR reminder drafted for ${input.invoice.corporateName} (${draft.escalation_level}): ${formatUsd(receipt.balanceDue)}, ${receipt.daysPastDue} days past due${slackReference ? "" : ". Slack alert failed"}`;
    await finishRun(run.id, {
      summary,
      meta,
      output: {
        subject: draft.subject,
        escalationLevel: draft.escalation_level,
        balanceDue: receipt.balanceDue,
        daysPastDue: receipt.daysPastDue,
        recipient: receipt.billingContactEmail,
        recommendedActions: draft.recommended_actions ?? [],
        draftReference: delivery.reference,
        slackReference,
        draftArtifactId: draftArtifact.id,
      },
    });

    return { runId: run.id, status: "succeeded", mode: meta.mode, summary, draft };
  } catch (error) {
    if (claimed && !drafted) {
      await db
        .update(invoices)
        .set({ status: "tracked" })
        .where(and(eq(invoices.id, input.invoice.id), eq(invoices.status, "escalated")));
    }
    await failRun(run.id, error, "AR escalation workflow failed.");
    throw error;
  }
}

/** Used by the webhook pipeline to persist/refresh receivable state. */
export async function upsertInvoice(invoice: NormalizedInvoiceEvent): Promise<typeof invoices.$inferSelect> {
  const fields = {
    invoiceNumber: invoice.invoiceNumber,
    corporateName: invoice.corporateName,
    billingContactEmail: invoice.billingContactEmail,
    balanceDue: invoice.balanceDue.toFixed(2),
    daysPastDue: invoice.daysPastDue,
    dueDate: invoice.dueDate ? new Date(invoice.dueDate) : null,
  };
  const [row] = await db
    .insert(invoices)
    .values({ ...fields, externalId: invoice.externalId, status: "tracked" })
    .onConflictDoUpdate({
      target: invoices.externalId,
      // Status is left alone, and an event without a due date keeps the known one.
      set: { ...fields, dueDate: sql`coalesce(excluded.due_date, ${invoices.dueDate})`, lastEventAt: new Date() },
    })
    .returning();
  return row;
}
