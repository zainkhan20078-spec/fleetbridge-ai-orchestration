import { errorReply, messageReply, type Reply, textReply } from "./replies";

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

export const FAULTS: Record<Fault, Reply> = {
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
