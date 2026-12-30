import { unwrapEnvelope, type WebhookEnvelope } from "@/lib/events/envelope";
import {
  type IngestResult,
  invalidEnvelope,
  invalidJson,
  invalidSignature,
  unsupportedEvent,
} from "@/lib/events/responses";
import { type SignatureStatus, verifySignature } from "@/lib/events/signature";
import { EventValidationError, UnsupportedEventError } from "@/lib/events/types";

export type Delivery = {
  rawBody: string;
  headers: Headers;
  transport?: "http" | "simulator";
};

type ReadDelivery =
  | { refusal: IngestResult }
  | { refusal?: undefined; envelope: WebhookEnvelope; signature: SignatureStatus; body: unknown };

/** Checks the signature, then the JSON, then the envelope; the first that fails is the answer. */
export function readDelivery({ rawBody, headers, transport }: Delivery): ReadDelivery {
  const signature = transport === "simulator" ? "simulated" : verifySignature(rawBody, headers);
  if (signature === "invalid") return { refusal: invalidSignature() };

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return { refusal: invalidJson() };
  }

  try {
    return { envelope: unwrapEnvelope(body), signature, body };
  } catch (error) {
    if (error instanceof UnsupportedEventError) return { refusal: unsupportedEvent(error) };
    if (error instanceof EventValidationError) return { refusal: invalidEnvelope(error) };
    throw error;
  }
}
