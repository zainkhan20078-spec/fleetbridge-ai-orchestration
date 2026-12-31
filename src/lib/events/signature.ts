import { createHmac, timingSafeEqual } from "node:crypto";
import { LIMO_ANYWHERE_CONFIG } from "@/lib/config";

export type SignatureStatus = "verified" | "invalid" | "unverified" | "simulated";

export const SIGNATURE_HEADERS = [
  "x-limo-anywhere-signature",
  "x-webhook-signature",
  "x-signature",
  "x-hub-signature-256",
];

export function verifySignature(rawBody: string, headers: Headers): SignatureStatus {
  const secret = LIMO_ANYWHERE_CONFIG.webhookSecret;
  if (!secret) return "unverified";

  const provided = SIGNATURE_HEADERS.map((header) => headers.get(header)).find(Boolean);
  if (!provided) return "invalid";

  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  const candidate = provided.replace(/^sha256=/i, "").trim().toLowerCase();
  const expectedBuffer = Buffer.from(expected, "utf8");
  const candidateBuffer = Buffer.from(candidate, "utf8");
  if (expectedBuffer.length !== candidateBuffer.length) return "invalid";
  return timingSafeEqual(expectedBuffer, candidateBuffer) ? "verified" : "invalid";
}
