import { type ArtifactRow, recordArtifact } from "@/lib/drafts/artifacts";
import { artifactUrl } from "@/lib/drafts/links";
import { escapeSlack, postSlackMessage, resolveChannel } from "@/lib/integrations/slack";
import type { WrittenReminder } from "@/lib/invoices/reminder/draft";
import { buildReminderAlertBlocks } from "@/lib/invoices/reminder/slack-alert";
import { formatUsd } from "@/lib/money";
import { attempt, type Connections } from "@/lib/workflows/connections";
import { WORKFLOW } from "@/lib/workflows/names";

/**
 * Posts the alert and records it. A failed alert does not fail the run, since a retry would draft
 * the letter again; the reason stays in `connections`. Returns the Slack reference, or null.
 */
export async function sendReminderAlert(
  runId: string,
  { facts, draft }: WrittenReminder,
  letter: ArtifactRow,
  connections: Connections,
): Promise<string | null> {
  const { corporateName, invoiceNumber, daysPastDue } = facts;
  const balanceDue = formatUsd(facts.balanceDue);
  const escalationLevel = draft.escalation_level;
  const draftUrl = artifactUrl(letter.id);
  const text = `AR reminder: ${corporateName}, invoice ${invoiceNumber}, ${balanceDue}, ${daysPastDue} days past due (${escalationLevel}). Draft: ${draft.subject}`;
  const card = { corporateName, invoiceNumber, balanceDue, daysPastDue, escalationLevel, draftUrl, gmailUrl: letter.url };
  let reference: string | null = null;
  try {
    const slack = await attempt(connections, "Slack, invoice alerts", () =>
      postSlackMessage({ target: "ar", text: escapeSlack(text), blocks: buildReminderAlertBlocks(card) }),
    );
    reference = slack.reference;
    await recordArtifact({
      runId,
      kind: "slack_message",
      provider: "slack",
      target: slack.channel,
      title: `AR reminder: ${corporateName}`,
      body: `${text}\n\nDraft console link: ${draftUrl}`,
      reference,
      url: null,
      mode: slack.mode,
      metadata: {
        module: WORKFLOW.invoiceReminder,
        channelResolved: resolveChannel("ar"),
        invoiceNumber,
        draftArtifactId: letter.id,
        escalationLevel,
      },
    });
  } catch (error) {
    console.error("[invoice-reminder] Slack alert failed", { invoiceNumber }, error);
  }
  return reference;
}
