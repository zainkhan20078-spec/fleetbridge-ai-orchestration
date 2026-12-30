import { createHmac } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ db: {} }));
vi.stubEnv("LIMO_ANYWHERE_WEBHOOK_SECRET", "test-secret");

let verifySignature: typeof import("@/lib/pipeline").verifySignature;
beforeAll(async () => {
  ({ verifySignature } = await import("@/lib/pipeline"));
});

const body = '{"event_type":"Quote.Requested"}';
const sign = (text: string) => createHmac("sha256", "test-secret").update(text, "utf8").digest("hex");

describe("verifySignature", () => {
  it.each(["x-limo-anywhere-signature", "x-webhook-signature", "x-signature", "x-hub-signature-256"])(
    "accepts a valid signature in %s",
    (header) => {
      expect(verifySignature(body, new Headers({ [header]: `sha256=${sign(body).toUpperCase()}` }))).toBe("verified");
    },
  );

  it("rejects a signature over a different body", () => {
    expect(verifySignature(body, new Headers({ "x-signature": sign(`${body} `) }))).toBe("invalid");
  });

  it("rejects a missing or truncated signature", () => {
    expect(verifySignature(body, new Headers())).toBe("invalid");
    expect(verifySignature(body, new Headers({ "x-signature": sign(body).slice(2) }))).toBe("invalid");
  });
});
