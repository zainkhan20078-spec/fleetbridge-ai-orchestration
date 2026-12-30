import { JWT } from "google-auth-library";
import { GOOGLE_CONFIG } from "@/lib/config";

type DeliveryMode = "live" | "simulated";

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

export const GMAIL_SCOPES = ["https://www.googleapis.com/auth/gmail.compose"];

export const SHEETS_SCOPES = ["https://www.googleapis.com/auth/spreadsheets"];

// Neither Google library sets a time limit of its own.
export const GOOGLE_TIMEOUT_MS = 20_000;

export const isGoogleConfigured = (): boolean =>
  Boolean(GOOGLE_CONFIG.clientEmail && GOOGLE_CONFIG.privateKey && GOOGLE_CONFIG.impersonatedUser);

export const isSheetsConfigured = (): boolean => isGoogleConfigured() && Boolean(GOOGLE_CONFIG.sheetId);

export const buildAuth = (scopes: string[]): JWT =>
  new JWT({
    email: GOOGLE_CONFIG.clientEmail,
    key: GOOGLE_CONFIG.privateKey,
    scopes,
    subject: GOOGLE_CONFIG.impersonatedUser,
    transporterOptions: { timeout: GOOGLE_TIMEOUT_MS },
  });
