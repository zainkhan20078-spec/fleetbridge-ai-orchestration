import type { AuditBatch } from "@/lib/audit/prompt";
import type { AuditReport } from "@/lib/audit/schema";
import { formatUsd } from "@/lib/money";

export function templateAudit(batch: AuditBatch): AuditReport {
  const { totals } = batch;
  const communications = [...batch.inquiries, ...batch.phone_transcripts];
  const slow = communications.filter((item) => item.response_time_seconds > 900);
  const incidentShifts = batch.shifts.filter((shift) => shift.incident_flags.length > 0);
  const failed = batch.operational_context.failed_events;
  const anomalies: AuditReport["anomalies"] = [];

  for (const shift of incidentShifts) {
    anomalies.push({
      severity: "elevated",
      category: "Chauffeur incident",
      detail: `${shift.driver_name ?? shift.driver_id}: ${shift.incident_flags.join("; ")}`,
      recommended_action: "Confirm the incident report is filed and the guest has been contacted.",
    });
  }
  for (const item of slow) {
    anomalies.push({
      severity: item.response_time_seconds > 1800 ? "critical" : "watch",
      category: "Response latency",
      detail: `${item.customer_name} waited ${Math.round(item.response_time_seconds / 60)} minutes for a reply.`,
      recommended_action: "Review first-response ownership for this period.",
    });
  }
  const invalid = batch.operational_context.invalid_events ?? 0;
  if (invalid > 0) {
    anomalies.push({
      severity: "critical",
      category: "Automation failure",
      detail: `${invalid} event(s) had missing or wrong data and were not processed.`,
      recommended_action: "Correct each one in dispatch and send a new event. Replaying it would fail the same way.",
    });
  }
  if (failed > invalid) {
    anomalies.push({
      severity: "critical",
      category: "Automation failure",
      detail: `${failed - invalid} webhook event(s) failed processing in the audit window.`,
      recommended_action: "Replay the failed events from the console and check the stored error.",
    });
  }

  // The template cannot read message wording, so it says so instead of claiming to have.
  const toneScore = slow.length === 0 && incidentShifts.length === 0 ? 4.8 : slow.length > 1 ? 4.2 : 4.5;
  const seconds = totals.average_response_seconds;
  const minutes = Math.round(seconds / 60);
  const responseGrade =
    totals.inquiries === 0 ? "Not graded" : seconds < 300 ? "5 stars" : seconds < 900 ? "4 stars" : seconds < 1800 ? "3 stars" : "2 stars";

  return {
    tone: {
      score: toneScore,
      grade: "Heuristic",
      rationale: "Estimated from reply latency and incident counts only. Message wording was not reviewed.",
    },
    response_time: {
      grade: responseGrade,
      average_seconds: seconds,
      rationale: `Average first response of ${minutes} minutes across ${totals.inquiries} inbound communications.`,
    },
    anomalies,
    kpis: {
      total_trips: totals.total_trips,
      revenue_estimate: totals.revenue,
      inquiries: totals.inquiries,
      drafts_created: batch.operational_context.drafts_created,
    },
    executive_summary: `The window closed with ${totals.total_trips} completed trips and ${formatUsd(totals.revenue)} in reported revenue. Inbound communications: ${totals.inquiries}, with an average first response of ${minutes} minutes. Replies over fifteen minutes: ${slow.length}. Quotes processed: ${batch.operational_context.quotes_processed}; Gmail drafts prepared: ${batch.operational_context.drafts_created}; reminders drafted: ${batch.operational_context.ar_escalations}.`,
    recommendations: [
      ...incidentShifts.map(
        (shift) => `Follow up: ${shift.driver_name ?? shift.driver_id}, ${shift.incident_flags.join("; ").replace(/\.$/, "")}.`,
      ),
      ...(invalid > 0 ? ["Correct the rejected events in dispatch and send new ones."] : []),
      ...(failed > invalid ? ["Replay the failed events from the console and check the stored error."] : []),
      ...(slow.length > 0 ? ["Review the replies that exceeded fifteen minutes."] : []),
    ],
    overall_score: Math.round(((toneScore + (seconds < 900 ? 4.6 : 3.4)) / 2) * 10) / 10,
  };
}
