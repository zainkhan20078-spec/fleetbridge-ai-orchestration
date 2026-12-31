import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { ANTHROPIC_CONFIG, DEFAULT_CLAUDE_MODEL } from "@/lib/config";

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

export const inspectError = (error: unknown): ErrorDetails => {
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

const RETRYABLE_STATUS = new Set([408, 409, 429, 500, 502, 503, 504, 529]);

/** The reason a reply failed parsing or validation, without the validator's JSON. */
export const rejection = (error: unknown): string => {
  if (error instanceof z.ZodError) {
    return `Claude's draft failed a check: ${error.issues
      .map((issue) => (issue.code === "custom" ? issue.message : `${issue.path.join(".")}: ${issue.message}`))
      .join(" ")}`;
  }
  return `Claude's reply was not valid JSON (${error instanceof Error ? error.message : "unreadable"}). Run this again.`;
};
