import { z } from "zod";

export const auditSchema = z.object({
  tone: z.object({
    score: z.coerce.number().min(0).max(5),
    grade: z.string().trim().min(1).max(12),
    rationale: z.string().trim().min(10),
  }),
  response_time: z.object({
    grade: z.string().trim().min(1).max(12),
    average_seconds: z.coerce.number().min(0),
    rationale: z.string().trim().min(10),
  }),
  anomalies: z
    .array(
      z.object({
        severity: z.enum(["critical", "elevated", "watch"]),
        category: z.string().trim().min(2),
        detail: z.string().trim().min(5),
        recommended_action: z.string().trim().min(5),
      }),
    )
    .max(12),
  kpis: z.object({
    total_trips: z.coerce.number().min(0),
    revenue_estimate: z.coerce.number().min(0),
    inquiries: z.coerce.number().min(0),
    drafts_created: z.coerce.number().min(0),
  }),
  executive_summary: z.string().trim().min(40),
  recommendations: z.array(z.string().trim().min(4)).max(6),
  overall_score: z.coerce.number().min(0).max(5),
});

export type AuditReport = z.infer<typeof auditSchema>;
