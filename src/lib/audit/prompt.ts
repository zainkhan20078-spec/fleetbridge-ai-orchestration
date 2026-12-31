import { BRAND } from "@/lib/config";
import { formatDateTime } from "@/lib/time";
import { escapeXml } from "@/lib/xml";

export type AuditBatch = {
  windowStart: string;
  windowEnd: string;
  inquiries: Array<{
    channel: string;
    customer_name: string;
    subject: string;
    content: string;
    response_time_seconds: number;
    received_at: string;
  }>;
  phone_transcripts: Array<{
    customer_name: string;
    subject: string;
    content: string;
    response_time_seconds: number;
    received_at: string;
  }>;
  shifts: Array<{
    driver_id: string;
    driver_name: string | null;
    trips_completed: number;
    total_revenue: number;
    incident_flags: string[];
    completed_at: string;
  }>;
  /** Computed in the database over the whole window; the lists above are capped for the prompt. */
  totals: {
    total_trips: number;
    revenue: number;
    inquiries: number;
    average_response_seconds: number;
  };
  operational_context: {
    quotes_processed: number;
    drafts_created: number;
    ar_escalations: number;
    failed_events: number;
    /** The part of failed_events that had bad data and would fail again on replay. */
    invalid_events?: number;
  };
};

export function buildDailyAuditPrompt(batch: AuditBatch): string {
  const { totals } = batch;

  return `Audit the last ${BRAND.name} dispatch window. You are reviewing internal operations for the general manager; this output is never guest-facing.

<window start="${formatDateTime(new Date(batch.windowStart))}" end="${formatDateTime(new Date(batch.windowEnd))}" />
<computed_kpis note="authoritative, use exactly">
  <total_trips>${totals.total_trips}</total_trips>
  <revenue_estimate currency="USD">${totals.revenue.toFixed(2)}</revenue_estimate>
  <inquiries>${totals.inquiries}</inquiries>
  <average_response_seconds>${totals.average_response_seconds}</average_response_seconds>
  <drafts_created>${batch.operational_context.drafts_created}</drafts_created>
  <quotes_processed>${batch.operational_context.quotes_processed}</quotes_processed>
  <ar_escalations>${batch.operational_context.ar_escalations}</ar_escalations>
  <failed_events>${batch.operational_context.failed_events}</failed_events>
  <invalid_events>${batch.operational_context.invalid_events ?? 0}</invalid_events>
</computed_kpis>

<inquiries>
${batch.inquiries
  .map(
    (inquiry) =>
      `  <inquiry channel="${escapeXml(inquiry.channel)}" customer="${escapeXml(inquiry.customer_name)}" response_seconds="${inquiry.response_time_seconds}">${escapeXml(inquiry.subject)} :: ${escapeXml(inquiry.content)}</inquiry>`,
  )
  .join("\n")}
</inquiries>

<phone_transcripts>
${batch.phone_transcripts
  .map(
    (transcript) =>
      `  <transcript customer="${escapeXml(transcript.customer_name)}" response_seconds="${transcript.response_time_seconds}">${escapeXml(transcript.content)}</transcript>`,
  )
  .join("\n")}
</phone_transcripts>

<shift_data>
${batch.shifts
  .map(
    (shift) =>
      `  <shift driver="${escapeXml(shift.driver_name ?? shift.driver_id)}" driver_id="${escapeXml(shift.driver_id)}" trips="${shift.trips_completed}" revenue="${shift.total_revenue.toFixed(2)}">${escapeXml(shift.incident_flags.join(" | ") || "no incident flags")}</shift>`,
  )
  .join("\n")}
</shift_data>

<audit_rubric>
1. TONE: grade dispatch tone against a 5-star luxury standard. Reference specific inquiry language. Be exacting.
2. RESPONSE TIME: 5 stars is under 5 minutes on email and under 60 seconds on phone. Use the computed average_response_seconds and grade honestly.
Each recommendation about an incident names the chauffeur and the incident.
3. ANOMALIES: surface delays, safety issues, billing friction, unanswered VIP requests and any failed automation event. For invalid_events, advise correcting the data in dispatch and sending a new event, because a replay would fail the same way. Severity must be critical, elevated or watch.
4. KPIs: use the computed_kpis numbers above verbatim. Do not estimate.
5. EXECUTIVE SUMMARY: 3 to 5 sentences for the general manager. Hyper-formal, concise, no fluff.
</audit_rubric>

<required_format>
Return ONLY JSON:
{"tone":{"score":number,"grade":"string","rationale":"string"},"response_time":{"grade":"string","average_seconds":number,"rationale":"string"},"anomalies":[{"severity":"critical|elevated|watch","category":"string","detail":"string","recommended_action":"string"}],"kpis":{"total_trips":number,"revenue_estimate":number,"inquiries":number,"drafts_created":number},"executive_summary":"string","recommendations":["string"],"overall_score":number}
</required_format>`;
}
