/**
 * Anthropic Claude orchestration client.
 *
 * Production behaviours implemented here:
 *  - Strict per-request timeout (no unbounded LLM calls holding a webhook open).
 *  - Exponential backoff with full jitter on 429 / 408 / 409 / 5xx / connection
 *    errors, honouring `retry-after` when the API supplies it.
 *  - No retries on non-retryable 4xx (bad request, auth, permission).
 *  - Structured outputs; a refused or cut-off answer is never used.
 *  - Every failure is recorded in words that tell the operator what to do.
 *  - Token accounting captured for every run so cost is auditable per workflow.
 *  - Graceful degradation: validated deterministic fallback if the API is
 *    unavailable, so the business pipeline never stalls on a vendor outage.
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { ANTHROPIC_CONFIG, DEFAULT_CLAUDE_MAX_TOKENS, DEFAULT_CLAUDE_MODEL } from "@/lib/config";

export type ClaudeMode = "live" | "simulated" | "degraded";

export type ClaudeMeta = {
  mode: ClaudeMode;
  model: string;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  retries: number;
  error: string | null;
  /** The call itself failed, as opposed to an answer that was turned down. */
  unreachable?: boolean;
};

export type ClaudeJsonResult<T> = { data: T; meta: ClaudeMeta };

export const isClaudeConfigured = (): boolean => Boolean(ANTHROPIC_CONFIG.apiKey);

let client: Anthropic | null = null;

const getClient = (): Anthropic => {
  if (!ANTHROPIC_CONFIG.apiKey) throw new Error("ANTHROPIC_API_KEY is not configured");
  if (!client) {
    client = new Anthropic({
      apiKey: ANTHROPIC_CONFIG.apiKey,
      timeout: ANTHROPIC_CONFIG.timeoutMs,
      // The SDK's built-in retry is disabled: orchestration owns backoff so the
      // retry count, delay and outcome are recorded per workflow run.
      maxRetries: 0,
    });
  }
  return client;
};

/** Answer size when a workflow does not say. */
const DEFAULT_ANSWER_TOKENS = 2000;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const RETRYABLE_STATUS = new Set([408, 409, 429, 500, 502, 503, 504, 529]);

/** Thinking counts toward max_tokens, so each workflow's answer size needs room beside it. */
const THINKING_HEADROOM = 8000;
/** Above this the SDK expects a streamed request. */
const MAX_UNSTREAMED_TOKENS = 21_000;

/** These reject `effort`: https://platform.claude.com/docs/en/build-with-claude/effort */
const supportsEffort = (model: string): boolean => !/claude-(haiku|sonnet)-4-5/.test(model);

type ErrorDetails = {
  status: number | null;
  retryAfterMs: number | null;
  message: string;
  retryable: boolean;
  /** For the operator: what happened and what to do. */
  advice: string;
};

/** Seconds or an HTTP date. */
const parseRetryAfter = (raw: string | null): number | null => {
  if (!raw) return null;
  const ms = /^\d+(\.\d+)?$/.test(raw.trim()) ? Number(raw) * 1000 : Date.parse(raw) - Date.now();
  return Number.isFinite(ms) && ms > 0 ? ms : null;
};

/** The API's own sentence, from the body of an error response. */
const apiReason = (body: unknown, otherwise: string): string =>
  (body as { error?: { message?: string } } | undefined)?.error?.message ?? otherwise;

const advise = (status: number | null, reason: string, spendCapped: boolean, retryAfterMs: number | null): string => {
  if (/credit balance/i.test(reason) || status === 402) {
    return "The Anthropic account cannot be billed or is out of credit. Add credit or fix payment in the Claude Console.";
  }
  if (spendCapped || /usage limits/i.test(reason)) {
    return `The Anthropic spend cap is reached. Raise the spend limit in the Claude Console or wait for it to reset. (${reason})`;
  }
  switch (status) {
    case 401:
      return "Claude refused the API key (401). Check ANTHROPIC_API_KEY, then restart the app.";
    case 403:
      return `The API key is not allowed to make this request (403). Check the key's workspace and permissions in the Claude Console. (${reason})`;
    case 404:
      return ANTHROPIC_CONFIG.model === DEFAULT_CLAUDE_MODEL
        ? `Claude does not offer the model "${ANTHROPIC_CONFIG.model}" (404). It may have been retired. Choose a current one from https://platform.claude.com/docs/en/about-claude/model-deprecations, set ANTHROPIC_MODEL to it, then restart the app.`
        : `Claude does not offer the model "${ANTHROPIC_CONFIG.model}" (404). It may be retired or misspelled. Set ANTHROPIC_MODEL=${DEFAULT_CLAUDE_MODEL} or remove the line, then restart the app.`;
    case 429:
      return retryAfterMs !== null && retryAfterMs > ANTHROPIC_CONFIG.maxBackoffMs
        ? `Claude's rate limit is reached (429). Wait ${Math.ceil(retryAfterMs / 1000)} seconds, then run this again.`
        : "Claude's rate limit is reached (429). Wait a minute, then run this again. If it keeps happening, ask for a higher limit in the Claude Console.";
    case 529:
      return "Claude is overloaded (529). Nothing needs changing: try again in a few minutes.";
    default:
      return status !== null && status >= 500
        ? `Claude had a server error (${status}). Try again in a few minutes.`
        : `Claude rejected the request (${status}): ${reason} Check ANTHROPIC_MODEL and the CLAUDE_ settings.`;
  }
};

const inspectError = (error: unknown): ErrorDetails => {
  const candidate = (typeof error === "object" && error !== null ? error : {}) as {
    status?: unknown;
    message?: unknown;
    headers?: unknown;
    error?: unknown;
  };
  const message = typeof candidate.message === "string" ? candidate.message : String(error);
  const status = typeof candidate.status === "number" ? candidate.status : null;

  if (status === null) {
    // A timeout is a kind of connection error, so it is tested first.
    if (error instanceof Anthropic.APIConnectionTimeoutError) {
      const advice = `Claude did not answer within ${ANTHROPIC_CONFIG.timeoutMs / 1000} seconds. Try again; if it keeps happening, raise CLAUDE_TIMEOUT_MS.`;
      return { status, retryAfterMs: null, message, retryable: true, advice };
    }
    const connection = error instanceof Anthropic.APIConnectionError;
    const advice = connection
      ? "Could not reach the Claude API. Check this server's internet connection, proxy and firewall, then try again."
      : `The call to Claude failed: ${message}`;
    return { status, retryAfterMs: null, message, retryable: connection, advice };
  }

  // The SDK supplies a fetch Headers instance, which cannot be indexed.
  const headers = candidate.headers instanceof Headers ? candidate.headers : null;
  const retryAfterMs = parseRetryAfter(headers?.get("retry-after") ?? null);
  const body = candidate.error as { error?: { details?: { error_code?: string } } } | undefined;
  const spendCapped = body?.error?.details?.error_code === "enforced_spend_limit_reached";
  const shouldRetry = headers?.get("x-should-retry");
  // Retrying before retry-after has passed fails again, so a long wait ends the attempt.
  const retryable =
    !spendCapped &&
    (retryAfterMs ?? 0) <= ANTHROPIC_CONFIG.maxBackoffMs &&
    (shouldRetry === "true" || (shouldRetry !== "false" && RETRYABLE_STATUS.has(status)));
  return { status, retryAfterMs, message, retryable, advice: advise(status, apiReason(candidate.error, message), spendCapped, retryAfterMs) };
};

/** Exponential backoff with full jitter, capped. */
const backoffDelay = (attempt: number, retryAfterMs: number | null): number => {
  if (retryAfterMs !== null) return retryAfterMs;
  return Math.random() * Math.min(ANTHROPIC_CONFIG.baseBackoffMs * 2 ** attempt, ANTHROPIC_CONFIG.maxBackoffMs);
};

type RawCompletion = {
  text: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  stopReason: string | null;
  refusalCategory: string | null;
  maxTokens: number;
};

/** Single attempt at a Claude completion with strict timeout from client config. */
async function callClaude(system: string, prompt: string, answerTokens: number, schema: z.ZodType): Promise<RawCompletion> {
  const anthropic = getClient();
  const model = ANTHROPIC_CONFIG.model;
  const maxTokens = Math.max(256, Math.min(answerTokens + THINKING_HEADROOM, ANTHROPIC_CONFIG.maxTokens, MAX_UNSTREAMED_TOKENS));
  const { type, schema: jsonSchema } = zodOutputFormat(schema);
  // No temperature: current models answer a sampling parameter with a 400.
  const message = await anthropic.messages.create({
    model,
    max_tokens: maxTokens,
    system,
    messages: [{ role: "user", content: prompt }],
    output_config: { format: { type, schema: jsonSchema }, ...(supportsEffort(model) ? { effort: "low" as const } : {}) },
  });

  if (!Array.isArray(message.content)) {
    throw new Error("the reply was not a Claude message. Check ANTHROPIC_BASE_URL and any proxy.");
  }
  return {
    text: message.content
      .filter((block): block is Anthropic.TextBlock => block.type === "text")
      .map((block) => block.text)
      .join("\n")
      .trim(),
    model: message.model ?? model,
    inputTokens: message.usage?.input_tokens ?? 0,
    outputTokens: message.usage?.output_tokens ?? 0,
    stopReason: message.stop_reason ?? null,
    refusalCategory: (message as { stop_details?: { category?: string | null } | null }).stop_details?.category ?? null,
    maxTokens,
  };
}

/** Why an answer cannot be used, or null. https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons */
const unusable = (completion: RawCompletion): string | null => {
  switch (completion.stopReason) {
    case "refusal":
      return `Claude declined to write this (safety refusal${completion.refusalCategory ? `: ${completion.refusalCategory}` : ""}). Check the text that came with the event for anything unusual.`;
    case "max_tokens":
      return `Claude's answer was cut off at the limit of ${completion.maxTokens} tokens. Raise CLAUDE_MAX_TOKENS (the default is ${DEFAULT_CLAUDE_MAX_TOKENS}).`;
    case "model_context_window_exceeded":
      return "Claude's answer was cut off because the request is too large for the model. Shorten the knowledge documents.";
    case "schema_enforcement_failed":
      return "Claude could not answer in the required format. Run this again.";
    case null:
    case "end_turn":
    case "stop_sequence":
      return completion.text ? null : "Claude returned an empty answer. Run this again.";
    default:
      return `Claude stopped before finishing (${completion.stopReason}). Run this again.`;
  }
};

/** Call Claude, retrying transient failures; returns `null` if all attempts fail. */
async function completeWithRetry(
  system: string,
  prompt: string,
  answerTokens: number,
  schema: z.ZodType,
): Promise<{ completion: RawCompletion | null; retries: number; latencyMs: number; error: string | null }> {
  const startedAt = Date.now();
  for (let attempt = 0; ; attempt += 1) {
    const isLastAttempt = attempt >= ANTHROPIC_CONFIG.maxRetries;
    try {
      const completion = await callClaude(system, prompt, answerTokens, schema);
      // A rare mismatch that the same request can get right the next time.
      if (completion.stopReason === "schema_enforcement_failed" && !isLastAttempt) continue;
      return { completion, retries: attempt, latencyMs: Date.now() - startedAt, error: null };
    } catch (error) {
      const details = inspectError(error);
      if (!details.retryable || isLastAttempt) {
        console.error(`[claude] ${details.advice}`, { attempt, status: details.status, message: details.message });
        return { completion: null, retries: attempt, latencyMs: Date.now() - startedAt, error: details.advice };
      }
      const delay = backoffDelay(attempt, details.retryAfterMs);
      console.warn("[claude] retrying after transient failure", {
        attempt: attempt + 1,
        status: details.status,
        delayMs: Math.round(delay),
      });
      await sleep(delay);
    }
  }
}

/** The reason a reply failed parsing or validation, without the validator's JSON. */
const rejection = (error: unknown): string => {
  if (error instanceof z.ZodError) {
    return `Claude's draft failed a check: ${error.issues
      .map((issue) => (issue.code === "custom" ? issue.message : `${issue.path.join(".")}: ${issue.message}`))
      .join(" ")}`;
  }
  return `Claude's reply was not valid JSON (${error instanceof Error ? error.message : "unreadable"}). Run this again.`;
};

const TEMPLATE_USED = "The built-in template was used instead.";

/** Extract a JSON object from a model response, tolerating fences and prose. */
export function extractJson(text: string): unknown {
  const parseObject = (source: string): unknown => {
    const start = source.indexOf("{");
    const end = source.lastIndexOf("}");
    if (start === -1 || end <= start) throw new Error("No JSON object found in model response");
    return JSON.parse(source.slice(start, end + 1));
  };
  // Whole text first: backticks inside a string value are not a fence.
  try {
    return parseObject(text);
  } catch (error) {
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (!fenced) throw error;
    return parseObject(fenced[1]);
  }
}

/**
 * Run a structured Claude task.
 *
 * @param fallback deterministic composer used when Claude is unavailable or the
 *                 response fails schema validation. It is never skipped silently:
 *                 the resulting mode is `simulated` or `degraded`.
 */
export async function runClaudeJson<T>(options: {
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
  fallback: () => T;
  maxTokens?: number;
}): Promise<ClaudeJsonResult<T>> {
  const { system, prompt, schema, fallback } = options;

  if (!isClaudeConfigured()) {
    return {
      data: fallback(),
      meta: {
        mode: "simulated",
        model: "deterministic-composer",
        latencyMs: 0,
        inputTokens: 0,
        outputTokens: 0,
        retries: 0,
        error: "ANTHROPIC_API_KEY not configured; deterministic composer used.",
      },
    };
  }

  const result = await completeWithRetry(
    system,
    prompt,
    options.maxTokens ?? DEFAULT_ANSWER_TOKENS,
    schema,
  );
  const { completion } = result;

  const degraded = (reason: string): ClaudeJsonResult<T> => ({
    data: fallback(),
    meta: {
      mode: "degraded",
      model: completion?.model ?? ANTHROPIC_CONFIG.model,
      latencyMs: result.latencyMs,
      inputTokens: completion?.inputTokens ?? 0,
      outputTokens: completion?.outputTokens ?? 0,
      retries: result.retries,
      error: `${reason} ${TEMPLATE_USED}`,
      unreachable: !completion,
    },
  });

  if (!completion) return degraded(result.error ?? "The call to Claude failed.");

  const stopped = unusable(completion);
  if (stopped) {
    console.error(`[claude] ${stopped}`, { stopReason: completion.stopReason });
    return degraded(stopped);
  }

  try {
    const parsed = schema.parse(extractJson(completion.text));
    return {
      data: parsed,
      meta: {
        mode: "live",
        model: completion.model,
        latencyMs: result.latencyMs,
        inputTokens: completion.inputTokens,
        outputTokens: completion.outputTokens,
        retries: result.retries,
        error: null,
      },
    };
  } catch (error) {
    const reason = rejection(error);
    console.error(`[claude] ${reason}`);
    return degraded(reason);
  }
}
