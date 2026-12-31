import type { invoices } from "@/db/schema";
import { BRAND } from "@/lib/config";
import type { ArtifactRow } from "@/lib/drafts/artifacts";
import type { DeliveryResult } from "@/lib/integrations/google/auth";
import { createGmailDraft } from "@/lib/integrations/google/gmail";
import { sendReminderAlert } from "@/lib/invoices/reminder/alert";
import { claimInvoice, releaseClaim } from "@/lib/invoices/reminder/claim";
import { draftReminder, type WrittenReminder } from "@/lib/invoices/reminder/draft";
import { whyNotDue } from "@/lib/invoices/reminder/eligibility";
import { saveReminder } from "@/lib/invoices/reminder/save";
import type { ReminderDraft } from "@/lib/invoices/reminder/schema";
import { formatUsd } from "@/lib/money";
import type { Progress } from "@/lib/workflows/claude-step";
import { attempt } from "@/lib/workflows/connections";
import { WORKFLOW } from "@/lib/workflows/names";
import { failRun, finishRun, type RunMode, skipRun, startRun } from "@/lib/workflows/runs";

type InvoiceReminderResult = {
  runId: string;
  status: "succeeded" | "skipped";
  mode: RunMode;
  summary: string;
  draft?: ReminderDraft;
  /** A request turned down because a reminder exists or is being written. */
  refused?: boolean;
};

type InvoiceReminderJob = {
  providerEventId: string;
  invoice: typeof invoices.$inferSelect;
  trigger: "webhook" | "cron" | "manual";
  /** Defaults to true for manual runs. A sweep started by hand passes false. */
  reescalate?: boolean;
};

const skip = async (runId: string, { invoice }: InvoiceReminderJob, summary: string): Promise<InvoiceReminderResult> => {
  await skipRun(runId, summary, { daysPastDue: invoice.daysPastDue });
  return { runId, status: "skipped", mode: "simulated", summary };
};

/**
 * Claimed before drafting, so two concurrent requests cannot both produce a letter. Returns the
 * skipped result when the invoice is not this run's to write about.
 */
const claim = async (runId: string, job: InvoiceReminderJob, requested: boolean): Promise<InvoiceReminderResult | null> => {
  const notDue = await whyNotDue(job.invoice);
  if (notDue) return skip(runId, job, notDue);
  const refusal = await claimInvoice(job.invoice.id, runId, requested);
  if (!refusal) return null;
  if (!requested) {
    return skip(runId, job, `Invoice ${job.invoice.invoiceNumber} is already escalated. No new letter drafted.`);
  }
  return { ...(await skip(runId, job, refusal)), refused: true };
};

const runOutput = (
  { facts, draft, riskFlags, notes }: WrittenReminder,
  delivery: DeliveryResult,
  slackReference: string | null,
  letter: ArtifactRow,
) => ({
  subject: draft.subject,
  escalationLevel: draft.escalation_level,
  balanceDue: facts.balanceDue,
  daysPastDue: facts.daysPastDue,
  recipient: facts.billingContactEmail,
  recommendedActions: draft.recommended_actions ?? [],
  riskFlags,
  notes,
  draftReference: delivery.reference,
  slackReference,
  draftArtifactId: letter.id,
});

const summarize = ({ facts, draft }: WrittenReminder, alerted: boolean): string =>
  `AR reminder drafted for ${facts.corporateName} (${draft.escalation_level}): ${formatUsd(facts.balanceDue)}, ${facts.daysPastDue} days past due${alerted ? "" : ". Slack alert failed"}`;

export async function runInvoiceReminder(job: InvoiceReminderJob): Promise<InvoiceReminderResult> {
  const { invoice, trigger } = job;
  const run = await startRun({ module: WORKFLOW.invoiceReminder, trigger, eventId: job.providerEventId });
  const requested = job.reescalate ?? trigger === "manual";
  const skipped = await claim(run.id, job, requested);
  if (skipped) return skipped;

  const progress: Progress = { connections: {} };
  let saved = false;
  try {
    const written = await draftReminder(invoice, progress);
    const { draft, meta } = written;
    const delivery = await attempt(progress.connections, "Gmail", () =>
      createGmailDraft({ to: invoice.billingContactEmail, subject: draft.subject, body: draft.body, cc: BRAND.dispatchEmail }),
    );
    const letter = await saveReminder(run.id, invoice.id, written, delivery);
    saved = true;
    const slackReference = await sendReminderAlert(run.id, written, letter, progress.connections);
    const summary = summarize(written, Boolean(slackReference));
    await finishRun(run.id, {
      summary,
      meta,
      connections: progress.connections,
      problem: progress.connections["Slack, invoice alerts"],
      output: runOutput(written, delivery, slackReference, letter),
    });
    return { runId: run.id, status: "succeeded", mode: meta.mode, summary, draft };
  } catch (error) {
    if (!requested && !saved) await releaseClaim(invoice.id);
    await failRun(run.id, error, "AR escalation workflow failed.", progress);
    throw error;
  }
}
