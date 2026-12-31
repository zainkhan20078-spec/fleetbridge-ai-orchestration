import { describe, expect, it, vi } from "vitest";
import { buildMimeMessage } from "@/lib/integrations/google/mime";

const create = vi.hoisted(() => vi.fn(async () => ({ data: { id: "d1" } })));
vi.mock("@googleapis/gmail", () => ({ gmail: () => ({ users: { drafts: { create } } }) }));
const headersOf = (message: string) => message.split("\r\n\r\n")[0].split("\r\n");

describe("buildMimeMessage", () => {
  it("does not let any header value add a header", () => {
    const evil = "x\r\nBcc: evil@x.example";
    const headers = headersOf(
      buildMimeMessage({ from: evil, to: evil, cc: evil, subject: evil, body: "Body" }),
    );
    expect(headers.some((line) => line.startsWith("Bcc:"))).toBe(false);
  });

  it("encodes a long non-ASCII subject in words of at most 75 characters", () => {
    const subject = `Chauffeured Service — ${"é".repeat(90)}`;
    const message = buildMimeMessage({ to: "a@b.example", subject, body: "Body" });
    const header = message.split("\r\n\r\n")[0].match(/^Subject: (.*(?:\r\n .*)*)/m)![1];
    const words = header.split("\r\n ");
    expect(words.every((word) => word.length <= 75)).toBe(true);
    const decoded = words.map((word) => Buffer.from(word.slice(10, -2), "base64").toString("utf8")).join("");
    expect(decoded).toBe(subject);
  });

  it("normalizes body line endings", () => {
    const message = buildMimeMessage({ to: "a@b.example", subject: "Hi", body: "one\ntwo" });
    expect(message.endsWith("\r\n\r\none\r\ntwo")).toBe(true);
  });
});

describe("createGmailDraft", () => {
  it("uses GMAIL_USER_ID and GMAIL_DRAFT_SENDER_NAME", async () => {
    vi.stubEnv("GOOGLE_SERVICE_ACCOUNT_EMAIL", "svc@p.example");
    vi.stubEnv("GOOGLE_PRIVATE_KEY", "test-only-not-a-key");
    vi.stubEnv("GOOGLE_IMPERSONATED_USER", "desk@op.example");
    vi.stubEnv("GMAIL_USER_ID", "desk@op.example");
    vi.stubEnv("GMAIL_DRAFT_SENDER_NAME", "Front Desk");
    vi.resetModules();
    const { createGmailDraft } = await import("@/lib/integrations/google/gmail");
    await createGmailDraft({ to: "a@b.example", subject: "Hi", body: "Body" });
    const [call] = create.mock.calls[0] as unknown as [{ userId: string; requestBody: { message: { raw: string } } }];
    expect(call.userId).toBe("desk@op.example");
    expect(Buffer.from(call.requestBody.message.raw, "base64url").toString("utf8")).toContain(
      'From: "Front Desk" <desk@op.example>',
    );
    vi.unstubAllEnvs();
  });
});
