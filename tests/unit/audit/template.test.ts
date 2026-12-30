import { describe, expect, it } from "vitest";
import { type AuditBatch, buildDailyAuditPrompt } from "@/lib/audit/prompt";
import { templateAudit } from "@/lib/audit/template";

describe("daily audit", () => {
  const batch: AuditBatch = {
    windowStart: "2027-01-01T00:00:00.000Z",
    windowEnd: "2027-01-02T00:00:00.000Z",
    inquiries: [],
    phone_transcripts: [],
    shifts: [],
    totals: { total_trips: 400, revenue: 91000, inquiries: 0, average_response_seconds: 0 },
    operational_context: { quotes_processed: 0, drafts_created: 0, ar_escalations: 0, failed_events: 0 },
  };

  it("reports the computed totals, not sums of the capped lists", () => {
    expect(templateAudit(batch).kpis).toMatchObject({ total_trips: 400, revenue_estimate: 91000 });
    expect(buildDailyAuditPrompt(batch)).toContain("<total_trips>400</total_trips>");
  });

  it("does not grade response time when nothing came in", () => {
    expect(templateAudit(batch).response_time.grade).toBe("Not graded");
  });
});
