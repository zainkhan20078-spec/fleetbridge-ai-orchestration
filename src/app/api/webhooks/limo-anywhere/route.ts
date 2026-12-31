/** 202 stored and handled, 200 repeat delivery, 401 bad signature, 422 invalid fields. */
import { mustFailClosed } from "@/lib/auth/session";
import { INTEGRATION_STATUS, LIMO_ANYWHERE_CONFIG, WORKFLOW_CONFIG } from "@/lib/config";
import { ingestWebhook } from "@/lib/events/ingest";
import { SIGNATURE_HEADERS } from "@/lib/events/signature";
import { CANONICAL_EVENT_TYPES } from "@/lib/events/types";
import { fail, internalError, ok, readLimitedText } from "@/lib/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BODY_BYTES = 512 * 1024;

export async function POST(request: Request): Promise<Response> {
  if (mustFailClosed(LIMO_ANYWHERE_CONFIG.webhookSecret)) {
    return fail("not_configured", "Set LIMO_ANYWHERE_WEBHOOK_SECRET to accept webhooks.", 503);
  }

  const rawBody = await readLimitedText(request, MAX_BODY_BYTES);
  if (rawBody === null) {
    return fail("payload_too_large", "Webhook payload exceeds the 512 KB limit.", 413);
  }
  if (rawBody.trim() === "") {
    return fail("empty_body", "Request body is empty. Include the Limo Anywhere JSON payload.", 400);
  }

  try {
    const result = await ingestWebhook({ rawBody, headers: request.headers });
    return Response.json(result.body, {
      status: result.httpStatus,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return internalError("ingestion_failure", "Unexpected ingestion failure.", error);
  }
}

export async function GET(): Promise<Response> {
  return ok({
    ok: true,
    endpoint: "/api/webhooks/limo-anywhere",
    method: "POST",
    supportedEvents: CANONICAL_EVENT_TYPES,
    transports: ["native", "zapier"],
    signature: INTEGRATION_STATUS.limoAnywhereSignature
      ? `HMAC-SHA256 enforced (send one of: ${SIGNATURE_HEADERS.join(", ")}).`
      : mustFailClosed(LIMO_ANYWHERE_CONFIG.webhookSecret)
        ? "Deliveries are refused until LIMO_ANYWHERE_WEBHOOK_SECRET is set."
        : "No LIMO_ANYWHERE_WEBHOOK_SECRET configured; signatures are recorded as unverified.",
    idempotency: "Unique constraint on (source, event_id). Re-deliveries return 200 with the original event row.",
    routing: {
      "Quote.Requested": "Booking letters",
      "Reservation.Created": "Booking letters",
      "Reservation.Cancelled": "Marks the trip cancelled and closes its unreviewed letter",
      "Invoice.PastDue": `Invoice reminders, once more than ${WORKFLOW_CONFIG.reminderAfterDays} days past due`,
      "Invoice.Paid": "Marks the invoice paid and closes its unreviewed reminder",
      "Shift.Completed": "Recorded for the next Daily audit",
    },
  });
}
