/**
 * artifacts.metadata, one shape per workflow. Every field is optional on reading: old rows lack
 * newer keys, and a value of the wrong type is read as absent.
 */
import { z } from "zod";
import { WORKFLOW } from "@/lib/workflows/names";

const text = z.string().optional().catch(undefined);
const amount = z.number().optional().catch(undefined);
const amountOrNone = z.number().nullish().catch(undefined);
const list = z.array(z.coerce.string()).optional().catch(undefined);

const written = {
  claudeMode: text,
  model: text,
  inputTokens: amount,
  outputTokens: amount,
  retries: amount,
  latencyMs: amount,
};

const bookingLetter = z.object({
  ...written,
  module: z.literal(WORKFLOW.bookingLetter),
  eventType: text,
  recipient: text,
  passenger: text,
  reservationRowId: text,
  providerEventId: text,
  guardrail: z.enum(["match", "review"]).optional().catch(undefined),
  total: amount,
  dispatchFare: amountOrNone,
  variancePct: amountOrNone,
  quotable: z.boolean().optional().catch(undefined),
  /** Rows written before `reviewReasons` hold one sentence here. */
  reviewReason: z.string().nullish().catch(undefined),
  reviewReasons: list,
  riskFlags: list,
  claudeNotes: list,
  notes: list,
  internalNote: text,
});

const invoiceReminder = z.object({
  ...written,
  module: z.literal(WORKFLOW.invoiceReminder),
  escalationLevel: text,
  invoiceId: text,
  invoiceNumber: text,
  corporateName: text,
  balanceDue: amount,
  daysPastDue: amount,
  recipient: text,
  recommendedActions: list,
  riskFlags: list,
  notes: list,
  /** On the Slack alert. */
  channelResolved: text,
  draftArtifactId: text,
});

const auditMessage = z.object({
  ...written,
  module: z.literal(WORKFLOW.dailyAudit),
  /** On the sheet row. */
  columns: list,
  rowsWritten: amount,
  overallScore: amount,
  /** On the Slack summary. */
  channelResolved: text,
  sheetArtifactId: text,
  anomalies: z.array(z.unknown()).optional().catch(undefined),
  recommendations: list,
});

export type BookingLetterMetadata = z.infer<typeof bookingLetter>;
export type ReminderMetadata = z.infer<typeof invoiceReminder>;
type AuditMetadata = z.infer<typeof auditMessage>;
export type DraftMetadata = BookingLetterMetadata | ReminderMetadata | AuditMetadata;

/** A row that names no workflow is a reminder if it points at an invoice, otherwise a letter. */
export function parseMetadata(stored: unknown): DraftMetadata {
  const row = typeof stored === "object" && stored !== null ? (stored as Record<string, unknown>) : {};
  if (row.module === WORKFLOW.dailyAudit) return auditMessage.parse(row);
  if (row.module === WORKFLOW.invoiceReminder || (row.module !== WORKFLOW.bookingLetter && "invoiceId" in row)) {
    return invoiceReminder.parse({ ...row, module: WORKFLOW.invoiceReminder });
  }
  return bookingLetter.parse({ ...row, module: WORKFLOW.bookingLetter });
}

export const letterMetadata = (stored: unknown): BookingLetterMetadata | undefined => {
  const data = parseMetadata(stored);
  return data.module === WORKFLOW.bookingLetter ? data : undefined;
};

export const reminderMetadata = (stored: unknown): ReminderMetadata | undefined => {
  const data = parseMetadata(stored);
  return data.module === WORKFLOW.invoiceReminder ? data : undefined;
};
