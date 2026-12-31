/**
 * A strict local stand-in for Google's token endpoint, Gmail and Sheets, shared
 * by the tests and `npm run sandbox`. The real client libraries run unchanged;
 * redirect.mjs sends their requests here.
 *
 * https://developers.google.com/identity/protocols/oauth2/service-account
 * https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.drafts/create
 * https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/append
 */
import { createVerify, generateKeyPairSync, randomBytes } from "node:crypto";
import { type Answer, faultSwitches, listen, need, pause, type Scripted } from "./shared";

export type GoogleFault =
  | "wrong_key"
  | "delegation"
  | "api_disabled"
  | "not_shared"
  | "missing_tab"
  | "rate_limited"
  | "down"
  | "slow";

export type Draft = { headers: Record<string, string>; body: string; encoding: string };

const COMPOSE = "https://www.googleapis.com/auth/gmail.compose";
const SPREADSHEETS = "https://www.googleapis.com/auth/spreadsheets";

const decodeWords = (value: string): string =>
  value
    .replace(/\?=\r\n =\?/g, "?==?")
    .replace(/\r\n /g, " ")
    .replace(/(=\?UTF-8\?B\?[A-Za-z0-9+/=]*\?=)+/g, (run) =>
      [...run.matchAll(/=\?UTF-8\?B\?([A-Za-z0-9+/=]*)\?=/g)].map((m) => Buffer.from(m[1], "base64").toString("utf8")).join(""),
    );

/** The RFC 5322 and 2047 rules a draft must satisfy. */
export function parseMime(raw: string): Draft {
  need(/^[A-Za-z0-9_-]+=*$/.test(raw), "raw is not base64url");
  const text = Buffer.from(raw, "base64url").toString("utf8");
  need(!/\r(?!\n)|(?<!\r)\n/.test(text), "bare CR or LF");
  need(text.split("\r\n").every((line) => Buffer.byteLength(line) <= 998), "line over 998 bytes");
  const split = text.indexOf("\r\n\r\n");
  need(split > 0, "no header block");
  const headers: Record<string, string> = {};
  for (const field of text.slice(0, split).split(/\r\n(?![ \t])/)) {
    need(/^[\x20-\x7E\r\n]*$/.test(field), "non-ASCII header");
    const match = /^([A-Za-z0-9-]+): ([\s\S]*)$/.exec(field);
    need(match, `bad header ${field}`);
    const [, name, value] = match!;
    need(!(name in headers), `duplicate ${name}`);
    need(/^(From|To|Cc|Subject|MIME-Version|Content-Type|Content-Transfer-Encoding|X-Liveryline-.*)$/.test(name), `unexpected ${name}`);
    headers[name] = decodeWords(value);
  }
  const encoding = headers["Content-Transfer-Encoding"];
  const rest = text.slice(split + 4);
  return { headers, body: encoding === "base64" ? Buffer.from(rest, "base64").toString("utf8") : rest, encoding };
}

/**
 * The only draft link the pretend mailbox opens: the Drafts folder of the right
 * account. Gmail publishes no link to one draft, and reports say its web app
 * does not accept the API's ids.
 */
export function openDraftsLink(link: string, user: string): { ok: boolean; reason: string } {
  const url = URL.canParse(link) ? new URL(link) : null;
  if (!url || url.origin !== "https://mail.google.com" || url.pathname !== "/mail/") {
    return { ok: false, reason: "Not a https://mail.google.com/mail/ address." };
  }
  if (url.searchParams.get("authuser") !== user) {
    return { ok: false, reason: `It does not name the mailbox ${user}, so a browser may open another account.` };
  }
  if (url.hash !== "#drafts") {
    return { ok: false, reason: "Gmail does not understand this part of the address, and would show a blank or wrong screen." };
  }
  return { ok: true, reason: `Opens the Drafts folder of ${user}.` };
}

type Options = {
  serviceEmail?: string;
  user?: string;
  sheetId?: string;
  tab?: string;
  /** The first row, as the owner would type it. */
  header?: string[];
  slowMs?: number;
};

export async function startGoogleStandin(options: Options = {}) {
  const serviceEmail = options.serviceEmail ?? "liveryline@pretend-project.iam.gserviceaccount.com";
  const user = options.user ?? "desk@operator.example";
  const sheetId = options.sheetId ?? `1Pretend-${randomBytes(12).toString("base64url")}`;
  const slowMs = options.slowMs ?? 25_000;
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  const switches = faultSwitches<GoogleFault>();
  const state = {
    delegatedScopes: [COMPOSE, SPREADSHEETS],
    tabs: [options.tab ?? "Daily Dispatch Audit"],
    drafts: [] as Draft[],
    /** Appended rows, oldest first. */
    rows: [] as { tab: string; cells: string[] }[],
    header: options.header ?? [],
    scripted: [] as { route: "token" | "gmail" | "sheets"; reply: Scripted }[],
    calls: { token: 0, gmail: 0, sheets: 0 },
    /** Requests Google would not accept; a passing test leaves this empty. */
    violations: [] as string[],
  };
  const tokens = new Map<string, string>();
  const failure = (code: number, message: string, status: string, reason?: string): Answer => [
    code,
    { error: { code, message, status, errors: [{ message, reason }] } },
  ];
  const refused = (error: string, description: string, code = 400): Answer => [
    code,
    { error, error_description: description },
  ];

  const token = (method: string, url: URL, raw: string): Answer => {
    need(method === "POST" && url.pathname === "/token", "token method or path");
    const form = new URLSearchParams(raw);
    need(form.get("grant_type") === "urn:ietf:params:oauth:grant-type:jwt-bearer", "grant_type");
    const [head, claims, signature] = String(form.get("assertion")).split(".");
    const verified = createVerify("RSA-SHA256").update(`${head}.${claims}`).verify(publicKey, signature, "base64url");
    if (!verified || switches.take("wrong_key")) return refused("invalid_grant", "Invalid JWT Signature.");
    need(JSON.parse(Buffer.from(head, "base64url").toString()).alg === "RS256", "alg");
    const claim = JSON.parse(Buffer.from(claims, "base64url").toString()) as Record<string, string & number>;
    need(claim.aud === "https://oauth2.googleapis.com/token", "aud");
    need(claim.exp > claim.iat && claim.exp - claim.iat <= 3600 && Math.abs(claim.iat - Date.now() / 1000) < 60, "exp or iat");
    if (claim.iss !== serviceEmail) return refused("invalid_grant", "Invalid grant: account not found");
    if (claim.sub !== user) return refused("invalid_grant", "Invalid email or User ID");
    const scopes = String(claim.scope).split(" ");
    if (switches.take("delegation") || !scopes.every((scope) => state.delegatedScopes.includes(scope))) {
      return refused(
        "unauthorized_client",
        "Client is unauthorized to retrieve access tokens using this method, or client not authorized for any of the scopes requested.",
        401,
      );
    }
    const access = `ya29.pretend-${tokens.size}-${randomBytes(9).toString("base64url")}`;
    tokens.set(access, scopes.join(" "));
    return [200, { access_token: access, token_type: "Bearer", expires_in: 3600 }];
  };

  const gmail = (method: string, url: URL, raw: string): Answer => {
    if (method === "GET" && url.pathname === "/gmail/v1/users/me/profile") return [200, { emailAddress: user }];
    need(method === "POST" && url.pathname === "/gmail/v1/users/me/drafts", `gmail ${method} ${url.pathname}`);
    const { message } = JSON.parse(raw) as { message: { raw: string } };
    state.drafts.push(parseMime(message.raw));
    const id = state.drafts.length;
    return [200, { id: `r-${id}`, message: { id: `18c${id}`, threadId: `18c${id}`, labelIds: ["DRAFT"] } }];
  };

  const sheets = (method: string, url: URL, raw: string): Answer => {
    const match = /^\/v4\/spreadsheets\/([^/]+)(?:\/values\/(.+):append)?$/.exec(url.pathname);
    need(match, `sheets path ${url.pathname}`);
    if (match![1] !== sheetId) return failure(404, "Requested entity was not found.", "NOT_FOUND");
    if (switches.take("not_shared")) return failure(403, "The caller does not have permission", "PERMISSION_DENIED");
    const tabs = switches.take("missing_tab") ? ["Sheet1"] : state.tabs;
    if (!match![2]) {
      need(method === "GET", "sheets get method");
      return [200, { properties: { title: "Audit" }, sheets: tabs.map((title) => ({ properties: { title } })) }];
    }
    need(method === "POST", "append method");
    need(url.searchParams.get("valueInputOption") === "USER_ENTERED", "valueInputOption");
    need(url.searchParams.get("insertDataOption") === "INSERT_ROWS", "insertDataOption");
    const range = decodeURIComponent(match![2]);
    const tab = /^'((?:[^']|'')+)'!A1$/.exec(range)?.[1].replace(/''/g, "'");
    if (!tab || !tabs.includes(tab)) return failure(400, `Unable to parse range: ${range}`, "INVALID_ARGUMENT");
    const { values } = JSON.parse(raw) as { values: string[][] };
    need(values.length === 1 && values[0].every((cell) => typeof cell === "string" && cell.length <= 50_000), "cell values");
    state.rows.push({ tab, cells: values[0] });
    const row = state.rows.length + 1;
    return [200, { updates: { updatedRange: `${range.replace("!A1", "")}!A${row}:S${row}`, updatedRows: 1 } }];
  };

  const server = await listen(async (request, url, raw) => {
    const route = url.host === "gmail.googleapis.com" ? "gmail" : url.host === "sheets.googleapis.com" ? "sheets" : "token";
    need(route !== "token" || /^(oauth2|www)\.googleapis\.com$/.test(url.host), `unexpected host ${url.host}`);
    state.calls[route] += 1;

    const next = state.scripted.findIndex((item) => item.route === route);
    if (next >= 0) {
      const [{ reply }] = state.scripted.splice(next, 1);
      if (reply.delayMs) await pause(reply.delayMs);
      if (reply.drop) return "drop";
      if (reply.status) return [reply.status, reply.body ?? {}, reply.headers];
    }
    if (route === "token") return token(request.method!, url, raw);

    const scopes = tokens.get(String(request.headers.authorization).replace(/^Bearer /, ""));
    if (!scopes) return failure(401, "Invalid Credentials", "UNAUTHENTICATED");
    need(scopes.includes(route === "gmail" ? COMPOSE : SPREADSHEETS), `${route} scope`);
    if (switches.take("slow")) await pause(slowMs);
    if (switches.take("api_disabled")) {
      const name = route === "gmail" ? "Gmail API" : "Google Sheets API";
      return failure(403, `${name} has not been used in project 1 before or it is disabled.`, "PERMISSION_DENIED", "accessNotConfigured");
    }
    if (switches.take("rate_limited")) return failure(429, "Quota exceeded.", "RESOURCE_EXHAUSTED", "rateLimitExceeded");
    if (switches.take("down")) return failure(503, "The service is currently unavailable.", "UNAVAILABLE", "backendError");
    return route === "gmail" ? gmail(request.method!, url, raw) : sheets(request.method!, url, raw);
  }, state.violations);

  return {
    ...server,
    state,
    user,
    sheetId,
    serviceEmail,
    privateKey,
    /** The key as it sits on one line in .env. */
    env: {
      GOOGLE_SERVICE_ACCOUNT_EMAIL: serviceEmail,
      GOOGLE_PRIVATE_KEY: privateKey.replace(/\n/g, "\\n"),
      GOOGLE_IMPERSONATED_USER: user,
      GOOGLE_SHEET_ID: sheetId,
    },
    routes: Object.fromEntries(
      ["oauth2.googleapis.com", "www.googleapis.com", "gmail.googleapis.com", "sheets.googleapis.com"].map((host) => [host, server.url]),
    ),
    fault: switches.fault,
    clearFaults: switches.clearFaults,
    activeFaults: switches.activeFaults,
  };
}
