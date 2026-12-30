/**
 * Centralised runtime configuration.
 *
 * Nothing here throws at import time: the console, seeded demo pipeline and
 * simulated delivery adapters must work in environments where third-party
 * credentials have not yet been provisioned. Each integration reports its own
 * readiness so the UI can display LIVE vs SIMULATED truthfully.
 */

const str = (key: string, fallback = ""): string => {
  const value = process.env[key];
  return value === undefined || value === null || value.trim() === "" ? fallback : value.trim();
};

const num = (key: string, fallback: number, min = 1): number => {
  const raw = str(key);
  // Number("") is 0, so an unset variable must not reach the parse.
  if (raw === "") return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= min ? parsed : fallback;
};

export const APP = { name: "Liveryline" } as const;

const isProduction = process.env.NODE_ENV === "production";
const demoMode = str("DEMO_MODE").toLowerCase() === "true";

export const SECURITY_CONFIG = {
  isProduction,
  demoMode,
  consolePassword: str("CONSOLE_PASSWORD"),
  sessionSecret: str("SESSION_SECRET"),
  // The simulator writes sample events, which must not land in a real database.
  simulatorEnabled: !isProduction || demoMode,
} as const;

const seedDemoData = str("SEED_DEMO_DATA").toLowerCase();

export const SEED_CONFIG = {
  demoData: seedDemoData ? seedDemoData === "true" : !isProduction || demoMode,
} as const;

export const DATABASE_CONFIG = {
  poolMax: Math.floor(num("DATABASE_POOL_MAX", 10)),
} as const;

export const BRAND = {
  name: "Personal Sedan Services",
  shortName: "Personal Sedan",
  established: 2000,
  base: "Las Vegas, Nevada",
  dispatchEmail: str("DISPATCH_DRAFT_TO", "dispatch@personalsedanservices.com"),
  phone: str("RESERVATIONS_PHONE", "(702) 555-0140"),
  timezone: str("OPERATIONS_TIMEZONE", "America/Los_Angeles"),
} as const;

export const LA_CONFIG = {
  webhookSecret: str("LIMO_ANYWHERE_WEBHOOK_SECRET"),
} as const;

/** https://platform.claude.com/docs/en/about-claude/model-deprecations */
export const DEFAULT_CLAUDE_MODEL = "claude-sonnet-5-6";
export const DEFAULT_CLAUDE_MAX_TOKENS = 16_000;

export const ANTHROPIC_CONFIG = {
  apiKey: str("ANTHROPIC_API_KEY"),
  model: str("ANTHROPIC_MODEL", DEFAULT_CLAUDE_MODEL),
  maxTokens: num("CLAUDE_MAX_TOKENS", DEFAULT_CLAUDE_MAX_TOKENS),
  timeoutMs: num("CLAUDE_TIMEOUT_MS", 45_000),
  maxRetries: num("CLAUDE_MAX_RETRIES", 3, 0),
  baseBackoffMs: num("CLAUDE_BASE_BACKOFF_MS", 900),
  maxBackoffMs: num("CLAUDE_MAX_BACKOFF_MS", 20_000),
} as const;

/** Values pasted with their quotes, and a trailing comma when copied out of a JSON file. */
const pasted = (key: string, fallback = ""): string => {
  const value = str(key, fallback).replace(/,$/, "");
  const quoted = /^(["'])([\s\S]*)\1$/.exec(value);
  return (quoted ? quoted[2] : value).trim() || fallback;
};

export const GOOGLE_CONFIG = {
  clientEmail: pasted("GOOGLE_SERVICE_ACCOUNT_EMAIL"),
  // Line breaks arrive as \n, \\n or \r\n depending on where the key was pasted.
  privateKey: pasted("GOOGLE_PRIVATE_KEY").replace(/\\+r/g, "").replace(/\\+n/g, "\n"),
  impersonatedUser: pasted("GOOGLE_IMPERSONATED_USER"),
  // The whole address of the spreadsheet is accepted in place of its id.
  sheetId: pasted("GOOGLE_SHEET_ID").replace(/^.*\/spreadsheets\/d\/([\w-]+).*$/, "$1"),
  auditSheetTab: pasted("GOOGLE_SHEETS_AUDIT_TAB", "Daily Dispatch Audit"),
} as const;

export const SLACK_CONFIG = {
  arWebhookUrl: pasted("SLACK_AR_WEBHOOK_URL") || pasted("SLACK_WEBHOOK_URL"),
  dispatchWebhookUrl: pasted("SLACK_DISPATCH_WEBHOOK_URL") || pasted("SLACK_WEBHOOK_URL"),
  arChannel: str("SLACK_AR_CHANNEL", "#ar-alerts"),
  dispatchChannel: str("SLACK_DISPATCH_CHANNEL", "#daily-dispatch-log"),
} as const;

/** Over the limit is treated as unset: a cut-off account number is worse than none. */
const paymentInstructions = (): string => {
  const value = str("PAYMENT_INSTRUCTIONS");
  if (value.length <= 500) return value;
  console.warn("[config] PAYMENT_INSTRUCTIONS is over 500 characters and is ignored.");
  return "";
};

export const WORKFLOW_CONFIG = {
  paymentInstructions: paymentInstructions(),
  arEscalationDays: num("AR_ESCALATION_DAYS", 30),
  cronSecret: str("CRON_SECRET"),
  draftSenderName: str("GMAIL_DRAFT_SENDER_NAME", "Personal Sedan Services Reservations"),
  gmailUserId: str("GMAIL_USER_ID", "me"),
  auditLookbackHours: num("AUDIT_LOOKBACK_HOURS", 24),
} as const;

export const INTEGRATION_STATUS = {
  anthropic: Boolean(ANTHROPIC_CONFIG.apiKey),
  google: Boolean(
    GOOGLE_CONFIG.clientEmail && GOOGLE_CONFIG.privateKey && GOOGLE_CONFIG.impersonatedUser,
  ),
  sheets: Boolean(
    GOOGLE_CONFIG.clientEmail &&
      GOOGLE_CONFIG.privateKey &&
      GOOGLE_CONFIG.impersonatedUser &&
      GOOGLE_CONFIG.sheetId,
  ),
  slackAr: Boolean(SLACK_CONFIG.arWebhookUrl),
  slackDispatch: Boolean(SLACK_CONFIG.dispatchWebhookUrl),
  limoAnywhereSignature: Boolean(LA_CONFIG.webhookSecret),
} as const;
