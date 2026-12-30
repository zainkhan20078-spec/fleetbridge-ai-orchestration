/**
 * A local stand-in for POST /v1/messages, shared by the tests and `npm run sandbox`.
 *
 * It follows the published API and rejects what the API would reject:
 * https://platform.claude.com/docs/en/api/messages/create, /api/errors,
 * /api/versioning and /about-claude/model-deprecations.
 *
 * Without SANDBOX_CLAUDE_DIR it builds a valid answer from the request. With it,
 * each request is written to <dir>/<n>/request.json and <dir>/<n>/answer.txt is
 * awaited and returned as the model's text.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join, resolve } from "node:path";

export type MessagesRequest = Record<string, unknown> & {
  model: string;
  max_tokens: number;
  system?: string;
  temperature?: number;
  output_config?: { effort?: string; format?: { type: string; schema: unknown } };
  messages: Array<{ role: string; content: string }>;
};

/** How one request is answered. */
export type Reply = (response: ServerResponse, request: MessagesRequest) => void;

export type Fault =
  | "auth"
  | "model"
  | "rate_limit"
  | "spend_cap"
  | "overloaded"
  | "server_error"
  | "timeout"
  | "drop"
  | "refusal"
  | "max_tokens"
  | "invalid_json";

export type StandinOptions = {
  port?: number;
  apiKey?: string;
  /** Bridge directory; defaults to SANDBOX_CLAUDE_DIR. */
  dir?: string;
  /** How long the bridge waits; defaults to SANDBOX_CLAUDE_TIMEOUT_MS or two minutes. */
  answerTimeoutMs?: number;
};

const ACTIVE_MODELS = [
  "claude-fable-5-2", "claude-fable-5-1", "claude-fable-5", "claude-opus-5-6", "claude-opus-5-5", "claude-opus-5",
  "claude-opus-4-8", "claude-opus-4-7", "claude-opus-4-6", "claude-sonnet-5-6", "claude-sonnet-5-5",
  "claude-sonnet-5", "claude-sonnet-4-6", "claude-haiku-5-5", "claude-haiku-4-5", "claude-haiku-4-5-20251001",
];
/** These still accept non-default sampling parameters under 2023-06-01. */
const SAMPLING_MODELS = ["claude-opus-4-6", "claude-sonnet-4-6", "claude-haiku-4-5", "claude-haiku-4-5-20251001"];
const BODY_FIELDS = new Set([
  "model", "max_tokens", "messages", "system", "thinking", "output_config", "temperature", "top_p", "top_k",
  "stop_sequences", "stream", "metadata", "service_tier", "tools", "tool_choice",
]);
// https://platform.claude.com/docs/en/build-with-claude/structured-outputs/schema-rules
const UNSUPPORTED_KEYWORDS = ["minimum", "maximum", "multipleOf", "maxItems", "oneOf", "not", "nullable"];

/** One call, for the sandbox page. A dropped or unanswered request keeps status 0 and no response. */
export type LogEntry = { at: string; request: MessagesRequest; status: number; response: unknown };
const entries = new WeakMap<ServerResponse, LogEntry>();

const send = (response: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void => {
  const entry = entries.get(response);
  if (entry) Object.assign(entry, { status, response: body });
  response.writeHead(status, { "content-type": "application/json", "request-id": "req_standin", ...headers });
  response.end(JSON.stringify(body));
};

export const errorReply =
  (status: number, type: string, message: string, headers: Record<string, string> = {}, details?: object): Reply =>
  (response) =>
    send(response, status, { type: "error", error: { type, message, details }, request_id: "req_standin" }, headers);

export const messageReply =
  (content: object[], stopReason = "end_turn", extra: object = {}): Reply =>
  (response, request) => {
    const input = Math.ceil(((request.system?.length ?? 0) + request.messages.map((m) => m.content).join("").length) / 4);
    send(response, 200, {
      id: "msg_standin",
      type: "message",
      role: "assistant",
      model: request.model,
      content,
      stop_reason: stopReason,
      stop_sequence: null,
      stop_details: null,
      usage: { input_tokens: input, output_tokens: Math.ceil(JSON.stringify(content).length / 4) },
      ...extra,
    });
  };

/** An answer as the current models give it: an empty thinking block, then text. */
export const textReply = (text: string, stopReason?: string): Reply =>
  messageReply([{ type: "thinking", thinking: "", signature: "standin" }, { type: "text", text }], stopReason);

const FAULTS: Record<Fault, Reply> = {
  auth: errorReply(401, "authentication_error", "invalid x-api-key"),
  model: errorReply(404, "not_found_error", "model: not found"),
  rate_limit: errorReply(429, "rate_limit_error", "Number of requests has exceeded your rate limit.", { "retry-after": "1" }),
  spend_cap: errorReply(429, "rate_limit_error", "You have reached your API usage limits.", {}, {
    error_code: "enforced_spend_limit_reached",
  }),
  overloaded: errorReply(529, "overloaded_error", "Overloaded"),
  server_error: errorReply(500, "api_error", "Internal server error"),
  // Never answers; the client's timeout ends it.
  timeout: () => {},
  drop: (response) => response.socket?.destroy(),
  refusal: messageReply([], "refusal", { stop_details: { type: "refusal", category: "general_harms", explanation: null } }),
  max_tokens: textReply('{"subject": "Your Qu', "max_tokens"),
  invalid_json: textReply('{"subject": '),
};

const schemaProblem = (node: unknown): string | null => {
  if (Array.isArray(node)) return node.map(schemaProblem).find(Boolean) ?? null;
  if (typeof node !== "object" || node === null) return null;
  const schema = node as Record<string, unknown>;
  if (schema.type === "object" && schema.additionalProperties !== false) return "additionalProperties must be false";
  if (typeof schema.minItems === "number" && schema.minItems > 1) return "minItems above 1 is not supported";
  for (const [key, value] of Object.entries(schema)) {
    // Keys under `properties` are field names, not keywords.
    if (key !== "properties" && UNSUPPORTED_KEYWORDS.includes(key)) return `keyword '${key}' is not supported`;
    const found = schemaProblem(key === "properties" ? Object.values(value as object) : value);
    if (found) return found;
  }
  return null;
};

/** The error the API would answer with, or null for a request it would accept. */
const validate = (request: IncomingMessage, body: MessagesRequest, key: string): [number, string, string] | null => {
  const bad = (reason: string): [number, string, string] => [400, "invalid_request_error", reason];
  if (request.method !== "POST" || request.url !== "/v1/messages") return [404, "not_found_error", "Not found"];
  const { "x-api-key": apiKey, authorization, "anthropic-version": version, "content-type": type } = request.headers;
  if (apiKey !== key && authorization !== `Bearer ${key}`) return [401, "authentication_error", "invalid x-api-key"];
  if (version !== "2023-06-01" && version !== "2026-10-21") return bad("anthropic-version: header is required");
  if (!type?.startsWith("application/json")) return bad("content-type must be application/json");
  if (request.headers["anthropic-beta"]) return bad("unexpected anthropic-beta header");

  const unknown = Object.keys(body).find((field) => !BODY_FIELDS.has(field));
  if (unknown) return bad(`${unknown}: Extra inputs are not permitted`);
  if (!ACTIVE_MODELS.includes(body.model)) return [404, "not_found_error", `model: ${body.model}`];
  if (!Number.isInteger(body.max_tokens) || body.max_tokens < 1 || body.max_tokens > 128_000) return bad("max_tokens: invalid");
  if (body.system !== undefined && typeof body.system !== "string") return bad("system: Input should be a string");
  if (!Array.isArray(body.messages) || body.messages.at(-1)?.role !== "user") return bad("messages: must end with a user turn");
  if (body.stream) return bad("stream: the stand-in does not stream");

  const sampling = ["temperature", "top_p", "top_k"].find((field) => field in body);
  if (sampling && (version === "2026-10-21" || (!SAMPLING_MODELS.includes(body.model) && body[sampling] !== 1))) {
    return bad(`\`${sampling}\` is deprecated for this model.`);
  }

  const config = body.output_config;
  if (config) {
    const extra = Object.keys(config).find((field) => field !== "effort" && field !== "format");
    if (extra) return bad(`output_config.${extra}: Extra inputs are not permitted`);
    if (config.effort !== undefined) {
      if (!["low", "medium", "high", "xhigh", "max"].includes(config.effort)) return bad("output_config.effort: invalid");
      if (body.model.startsWith("claude-haiku-4-5")) return bad("This model does not support the effort parameter.");
    }
    if (config.format) {
      const keys = Object.keys(config.format).sort().join();
      if (keys !== "schema,type" || config.format.type !== "json_schema") return bad("output_config.format: invalid");
      const problem = schemaProblem(config.format.schema);
      if (problem) return bad(`output_config.format.schema: ${problem}`);
    }
  }
  return null;
};

/* Answers built from the request -------------------------------------------- */

const unescapeXml = (value: string): string =>
  value.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

const tag = (prompt: string, name: string): string =>
  unescapeXml(prompt.match(new RegExp(`<${name}(?: [^>]*)?>([^<]*)</${name}>`))?.[1] ?? "");

export const quoteAnswer = (prompt: string): object => {
  const lines = [...prompt.matchAll(/<line label="([^"]*)" amount="([^"]*)"/g)].map(
    ([, label, amount]) => `${unescapeXml(label)}: $${amount}`,
  );
  const total = prompt.match(/<total currency="USD">([^<]*)<\/total>/)?.[1];
  const flight = tag(prompt, "flight_number");
  const required = [...prompt.matchAll(/include exactly: "([^"]*)"/gi)].map((match) => match[1]);
  const vehicle = prompt.match(/For the vehicle write exactly "([^"]*)"/)?.[1] ?? `Vehicle: ${tag(prompt, "vehicle_class")}`;
  return {
    subject: prompt.match(/The subject is exactly: (.*)/)?.[1].trim(),
    body: [
      `Dear ${tag(prompt, "passenger_name")},`,
      prompt.match(/Include these words exactly, in the opening paragraph: "([^"]*)"/)?.[1],
      [
        tag(prompt, "pickup_datetime"),
        `Pickup: ${tag(prompt, "pickup")}`,
        `Destination: ${tag(prompt, "dropoff")}`,
        vehicle,
        `Passengers: ${tag(prompt, "passengers")}`,
        ...(flight && flight !== "not provided" ? [`Flight: ${flight}`] : []),
      ].join("\n"),
      ...(total ? [[...lines, `Total: ${total}`].join("\n")] : []),
      ...required,
      "Respectfully,\nReservations",
    ].join("\n\n"),
    internal_note: "Sandbox answer built from the request.",
    risk_flags: [],
  };
};

const reminderAnswer = (prompt: string): object => {
  const company = tag(prompt, "corporate_name");
  const invoice = tag(prompt, "invoice_number");
  const balance = tag(prompt, "balance_due");
  const days = Number(tag(prompt, "days_past_due"));
  const payment = prompt.match(/Include this line exactly, on its own: ([\s\S]*?)\n\s*Never invent/)?.[1];
  return {
    subject: `Outstanding Balance: Invoice ${invoice}`,
    body: [
      `Dear Accounts Payable, ${company},`,
      `We value working with ${company}.`,
      `Invoice ${invoice} for ${balance} is ${days} days past due.`,
      "Kindly arrange remittance and advise us of the date.",
      payment,
      "Respectfully,\nAccounts Receivable",
    ].join("\n\n"),
    escalation_level: days <= 45 ? "courtesy" : days <= 75 ? "firm" : "final",
    recommended_actions: ["Confirm the invoice was received"],
    internal_note: "Sandbox answer built from the request.",
  };
};

const auditAnswer = (prompt: string): object => {
  const figure = (name: string) => Number(tag(prompt, name) || 0);
  const incidents = [...prompt.matchAll(/<shift driver="([^"]*)"[^>]*>([^<]*)<\/shift>/g)].filter(
    ([, , flags]) => flags !== "no incident flags",
  );
  return {
    tone: { score: 4.5, grade: "Good", rationale: "Sandbox answer: message wording was not reviewed." },
    response_time: {
      grade: "4 stars",
      average_seconds: figure("average_response_seconds"),
      rationale: "Taken from the computed average response time.",
    },
    anomalies: incidents.slice(0, 12).map(([, driver, flags]) => ({
      severity: "elevated",
      category: "Chauffeur incident",
      detail: `${unescapeXml(driver)}: ${unescapeXml(flags)}`,
      recommended_action: "Confirm the incident report is filed.",
    })),
    kpis: {
      total_trips: figure("total_trips"),
      revenue_estimate: figure("revenue_estimate"),
      inquiries: figure("inquiries"),
      drafts_created: figure("drafts_created"),
    },
    executive_summary: "Sandbox audit built from the computed figures. No model read the messages in this window.",
    recommendations: [],
    overall_score: 4.5,
  };
};

/** The smallest value that satisfies a schema, for requests none of the above recognizes. */
const fromSchema = (schema: unknown): unknown => {
  const node = (schema ?? {}) as { type?: string; properties?: Record<string, unknown>; enum?: unknown[] };
  if (node.enum) return node.enum[0];
  if (node.type === "object") {
    return Object.fromEntries(Object.entries(node.properties ?? {}).map(([key, value]) => [key, fromSchema(value)]));
  }
  if (node.type === "array") return [];
  if (node.type === "number" || node.type === "integer") return 1;
  if (node.type === "boolean") return true;
  return "Sandbox answer built from the request.";
};

const builtAnswer: Reply = (response, request) => {
  const prompt = request.messages.at(-1)!.content;
  const answer = prompt.includes("<trip>")
    ? quoteAnswer(prompt)
    : prompt.includes("<receivable>")
      ? reminderAnswer(prompt)
      : prompt.includes("<computed_kpis")
        ? auditAnswer(prompt)
        : fromSchema(request.output_config?.format?.schema);
  textReply(JSON.stringify(answer))(response, request);
};

/* Bridge -------------------------------------------------------------------- */

const bridge = (dir: string, timeoutMs: number): Reply => {
  // A request whose answer has not arrived, so that a retry waits on the same folder.
  const waiting = new Map<string, string>();
  let last = 0;

  const open = (request: MessagesRequest): string => {
    mkdirSync(dir, { recursive: true });
    for (;;) {
      const folder = join(dir, String((last += 1)));
      try {
        mkdirSync(folder);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST") continue;
        throw error;
      }
      const { system, messages, model, ...parameters } = request;
      const file = join(folder, "request.json");
      // Renamed into place so that a watcher never reads half a file.
      writeFileSync(`${file}.tmp`, JSON.stringify({ system, prompt: messages.at(-1)!.content, model, parameters }, null, 2));
      renameSync(`${file}.tmp`, file);
      return folder;
    }
  };

  return (response, request) => {
    const key = JSON.stringify(request);
    const folder = waiting.get(key) ?? open(request);
    waiting.set(key, folder);
    const answer = join(folder, "answer.txt");
    const deadline = Date.now() + timeoutMs;
    let previous = "";
    const timer = setInterval(() => {
      // Read twice alike: the writer may still be writing.
      const text = existsSync(answer) ? readFileSync(answer, "utf8") : "";
      if (text.trim() && text === previous) {
        clearInterval(timer);
        waiting.delete(key);
        textReply(text.trim())(response, request);
        return;
      }
      previous = text;
      if (Date.now() > deadline) {
        clearInterval(timer);
        errorReply(529, "overloaded_error", `No answer.txt appeared in ${folder}`)(response, request);
      }
    }, 100);
    response.on("close", () => clearInterval(timer));
  };
};

/* Server -------------------------------------------------------------------- */

export async function startAnthropicStandin(options: StandinOptions = {}) {
  const apiKey = options.apiKey ?? "sk-ant-sandbox";
  const dir = options.dir ?? process.env.SANDBOX_CLAUDE_DIR;
  const timeoutMs = options.answerTimeoutMs ?? Number(process.env.SANDBOX_CLAUDE_TIMEOUT_MS || 120_000);
  const answer = dir ? bridge(resolve(dir), timeoutMs) : builtAnswer;
  const queued: Reply[] = [];
  const requests: MessagesRequest[] = [];
  /** Why requests were refused as the API would refuse them. */
  const rejected: string[] = [];
  const log: LogEntry[] = [];

  const server = createServer((incoming, response) => {
    let raw = "";
    incoming.setEncoding("utf8");
    incoming.on("data", (chunk) => (raw += chunk));
    incoming.on("end", () => {
      let body: MessagesRequest;
      try {
        body = JSON.parse(raw) as MessagesRequest;
      } catch {
        rejected.push("The request body is not valid JSON.");
        return errorReply(400, "invalid_request_error", rejected.at(-1)!)(response, {} as MessagesRequest);
      }
      requests.push(body);
      log.push({ at: new Date().toISOString(), request: body, status: 0, response: null });
      entries.set(response, log.at(-1)!);
      const problem = validate(incoming, body, apiKey);
      if (problem) {
        rejected.push(problem[2]);
        return errorReply(...problem)(response, body);
      }
      (queued.shift() ?? answer)(response, body);
    });
  });
  await new Promise<void>((done, failed) => {
    server.once("error", failed);
    server.listen(options.port ?? 0, "127.0.0.1", done);
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    url,
    /** Spread into the app's environment. */
    env: {
      ANTHROPIC_BASE_URL: url,
      ANTHROPIC_API_KEY: apiKey,
      ANTHROPIC_AUTH_TOKEN: "",
      // The app must wait longer than the bridge does.
      ...(dir ? { CLAUDE_TIMEOUT_MS: process.env.CLAUDE_TIMEOUT_MS || String(timeoutMs + 10_000) } : {}),
    },
    requests,
    log,
    rejected,
    /** Answer the next requests with these, one each, in order. */
    reply: (...replies: Reply[]): void => void queued.push(...replies),
    /** Make the next `times` requests fail this way. */
    fault: (kind: Fault, times = 1): void => void queued.push(...Array<Reply>(times).fill(FAULTS[kind])),
    /** Switch faults off, keeping what has arrived. */
    clearFaults: (): void => void (queued.length = 0),
    /** Forget queued replies and recorded requests. */
    reset: (): void => {
      queued.length = 0;
      requests.length = 0;
      log.length = 0;
      rejected.length = 0;
    },
    stop: async (): Promise<void> => {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    },
  };
}
