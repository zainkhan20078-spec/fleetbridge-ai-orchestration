import { GOOGLE_CONFIG } from "@/lib/config";
import { GMAIL_SCOPES, SHEETS_SCOPES } from "@/lib/integrations/google/auth";

type ApiName = "Gmail" | "Google Sheets";

type Failure = {
  name?: string;
  message?: string;
  code?: unknown;
  status?: number;
  response?: { status?: number; data?: { error?: unknown; error_description?: string } };
};

export const missingTab = (): string =>
  `The spreadsheet has no tab named "${GOOGLE_CONFIG.auditSheetTab}". Add the tab, or set GOOGLE_SHEETS_AUDIT_TAB to the tab's exact name.`;

/** What the owner should do about a failed Google call. */
export function googleAdvice(api: ApiName, error: unknown): string {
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
