/** Every answer webhook intake gives. */
import type { WebhookEnvelope } from "@/lib/events/envelope";
import type { SignatureStatus } from "@/lib/events/signature";
import { EventValidationError, type UnsupportedEventError } from "@/lib/events/types";

export type IngestResult = {
  httpStatus: number;
  body: Record<string, unknown>;
};

type Identity = { eventId: string; eventRowId: string; eventType: string };

const refused = (httpStatus: number, error: string, message: string): IngestResult => ({
  httpStatus,
  body: { ok: false, error, message },
});

export const invalidSignature = (): IngestResult =>
  refused(401, "invalid_signature", "HMAC signature verification failed. Confirm LIMO_ANYWHERE_WEBHOOK_SECRET.");

export const invalidJson = (): IngestResult => refused(400, "invalid_json", "Request body must be valid JSON.");

export const unsupportedEvent = (error: UnsupportedEventError): IngestResult =>
  refused(422, "unsupported_event", error.message);

export const invalidEnvelope = (error: EventValidationError): IngestResult => ({
  httpStatus: 400,
  body: { ok: false, error: "invalid_envelope", message: error.message, issues: error.issues },
});

export const duplicate = (eventId: string, existing: { id: string; status: string } | undefined): IngestResult => ({
  httpStatus: 200,
  body: {
    ok: true,
    duplicate: true,
    eventId,
    eventRowId: existing?.id ?? null,
    status: existing?.status ?? "duplicate",
    message: "Event already ingested. Idempotent replay suppressed.",
  },
});

export const accepted = (
  identity: Identity,
  { transport }: WebhookEnvelope,
  signature: SignatureStatus,
  outcome: { routed: string; summary: string },
): IngestResult => ({
  httpStatus: 202,
  body: { ok: true, ...identity, transport, signature, routed: outcome.routed, summary: outcome.summary },
});

export const failed = (identity: Identity, error: unknown): IngestResult =>
  error instanceof EventValidationError
    ? {
        httpStatus: 422,
        body: { ok: false, ...identity, error: "validation_error", message: error.message, issues: error.issues },
      }
    : {
        httpStatus: 500,
        body: {
          ok: false,
          ...identity,
          error: "processing_error",
          message: "Processing failed. The event is stored and a redelivery will retry it.",
        },
      };
