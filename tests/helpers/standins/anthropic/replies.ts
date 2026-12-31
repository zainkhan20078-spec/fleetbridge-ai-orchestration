/** The API's request and reply shapes, and ways to answer. */
import type { ServerResponse } from "node:http";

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

/** One call, for the sandbox page. A dropped or unanswered request keeps status 0 and no response. */
export type LogEntry = { at: string; request: MessagesRequest; status: number; response: unknown };

export const entries = new WeakMap<ServerResponse, LogEntry>();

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
