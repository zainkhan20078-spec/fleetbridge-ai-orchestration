/**
 * A local stand-in for POST /v1/messages, shared by the tests and `npm run sandbox`. It follows the
 * published API: https://platform.claude.com/docs/en/api/messages/create, /api/errors,
 * /api/versioning and /about-claude/model-deprecations.
 *
 * Without SANDBOX_CLAUDE_DIR it builds a valid answer from the request; with it, see bridge.ts.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { builtAnswer } from "./answers";
import { bridge } from "./bridge";
import { type Fault, FAULTS } from "./faults";
import { entries, errorReply, type LogEntry, type MessagesRequest, type Reply } from "./replies";
import { validate } from "./validate";

export type StandinOptions = {
  port?: number;
  apiKey?: string;
  /** Bridge directory; defaults to SANDBOX_CLAUDE_DIR. */
  dir?: string;
  /** How long the bridge waits; defaults to SANDBOX_CLAUDE_TIMEOUT_MS or two minutes. */
  answerTimeoutMs?: number;
};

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
