import { inspect } from "node:util";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startGoogleStandin } from "../../helpers/standins/google";
import { redirectNetwork } from "../../helpers/standins/redirect.mjs";

let standin: Awaited<ReturnType<typeof startGoogleStandin>>;
let restore: () => void;

beforeAll(async () => {
  standin = await startGoogleStandin();
  restore = redirectNetwork(standin.routes);
});

afterAll(async () => {
  restore();
  await standin.stop();
});

beforeEach(() => {
  standin.clearFaults();
  Object.assign(standin.state, {
    delegatedScopes: ["https://www.googleapis.com/auth/gmail.compose", "https://www.googleapis.com/auth/spreadsheets"],
    tabs: ["Daily Dispatch Audit"],
    scripted: [],
    calls: { token: 0, gmail: 0, sheets: 0 },
    drafts: [],
    rows: [],
  });
  standin.state.violations.length = 0;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const load = async (env: Record<string, string> = {}) => {
  const values = { ...standin.env, GOOGLE_SHEETS_AUDIT_TAB: "", GMAIL_USER_ID: "", ...env };
  for (const [key, value] of Object.entries(values)) vi.stubEnv(key, value);
  vi.resetModules();
  return {
    ...(await import("@/lib/integrations/google/gmail")),
    ...(await import("@/lib/integrations/google/sheets")),
  };
};

const letter = { to: "guest@client.example", subject: "Your booking", body: "Body" };

const failureOf = async (promise: Promise<unknown>): Promise<Error> => {
  const error = await promise.then(
    () => new Error("did not fail"),
    (reason: Error) => reason,
  );
  expect(standin.state.violations).toEqual([]);
  // Nothing printed or stored may carry the key, a token or the signed assertion.
  const dump = inspect(error, { depth: 8 });
  expect(dump).not.toContain("PRIVATE KEY-----\\n");
  expect(dump).not.toContain(standin.env.GOOGLE_PRIVATE_KEY.slice(40, 80));
  expect(dump).not.toMatch(/ya29\.|eyJhbGci/);
  return error;
};

describe("Gmail drafts against a strict stand-in", () => {
  it("signs in as the mailbox and sends a message that survives decoding", async () => {
    const { createGmailDraft } = await load();
    const subject = `Réservation d'O'Brien, aéroport — ${"très long ".repeat(12)}`.trim();
    const body = "Chère Zoë,\nYou're booked.\rSee you.\r\n— Desk";
    const result = await createGmailDraft({ to: letter.to, cc: "ops@operator.example", subject, body });

    expect(standin.state.violations).toEqual([]);
    const [draft] = standin.state.drafts;
    expect(draft.headers.Subject).toBe(subject);
    expect(draft.headers.Cc).toBe("ops@operator.example");
    expect(draft.headers.From).toContain(`<${standin.user}>`);
    expect(draft.body).toBe("Chère Zoë,\r\nYou're booked.\r\nSee you.\r\n— Desk");
    expect(result).toMatchObject({ mode: "live", reference: "r-1" });
  });

  it("keeps a very long paragraph within the mail line limit", async () => {
    const { createGmailDraft } = await load();
    const body = "é".repeat(1500);
    await createGmailDraft({ ...letter, body });
    expect(standin.state.violations).toEqual([]);
    expect(standin.state.drafts[0].body).toBe(body);
  });

  it("does not let customer text add a header", async () => {
    const { createGmailDraft } = await load();
    await createGmailDraft({ to: "a@b.example\r\nBcc: evil@x.example", subject: "Hi\nBcc: evil@x.example", body: "Body" });
    expect(standin.state.drafts[0].headers).not.toHaveProperty("Bcc");
  });

  it("links to the mailbox's Drafts folder, not to a draft id Gmail's web app does not understand", async () => {
    const { createGmailDraft } = await load();
    const { url } = await createGmailDraft(letter);
    expect(url).toBe(`https://mail.google.com/mail/?authuser=${encodeURIComponent(standin.user)}#drafts`);
  });

  it.each<[string, (key: string) => string]>([
    ["quoted, with a trailing comma, as copied from the JSON file", (key) => `"${key}",`],
    ["single quoted", (key) => `'${key}'`],
    ["escaped twice", (key) => key.replace(/\\n/g, "\\\\n")],
    ["with Windows line breaks", (key) => key.replace(/\\n/g, "\\r\\n")],
  ])("accepts a key %s", async (_name, paste) => {
    const { createGmailDraft } = await load({ GOOGLE_PRIVATE_KEY: paste(standin.env.GOOGLE_PRIVATE_KEY) });
    await expect(createGmailDraft(letter)).resolves.toMatchObject({ mode: "live" });
  });

  it("accepts quoted addresses and a sheet link in place of the id", async () => {
    const { createGmailDraft, appendAuditRow } = await load({
      GOOGLE_SERVICE_ACCOUNT_EMAIL: `"${standin.serviceEmail}"`,
      GOOGLE_IMPERSONATED_USER: `'${standin.user}'`,
      GOOGLE_SHEET_ID: `https://docs.google.com/spreadsheets/d/${standin.sheetId}/edit#gid=0`,
    });
    await createGmailDraft(letter);
    await expect(appendAuditRow(["a"])).resolves.toMatchObject({ mode: "live" });
  });

  const gmailFailures: [string, () => void, Record<string, string>, RegExp][] = [
    ["delegation not authorized", () => (standin.state.delegatedScopes = []), {}, /Domain.wide delegation.*gmail\.compose/i],
    ["a key that is not a key", () => {}, { GOOGLE_PRIVATE_KEY: "abc123" }, /GOOGLE_PRIVATE_KEY.*BEGIN PRIVATE KEY/],
    ["another account's email", () => {}, { GOOGLE_SERVICE_ACCOUNT_EMAIL: "other@x.example" }, /GOOGLE_SERVICE_ACCOUNT_EMAIL/],
    ["an unknown mailbox", () => {}, { GOOGLE_IMPERSONATED_USER: "nobody@operator.example" }, /GOOGLE_IMPERSONATED_USER/],
    [
      "the API not enabled",
      () => void standin.state.scripted.push({ route: "gmail", reply: { status: 403, body: { error: { code: 403, status: "PERMISSION_DENIED", message: "Gmail API has not been used in project 1 before or it is disabled.", errors: [{ reason: "accessNotConfigured" }] } } } }),
      {},
      /enable the Gmail API/i,
    ],
    [
      "a mailbox without Gmail",
      () => void standin.state.scripted.push({ route: "gmail", reply: { status: 400, body: { error: { code: 400, status: "FAILED_PRECONDITION", message: "Mail service not enabled", errors: [{ reason: "failedPrecondition" }] } } } }),
      {},
      /Gmail license|Gmail turned on/i,
    ],
    ["too many requests", () => void standin.state.scripted.push({ route: "gmail", reply: { status: 429 } }), {}, /wait/i],
    ["a Google outage", () => void standin.state.scripted.push({ route: "gmail", reply: { status: 503 } }), {}, /try again.*Drafts/i],
  ];

  it.each(gmailFailures)("says what to do about %s", async (_name, arrange, env, advice) => {
    arrange();
    const { createGmailDraft } = await load(env);
    const error = await failureOf(createGmailDraft(letter));
    expect(error.message).toMatch(advice);
    expect(standin.state.drafts).toEqual([]);
    expect(standin.state.calls.gmail).toBeLessThanOrEqual(1);
  });

  it("gives up on a silent Google after a time limit, without a second attempt", async () => {
    const original = AbortSignal.timeout.bind(AbortSignal);
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => original(1500));
    standin.state.scripted.push({ route: "gmail", reply: { delayMs: 4000, status: 200 } });
    const { createGmailDraft } = await load();
    const error = await failureOf(createGmailDraft(letter));
    expect(timeout).toHaveBeenCalled();
    expect(error.message).toMatch(/did not answer.*Drafts/i);
    expect(standin.state.calls.gmail).toBe(1);
  });
});

describe("the audit row against a strict stand-in", () => {
  it("quotes a tab name with an apostrophe", async () => {
    standin.state.tabs = ["Jon's audit"];
    const { appendAuditRow } = await load({ GOOGLE_SHEETS_AUDIT_TAB: "Jon's audit" });
    await appendAuditRow(["a"]);
    expect(standin.state.rows[0].tab).toBe("Jon's audit");
  });

  it("never lets text become a formula, and leaves numbers as numbers", async () => {
    const { appendAuditRow } = await load();
    await appendAuditRow(["=HYPERLINK(\"x\")", "+1 (702) 555-0140", "-cmd", "@SUM(A1)", "  =1", "'=done", "-5", "+2.5", "2026-12-30", "x".repeat(60_000)]);
    const { cells } = standin.state.rows[0];
    expect(cells.slice(0, 9)).toEqual(["'=HYPERLINK(\"x\")", "'+1 (702) 555-0140", "'-cmd", "'@SUM(A1)", "'  =1", "'=done", "-5", "+2.5", "2026-12-30"]);
    expect(standin.state.violations).toEqual([]);
  });

  const sheetFailures: [string, () => void, Record<string, string>, RegExp][] = [
    ["a sheet that is not shared", () => standin.fault("not_shared"), {}, new RegExp(`Share the spreadsheet with desk@operator.example.*Editor`)],
    ["a missing tab", () => (standin.state.tabs = ["Sheet1"]), {}, /tab named "Daily Dispatch Audit"/],
    ["a wrong sheet id", () => {}, { GOOGLE_SHEET_ID: "nope" }, /GOOGLE_SHEET_ID/],
    ["delegation without the Sheets scope", () => (standin.state.delegatedScopes = ["https://www.googleapis.com/auth/gmail.compose"]), {}, /spreadsheets/],
    [
      "an uploaded Excel file",
      () => void standin.state.scripted.push({ route: "sheets", reply: { status: 400, body: { error: { code: 400, status: "FAILED_PRECONDITION", message: "This operation is not supported for this document" } } } }),
      {},
      /Google Sheets format/,
    ],
    ["too many requests", () => void standin.state.scripted.push({ route: "sheets", reply: { status: 429 } }), {}, /wait/i],
  ];

  it.each(sheetFailures)("says what to do about %s", async (_name, arrange, env, advice) => {
    arrange();
    const { appendAuditRow } = await load(env);
    const error = await failureOf(appendAuditRow(["a"]));
    expect(error.message).toMatch(advice);
    expect(standin.state.rows).toEqual([]);
  });
});

// The README says drafts are never sent: whatever tried to would be turned away here.
describe("the stand-in and sending", () => {
  it.each(["drafts.send", "messages.send"])("refuses %s, signed in as the app signs in", async (method) => {
    const { createGmailDraft } = await load();
    const { buildAuth, GMAIL_SCOPES } = await import("@/lib/integrations/google/auth");
    const { gmail } = await import("@googleapis/gmail");
    const { users } = gmail({ version: "v1", auth: buildAuth(GMAIL_SCOPES) });
    await createGmailDraft(letter);
    const raw = Buffer.from("To: guest@client.example\\r\\n\\r\\nBody").toString("base64url");

    const sending =
      method === "drafts.send"
        ? users.drafts.send({ userId: "me", requestBody: { id: "r-1" } })
        : users.messages.send({ userId: "me", requestBody: { raw } });

    await expect(sending).rejects.toThrow();
    const [resource, verb] = method.split(".");
    expect(standin.state.violations).toEqual([`gmail POST /gmail/v1/users/me/${resource}/${verb}`]);
    expect(standin.state.drafts).toHaveLength(1);
  });
});
