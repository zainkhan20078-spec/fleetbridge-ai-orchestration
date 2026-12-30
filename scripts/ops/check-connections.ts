/**
 * `npm run check:connections`: one line per connection, using the app's own
 * adapters. Reads only, unless given --send, which writes one labelled test item
 * to each service. Never prints a key or webhook address.
 */
import { loadEnvConfig } from "@next/env";

type Result = { status: "Works" | "Not set up" | "Problem"; detail: string };

const works = (detail = ""): Result => ({ status: "Works", detail });
const notSetUp = (detail: string): Result => ({ status: "Not set up", detail });
const problem = (detail: string): Result => ({ status: "Problem", detail });

const LABEL = "LIVERYLINE CONNECTION TEST";

async function checkDatabase(): Promise<Result> {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) return notSetUp("set DATABASE_URL (the app needs it to start)");
  const { Client } = await import("pg");
  try {
    const client = new Client({ connectionString, connectionTimeoutMillis: 8000 });
    await client.connect();
    try {
      const { rows } = await client.query("select to_regclass('public.workflow_runs') is not null as ready");
      return rows[0].ready ? works() : problem("the database has no tables yet. Run: npm run db:migrate");
    } finally {
      await client.end();
    }
  } catch (error) {
    // Driver messages can quote the connection string, so only the code is shown.
    const code = (error as { code?: string }).code ?? "";
    const advice: Record<string, string> = {
      ECONNREFUSED: "nothing answers there. Start Postgres and check the host and port in DATABASE_URL",
      ENOTFOUND: "the host in DATABASE_URL does not exist",
      "28P01": "wrong user name or password in DATABASE_URL",
      "3D000": "the database named in DATABASE_URL does not exist. Create it, then run: npm run db:migrate",
    };
    return problem(advice[code] ?? `cannot connect${code ? ` (${code})` : ""}. Check DATABASE_URL`);
  }
}

async function checkClaude(): Promise<Result> {
  const { isClaudeConfigured, runClaudeJson } = await import("../../src/lib/claude/client");
  if (!isClaudeConfigured()) return notSetUp("set ANTHROPIC_API_KEY");
  const { z } = await import("zod");
  const { meta } = await runClaudeJson({
    system: "This is a connection test.",
    prompt: 'Reply with {"ok": true}.',
    schema: z.object({ ok: z.boolean() }),
    fallback: () => ({ ok: false }),
    maxTokens: 16,
  });
  if (meta.mode === "live") return works(`model ${meta.model}`);
  return problem((meta.error ?? "Claude did not answer").replace(/ The built-in template was used instead\.$/, ""));
}

async function checkGmail(send: boolean): Promise<Result> {
  const { GOOGLE_CONFIG } = await import("../../src/lib/config");
  const google = await import("../../src/lib/integrations/google/gmail");
  const missing = [
    ["GOOGLE_SERVICE_ACCOUNT_EMAIL", GOOGLE_CONFIG.clientEmail],
    ["GOOGLE_PRIVATE_KEY", GOOGLE_CONFIG.privateKey],
    ["GOOGLE_IMPERSONATED_USER", GOOGLE_CONFIG.impersonatedUser],
  ]
    .filter(([, value]) => !value)
    .map(([name]) => name);
  if (missing.length === 3) return notSetUp(`set ${missing.join(", ")}`);
  if (missing.length > 0) return problem(`also set ${missing.join(" and ")}`);
  await google.checkGmailAccess();
  if (!send) return works("signed in to the mailbox");
  const draft = await google.createGmailDraft({
    to: GOOGLE_CONFIG.impersonatedUser,
    subject: `${LABEL} (safe to delete)`,
    body: "Liveryline created this draft to test the connection.\nIt has not been sent. Delete it.",
  });
  return works(`draft created. Look in the Drafts of ${GOOGLE_CONFIG.impersonatedUser} and delete it: ${draft.url}`);
}

async function checkSheets(send: boolean): Promise<Result> {
  const { GOOGLE_CONFIG } = await import("../../src/lib/config");
  const { isGoogleConfigured } = await import("../../src/lib/integrations/google/auth");
  const sheets = await import("../../src/lib/integrations/google/sheets");
  if (!GOOGLE_CONFIG.sheetId) return notSetUp("set GOOGLE_SHEET_ID");
  if (!isGoogleConfigured()) return notSetUp("finish the Google settings listed for Gmail");
  await sheets.checkSheetsAccess();
  if (!send) return works(`found the tab "${GOOGLE_CONFIG.auditSheetTab}". Only --send proves it can write`);
  const row = await sheets.appendAuditRow([`${LABEL} ${new Date().toISOString()}`, "Delete this row"]);
  return works(`row added at ${row.reference}. Delete it: ${row.url}`);
}

async function checkSlack(target: "ar" | "dispatch", send: boolean): Promise<Result> {
  const { SLACK_CONFIG } = await import("../../src/lib/config");
  const slack = await import("../../src/lib/integrations/slack");
  const url = target === "ar" ? SLACK_CONFIG.arWebhookUrl : SLACK_CONFIG.dispatchWebhookUrl;
  if (!url) return notSetUp(`set SLACK_${target === "ar" ? "AR" : "DISPATCH"}_WEBHOOK_URL`);
  if (!send) {
    await slack.checkSlackWebhook(target);
    return works("Slack accepts the address; nothing posted. Only --send proves a message arrives");
  }
  await slack.postSlackMessage({ target, text: `${LABEL}: you can delete this message.` });
  return works(`message posted. Look in the channel chosen for this webhook (${slack.resolveChannel(target)}) and delete it`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== "--send")) {
    process.stderr.write("Usage: npm run check:connections [-- --send]\n");
    process.exit(2);
  }
  // Windows PowerShell can drop the `--`, leaving npm to take --send as its own setting.
  const send = args.includes("--send") || process.env.npm_config_send === "true";

  // The files `npm run dev` reads; with NODE_ENV=production, those of `npm start`.
  loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production", { info: () => {}, error: () => {} });
  // The adapters log for the server's operator; here each result is one line.
  console.log = console.warn = console.error = () => {};

  const checks: [string, () => Promise<Result>][] = [
    ["Database", checkDatabase],
    ["Claude", checkClaude],
    ["Gmail", () => checkGmail(send)],
    ["Google Sheets", () => checkSheets(send)],
    ["Slack invoices", () => checkSlack("ar", send)],
    ["Slack audit", () => checkSlack("dispatch", send)],
  ];
  process.stdout.write(
    send
      ? "Writing one test item to each connected service.\n"
      : "Read-only check: nothing is written. Add -- --send to write one test item to each.\n",
  );

  let failed = false;
  for (const [name, run] of checks) {
    const result = await run().catch((error: unknown) =>
      problem(error instanceof Error && /IntegrationError$/.test(error.name) ? error.message : "the check itself failed"),
    );
    failed ||= result.status === "Problem";
    const detail = result.status === "Works" ? (result.detail ? ` (${result.detail})` : "") : `: ${result.detail}`;
    process.stdout.write(`${name}: ${result.status}${detail}\n`);
  }
  process.exit(failed ? 1 : 0);
}

main().catch(() => {
  process.stderr.write("The connection check could not run. Run npm install, then try again.\n");
  process.exit(1);
});
