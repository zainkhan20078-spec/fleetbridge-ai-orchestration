/**
 * Google Workspace delivery adapters.
 *
 * Auth model: a service account with domain-wide delegation impersonating a
 * Workspace user (GOOGLE_IMPERSONATED_USER). Scopes are intentionally minimal:
 *   - gmail.compose          (create drafts only — the orchestrator never sends)
 *   - spreadsheets           (append the daily audit row)
 *
 * Failures are reported as what the owner should do. The library's error object
 * is never passed on: it holds the signed request.
 *
 * If credentials are absent the adapter returns a `simulated` delivery result so
 * the workflow, its artefacts and the console remain fully functional. Nothing
 * is ever silently sent: this module has no send call at all.
 */
import { JWT } from "google-auth-library";
import { gmail } from "@googleapis/gmail";
import { sheets } from "@googleapis/sheets";
import { GOOGLE_CONFIG, WORKFLOW_CONFIG } from "@/lib/config";

export type DeliveryMode = "live" | "simulated";

export type DeliveryResult = {
  mode: DeliveryMode;
  reference: string;
  url: string | null;
  target: string;
};

export class GoogleIntegrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GoogleIntegrationError";
  }
}

const GMAIL_SCOPES = ["https://www.googleapis.com/auth/gmail.compose"];
const SHEETS_SCOPES = ["https://www.googleapis.com/auth/spreadsheets"];
// Neither Google library sets a time limit of its own.
const TIMEOUT_MS = 20_000;

export const isGoogleConfigured = (): boolean =>
  Boolean(GOOGLE_CONFIG.clientEmail && GOOGLE_CONFIG.privateKey && GOOGLE_CONFIG.impersonatedUser);

export const isSheetsConfigured = (): boolean => isGoogleConfigured() && Boolean(GOOGLE_CONFIG.sheetId);

const buildAuth = (scopes: string[]): JWT =>
  new JWT({
    email: GOOGLE_CONFIG.clientEmail,
    key: GOOGLE_CONFIG.privateKey,
    scopes,
    subject: GOOGLE_CONFIG.impersonatedUser,
    transporterOptions: { timeout: TIMEOUT_MS },
  });

const gmailApi = () => gmail({ version: "v1", auth: buildAuth(GMAIL_SCOPES), timeout: TIMEOUT_MS });
const sheetsApi = () => sheets({ version: "v4", auth: buildAuth(SHEETS_SCOPES), timeout: TIMEOUT_MS });

type ApiName = "Gmail" | "Google Sheets";

type Failure = {
  name?: string;
  message?: string;
  code?: unknown;
  status?: number;
  response?: { status?: number; data?: { error?: unknown; error_description?: string } };
};

const missingTab = (): string =>
  `The spreadsheet has no tab named "${GOOGLE_CONFIG.auditSheetTab}". Add the tab, or set GOOGLE_SHEETS_AUDIT_TAB to the tab's exact name.`;

/** What the owner should do about a failed Google call. */
function advice(api: ApiName, error: unknown): string {
  const failure = error as Failure;
  const data = failure.response?.data;
  const oauth = typeof data?.error === "string" ? data.error : "";
  const body =
    typeof data?.error === "object" && data.error
      ? (data.error as { message?: string; errors?: { reason?: string }[] })
      : null;
  const detail = String(data?.error_description ?? body?.message ?? failure.message ?? "unknown error");
  const all = `${oauth} ${body?.errors?.[0]?.reason ?? ""} ${detail}`;
  const status = failure.response?.status ?? failure.status;
  const code = String(failure.code ?? "");
  const scope = (api === "Gmail" ? GMAIL_SCOPES : SHEETS_SCOPES)[0];
  const { impersonatedUser: user, clientEmail, auditSheetTab: tab } = GOOGLE_CONFIG;
  const look = api === "Gmail" ? "check Gmail Drafts" : "check the sheet";

  if (/DECODER|asymmetric key|no start line|PEM routines/i.test(all)) {
    return 'GOOGLE_PRIVATE_KEY is not a usable key. Copy the whole "private_key" value from the JSON key file, from -----BEGIN PRIVATE KEY----- to -----END PRIVATE KEY-----, keeping each \\n.';
  }
  if (/unauthorized_client|access_denied/.test(oauth)) {
    return `Domain-wide delegation is not authorised. In the Google Admin console (Security, Access and data control, API controls, Manage domain-wide delegation) add the service account's numeric Client ID with the scope ${scope}. A change can take up to 24 hours.`;
  }
  if (/JWT Signature|account not found/i.test(detail)) {
    return `Google rejected the key. GOOGLE_PRIVATE_KEY and GOOGLE_SERVICE_ACCOUNT_EMAIL (${clientEmail}) must come from the same JSON key file, and the key must not be deleted or disabled.`;
  }
  if (oauth === "invalid_grant" && /short-lived/i.test(detail)) {
    return "Google rejected the sign-in time. Set this computer's clock to update automatically.";
  }
  if (oauth === "invalid_grant") {
    return `Google does not know the mailbox. GOOGLE_IMPERSONATED_USER (${user}) must be the address of a user in your Google Workspace, not a group or a personal Gmail.`;
  }
  if (/accessNotConfigured|SERVICE_DISABLED|has not been used in project|it is disabled/i.test(all)) {
    return `In the Google Cloud project that owns the service account, enable the ${api === "Gmail" ? "Gmail API" : "Google Sheets API"}, wait a few minutes and try again.`;
  }
  if (status === 429 || /rateLimitExceeded/i.test(all)) {
    return "Google says there have been too many requests. Wait a few minutes and try again.";
  }
  if (api === "Gmail" && /domainPolicy|Mail service not enabled|failedPrecondition/i.test(all)) {
    return `${user} cannot use Gmail. Give that user a Workspace licence with Gmail turned on.`;
  }
  if (api === "Google Sheets") {
    if (/Unable to parse range/i.test(detail)) return missingTab();
    if (/protected/i.test(detail)) return `The tab "${tab}" is protected. Allow ${user} to edit it.`;
    if (/not supported for this document/i.test(detail)) {
      return "The file is not in Google Sheets format (an uploaded Excel file, for example). Use File, Save as Google Sheets, and put the new file's id in GOOGLE_SHEET_ID.";
    }
    if (status === 403) return `Share the spreadsheet with ${user} as Editor.`;
    if (status === 404) {
      return "No spreadsheet has that id. Set GOOGLE_SHEET_ID to the part of its address between /d/ and /edit.";
    }
  }
  if (/abort|timeout|timed out/i.test(`${failure.name} ${code} ${detail}`)) {
    return `Google did not answer in time. It may still have done it, so ${look} before trying again.`;
  }
  if (status && status >= 500) {
    return `Google had a temporary problem (HTTP ${status}). Try again in a few minutes, but first ${look}.`;
  }
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT/.test(`${code} ${detail}`)) {
    return `Could not reach Google. Check the internet connection, then ${look} and try again.`;
  }
  return `Google answered ${status ?? "with an error"}: ${detail.replace(/ya29\.\S+|eyJ[\w.-]+/g, "[removed]").slice(0, 300)}`;
}

const base64Url = (input: string): string =>
  Buffer.from(input, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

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

/**
 * Gmail documents no link to a single draft, and the API's draft id is not one
 * its web app understands, so this opens the mailbox's Drafts folder, newest
 * first. `authuser` picks the account when the browser is signed in to several.
 */
const draftsUrl = (): string =>
  `https://mail.google.com/mail/?authuser=${encodeURIComponent(GOOGLE_CONFIG.impersonatedUser)}#drafts`;

/**
 * Create a Gmail DRAFT (never a sent message) in the dispatch team's mailbox.
 */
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
    throw new GoogleIntegrationError(`Gmail draft creation failed. ${advice("Gmail", error)}`);
  }
}

// An apostrophe in a tab name is doubled inside the quotes.
const tabRange = (): string => `'${GOOGLE_CONFIG.auditSheetTab.replace(/'/g, "''")}'!A1`;

/**
 * USER_ENTERED keeps dates and numbers usable, and would also run text that looks
 * like a formula; a leading apostrophe stores it as text. A cell holds 50,000
 * characters.
 */
const literalCell = (value: string): string => {
  const formula = /^\s*[=+\-@]/.test(value) && !/^[+-]?\d+(\.\d+)?$/.test(value);
  return (formula ? `'${value}` : value).slice(0, 50_000);
};

/**
 * Append the structured daily audit as a single row in the configured Sheet.
 * Columns are fixed so Looker Studio / Sheets formulas remain stable.
 */
export async function appendAuditRow(values: string[]): Promise<DeliveryResult> {
  const target = GOOGLE_CONFIG.auditSheetTab;

  if (!isSheetsConfigured()) {
    return {
      mode: "simulated",
      reference: `sim-sheets-row-${Date.now().toString(36)}`,
      url: null,
      target,
    };
  }

  try {
    const response = await sheetsApi().spreadsheets.values.append({
      spreadsheetId: GOOGLE_CONFIG.sheetId,
      range: tabRange(),
      valueInputOption: "USER_ENTERED",
      insertDataOption: "INSERT_ROWS",
      requestBody: { values: [values.map(literalCell)] },
    });

    return {
      mode: "live",
      reference: response.data.updates?.updatedRange ?? "unknown-range",
      url: `https://docs.google.com/spreadsheets/d/${GOOGLE_CONFIG.sheetId}`,
      target,
    };
  } catch (error) {
    throw new GoogleIntegrationError(`Google Sheets append failed. ${advice("Google Sheets", error)}`);
  }
}

/** Signs in and reads the mailbox's address. Changes nothing. */
export async function checkGmailAccess(): Promise<void> {
  try {
    await gmailApi().users.getProfile({ userId: WORKFLOW_CONFIG.gmailUserId });
  } catch (error) {
    throw new GoogleIntegrationError(advice("Gmail", error));
  }
}

/** Signs in and looks for the audit tab. Changes nothing, so it cannot prove edit access. */
export async function checkSheetsAccess(): Promise<void> {
  let titles: string[];
  try {
    const response = await sheetsApi().spreadsheets.get({
      spreadsheetId: GOOGLE_CONFIG.sheetId,
      fields: "sheets.properties.title",
    });
    titles = (response.data.sheets ?? []).map((sheet) => sheet.properties?.title ?? "");
  } catch (error) {
    throw new GoogleIntegrationError(advice("Google Sheets", error));
  }
  if (!titles.includes(GOOGLE_CONFIG.auditSheetTab)) throw new GoogleIntegrationError(missingTab());
}
