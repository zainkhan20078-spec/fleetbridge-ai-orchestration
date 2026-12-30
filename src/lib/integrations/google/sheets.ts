import { sheets } from "@googleapis/sheets";
import { GOOGLE_CONFIG } from "@/lib/config";
import { googleAdvice, missingTab } from "@/lib/integrations/google/advice";
import {
  buildAuth,
  type DeliveryResult,
  GOOGLE_TIMEOUT_MS,
  GoogleIntegrationError,
  isSheetsConfigured,
  SHEETS_SCOPES,
} from "@/lib/integrations/google/auth";

const sheetsApi = () => sheets({ version: "v4", auth: buildAuth(SHEETS_SCOPES), timeout: GOOGLE_TIMEOUT_MS });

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
    throw new GoogleIntegrationError(`Google Sheets append failed. ${googleAdvice("Google Sheets", error)}`);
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
    throw new GoogleIntegrationError(googleAdvice("Google Sheets", error));
  }
  if (!titles.includes(GOOGLE_CONFIG.auditSheetTab)) throw new GoogleIntegrationError(missingTab());
}
