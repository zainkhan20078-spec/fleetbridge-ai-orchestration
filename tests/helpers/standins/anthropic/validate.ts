/** Rejects what the API would reject. */
import type { IncomingMessage } from "node:http";
import type { MessagesRequest } from "./replies";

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
export const validate = (request: IncomingMessage, body: MessagesRequest, key: string): [number, string, string] | null => {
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
