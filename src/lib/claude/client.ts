import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { inspectError, rejection } from "@/lib/claude/errors";
import { ANTHROPIC_CONFIG, DEFAULT_CLAUDE_MAX_TOKENS } from "@/lib/config";

type ClaudeMode = "live" | "simulated" | "degraded";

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
      // Retries are done here, so that each run records how many it took.
      maxRetries: 0,
    });
  }
  return client;
};

/** Answer size when a workflow does not say. */
const DEFAULT_ANSWER_TOKENS = 2000;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Thinking counts toward max_tokens, so each workflow's answer size needs room beside it. */
const THINKING_HEADROOM = 8000;

/** Above this the SDK expects a streamed request. */
const MAX_UNSTREAMED_TOKENS = 21_000;

/** These reject `effort`: https://platform.claude.com/docs/en/build-with-claude/effort */
const supportsEffort = (model: string): boolean => !/claude-(haiku|sonnet)-4-5/.test(model);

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
    // The SDK's types do not have stop_details yet.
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

/** Retries transient failures. `completion` is null if every attempt fails. */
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

const TEMPLATE_USED = "The built-in template was used instead.";

/** Tolerates code fences and prose around the object. */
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

/** `fallback` writes the answer when Claude is not configured, fails or is turned down; `meta.mode` says which. */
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
