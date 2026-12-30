/**
 * POST /api/webhooks/limo-anywhere
 *
 * Limo Anywhere webhook consumer (native payloads or Zapier webhook wrappers).
 * Responds 202 once the event is durably persisted and routed, 200 for
 * idempotent duplicates, 401 for bad HMAC signatures, 422 for schema failures.
 */
import { fail, internalError, ok, readLimitedText } from "@/lib/api";
import { mustFailClosed } from "@/lib/auth";
import { INTEGRATION_STATUS, LA_CONFIG, WORKFLOW_CONFIG } from "@/lib/config";
import { CANONICAL_EVENT_TYPES } from "@/lib/events";
import { ingestWebhook, SIGNATURE_HEADERS } from "@/lib/pipeline";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BODY_BYTES = 512 * 1024;

export async function POST(request: Request): Promise<Response> {
  if (mustFailClosed(LA_CONFIG.webhookSecret)) {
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
      : mustFailClosed(LA_CONFIG.webhookSecret)
        ? "Deliveries are refused until LIMO_ANYWHERE_WEBHOOK_SECRET is set."
        : "No LIMO_ANYWHERE_WEBHOOK_SECRET configured; signatures are recorded as unverified.",
    idempotency: "Unique constraint on (source, event_id). Re-deliveries return 200 with the original event row.",
    routing: {
      "Quote.Requested": "Booking letters",
      "Reservation.Created": "Booking letters",
      "Reservation.Cancelled": "Marks the trip cancelled and closes its unreviewed letter",
      "Invoice.PastDue": `Invoice reminders, once more than ${WORKFLOW_CONFIG.arEscalationDays} days past due`,
      "Invoice.Paid": "Marks the invoice paid and closes its unreviewed reminder",
      "Shift.Completed": "Recorded for the next Daily audit",
    },
  });
}
