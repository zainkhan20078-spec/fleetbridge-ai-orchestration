/** Stored in workflow_runs.module, artifacts.metadata.module and, for letters, webhook_events.routing. */
export const WORKFLOW = {
  bookingLetter: "booking-letter",
  invoiceReminder: "invoice-reminder",
  dailyAudit: "daily-audit",
} as const;

export type WorkflowName = (typeof WORKFLOW)[keyof typeof WORKFLOW];
