import { callApi, type Outcome } from "@/components/actions/call-api";
import { plural } from "@/components/labels";

export async function requestDailyAudit(): Promise<Outcome> {
  return callApi("/api/actions/daily-audit");
}

export async function checkOverdueInvoices(): Promise<Outcome> {
  const outcome = await callApi("/api/actions/ar-sweep");
  if (!outcome.ok) return outcome;
  const { escalated = 0, results = [] } = outcome.payload;
  const failed = results.filter((item) => item.status === "failed").length;
  if (failed > 0) {
    return { ...outcome, ok: false, text: `${plural(escalated, "reminder")} drafted, ${failed} failed. See Workflows.` };
  }
  return {
    ...outcome,
    text: escalated === 0 ? "No invoice needs a new reminder." : `${plural(escalated, "invoice reminder")} drafted.`,
  };
}

export const OVERDUE_CHECK_WARNING =
  "Every overdue invoice that has not had a reminder gets a draft and an alert in Slack.";
