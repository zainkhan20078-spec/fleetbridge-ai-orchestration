import { GOOGLE_CONFIG, WORKFLOW_CONFIG } from "@/lib/config";

// Customer-supplied text reaches headers; a line break would start a new one.
const oneLine = (value: string): string => value.replace(/[\r\n]+/g, " ").trim();

const isAscii = (value: string): boolean => /^[\x20-\x7E]*$/.test(value);

/** RFC 2047: non-ASCII text goes in encoded words of at most 75 characters, split between characters. */
const encodeHeader = (value: string): string => {
  const text = oneLine(value);
  if (isAscii(text)) return text;
  const chunks = [""];
  for (const char of text) {
    if (Buffer.byteLength(chunks[chunks.length - 1] + char, "utf8") > 45) chunks.push("");
    chunks[chunks.length - 1] += char;
  }
  return chunks.map((chunk) => `=?UTF-8?B?${Buffer.from(chunk, "utf8").toString("base64")}?=`).join("\r\n ");
};

/** RFC 5322 allows 998 bytes to a line; a body with a longer paragraph is sent encoded. */
const encodeBody = (body: string): { encoding: string; text: string } => {
  const text = body.replace(/\r\n|\r|\n/g, "\r\n");
  if (text.split("\r\n").every((line) => Buffer.byteLength(line, "utf8") <= 998)) return { encoding: "8bit", text };
  const encoded = Buffer.from(text, "utf8").toString("base64");
  return { encoding: "base64", text: encoded.replace(/.{76}/g, "$&\r\n") };
};

const senderAddress = (): string => {
  const name = oneLine(WORKFLOW_CONFIG.draftSenderName).replace(/["\\<>]/g, "");
  const display = isAscii(name) ? `"${name}"` : encodeHeader(name);
  return `${display} <${GOOGLE_CONFIG.impersonatedUser}>`;
};

/** RFC 5322 plain-text message used for the Gmail draft. */
export function buildMimeMessage(input: {
  to: string;
  subject: string;
  body: string;
  from?: string;
  cc?: string;
}): string {
  const body = encodeBody(input.body);
  const headers = [
    `From: ${oneLine(input.from ?? senderAddress())}`,
    `To: ${oneLine(input.to)}`,
    input.cc ? `Cc: ${oneLine(input.cc)}` : "",
    `Subject: ${encodeHeader(input.subject)}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    `Content-Transfer-Encoding: ${body.encoding}`,
    "X-Liveryline-Origin: claude-orchestrator",
    "X-Liveryline-Status: draft-for-human-review",
  ].filter(Boolean);

  return `${headers.join("\r\n")}\r\n\r\n${body.text}`;
}
