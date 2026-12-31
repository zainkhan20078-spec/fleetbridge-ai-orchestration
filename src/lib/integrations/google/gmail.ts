import { gmail } from "@googleapis/gmail";
import { GOOGLE_CONFIG, WORKFLOW_CONFIG } from "@/lib/config";
import { googleAdvice } from "@/lib/integrations/google/advice";
import {
  buildAuth,
  type DeliveryResult,
  GMAIL_SCOPES,
  GOOGLE_TIMEOUT_MS,
  GoogleIntegrationError,
  isGoogleConfigured,
} from "@/lib/integrations/google/auth";
import { buildMimeMessage } from "@/lib/integrations/google/mime";

const gmailApi = () => gmail({ version: "v1", auth: buildAuth(GMAIL_SCOPES), timeout: GOOGLE_TIMEOUT_MS });

const base64Url = (input: string): string =>
  Buffer.from(input, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

/**
 * Gmail documents no link to a single draft, and the API's draft id is not one
 * its web app understands, so this opens the mailbox's Drafts folder, newest
 * first. `authuser` picks the account when the browser is signed in to several.
 */
const draftsUrl = (): string =>
  `https://mail.google.com/mail/?authuser=${encodeURIComponent(GOOGLE_CONFIG.impersonatedUser)}#drafts`;

export async function createGmailDraft(input: {
  to: string;
  subject: string;
  body: string;
  cc?: string;
}): Promise<DeliveryResult> {
  const target = "gmail:drafts";

  if (!isGoogleConfigured()) {
    return {
      mode: "simulated",
      reference: `sim-gmail-draft-${Date.now().toString(36)}`,
      url: null,
      target,
    };
  }

  try {
    const response = await gmailApi().users.drafts.create({
      userId: WORKFLOW_CONFIG.gmailUserId,
      requestBody: { message: { raw: base64Url(buildMimeMessage(input)) } },
    });

    return {
      mode: "live",
      reference: response.data.id ?? "unknown-draft",
      url: draftsUrl(),
      target,
    };
  } catch (error) {
    throw new GoogleIntegrationError(`Gmail draft creation failed. ${googleAdvice("Gmail", error)}`);
  }
}

/** Signs in and reads the mailbox's address. Changes nothing. */
export async function checkGmailAccess(): Promise<void> {
  try {
    await gmailApi().users.getProfile({ userId: WORKFLOW_CONFIG.gmailUserId });
  } catch (error) {
    throw new GoogleIntegrationError(googleAdvice("Gmail", error));
  }
}
