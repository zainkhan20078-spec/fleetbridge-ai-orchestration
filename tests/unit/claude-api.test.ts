/**
 * The real client and SDK against the local stand-in for POST /v1/messages,
 * which rejects what the API would reject.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { arDraftSchema, dispatchAuditSchema, emailDraftSchema, paymentLine } from "@/lib/claude/prompts";
import { errorReply, messageReply, startAnthropicStandin, textReply, type Reply } from "../helpers/standins/anthropic";

// The prompt builders import pricing, which imports the database client.
vi.mock("@/db", () => ({ db: {} }));

const KEY = "sk-ant-test-stand-in";
let standin: Awaited<ReturnType<typeof startAnthropicStandin>>;

const apiError = errorReply;
const message = messageReply;
const text = textReply;
/** The last reply repeats, so that retries get it too. */
const script = (...replies: Reply[]) => {
  standin.reset();
  standin.reply(...replies, ...Array<Reply>(5).fill(replies.at(-1)!));
};

beforeAll(async () => {
  standin = await startAnthropicStandin({ apiKey: KEY, dir: "" });
});
afterAll(() => standin.stop());

beforeEach(() => {
  script(text('{"a":1}'));
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const load = async (env: Record<string, string> = {}) => {
  const all = {
    ANTHROPIC_API_KEY: KEY,
    ANTHROPIC_AUTH_TOKEN: "",
    ANTHROPIC_BASE_URL: standin.url,
    ANTHROPIC_MODEL: "",
    CLAUDE_MAX_TOKENS: "",
    CLAUDE_TIMEOUT_MS: "",
    CLAUDE_MAX_RETRIES: "1",
    CLAUDE_BASE_BACKOFF_MS: "1",
    CLAUDE_MAX_BACKOFF_MS: "",
    ...env,
  };
  for (const [key, value] of Object.entries(all)) vi.stubEnv(key, value);
  vi.resetModules();
  return import("@/lib/claude/client");
};

const task = { system: "s", prompt: "p", schema: z.object({ a: z.number() }), fallback: () => ({ a: 0 }) };

const run = async (env?: Record<string, string>) => (await load(env)).runClaudeJson({ ...task, maxTokens: 1800 });

const expectFallback = (result: Awaited<ReturnType<typeof run>>, plainWords: RegExp) => {
  expect(result.data).toEqual({ a: 0 });
  expect(result.meta.mode).toBe("degraded");
  expect(result.meta.error).toMatch(plainWords);
  expect(result.meta.error).toContain("template was used");
  expect(result.meta.error).not.toContain(KEY);
};

describe("the request", () => {
  it("has no temperature option, since current models reject it", async () => {
    const client = await load();
    // @ts-expect-error: removed
    await client.runClaudeJson({ ...task, temperature: 0.2 });
    expect(standin.requests[0].temperature).toBeUndefined();
  });

  it("is accepted with the default model and settings", async () => {
    const result = await run();
    expect(standin.rejected).toEqual([]);
    expect(result.data).toEqual({ a: 1 });
    expect(result.meta).toMatchObject({ mode: "live", model: "claude-sonnet-5-6", error: null });
    expect(result.meta.inputTokens).toBeGreaterThan(0);
    expect(result.meta.outputTokens).toBeGreaterThan(0);
    const [body] = standin.requests;
    expect(body).toMatchObject({ system: "s", messages: [{ role: "user", content: "p" }] });
    expect(body.temperature).toBeUndefined();
    expect(body.output_config).toMatchObject({ effort: "low", format: { type: "json_schema" } });
    // Thinking counts toward max_tokens, so the answer needs room beside it.
    expect(body.max_tokens).toBeGreaterThanOrEqual(1800 + 4000);
  });

  it.each([
    ["letter", emailDraftSchema],
    ["reminder", arDraftSchema({ corporateName: "A", billingContactEmail: "a@b.c", invoiceNumber: "1", balanceDue: 1, daysPastDue: 31, dueDate: null })],
    ["audit", dispatchAuditSchema],
  ])("sends an acceptable output schema for the %s", async (_name, schema) => {
    const client = await load();
    await client.runClaudeJson({ ...task, schema: schema as z.ZodType<unknown>, fallback: () => null });
    expect(standin.rejected).toEqual([]);
    expect(standin.requests[0].output_config?.format).toBeDefined();
  });

  it("leaves effort out for a model that does not take it", async () => {
    const result = await run({ ANTHROPIC_MODEL: "claude-haiku-4-5" });
    expect(standin.rejected).toEqual([]);
    expect(result.meta.mode).toBe("live");
  });
});

describe("errors tell the owner what to do", () => {
  it("401: check the key", async () => {
    expectFallback(await run({ ANTHROPIC_API_KEY: "sk-ant-wrong" }), /refused the API key.*ANTHROPIC_API_KEY/);
    expect(standin.requests).toHaveLength(1);
  });

  it("400: shows the API's reason and does not retry", async () => {
    script(apiError(400, "invalid_request_error", "messages: something is off"));
    expectFallback(await run(), /rejected the request.*messages: something is off/);
    expect(standin.requests).toHaveLength(1);
  });

  it("400 for an empty credit balance: add credits", async () => {
    script(apiError(400, "invalid_request_error", "Your credit balance is too low to access the Anthropic API."));
    expectFallback(await run(), /credit.*Claude Console/i);
  });

  it("404: the model is unknown, set ANTHROPIC_MODEL", async () => {
    expectFallback(await run({ ANTHROPIC_MODEL: "claude-sonnet-4-5" }), /claude-sonnet-4-5.*retired.*ANTHROPIC_MODEL.*claude-sonnet-5-6/);
    expect(standin.requests).toHaveLength(1);
  });

  it("404 on the default model: points to the retirement list, not to the same model", async () => {
    script(apiError(404, "not_found_error", "model: claude-sonnet-5-6"));
    const { meta } = await run();
    expect(meta.error).toContain("retired");
    expect(meta.error).toContain("https://platform.claude.com/docs/en/about-claude/model-deprecations");
    expect(meta.error).not.toContain("ANTHROPIC_MODEL=claude-sonnet-5-6");
  });

  it("429: waits for retry-after, then succeeds", async () => {
    script(apiError(429, "rate_limit_error", "slow down", { "retry-after": "1" }), text('{"a":1}'));
    const started = Date.now();
    const result = await run();
    expect(result.meta).toMatchObject({ mode: "live", retries: 1 });
    expect(Date.now() - started).toBeGreaterThanOrEqual(950);
  });

  it("429: says it is a rate limit once retries are spent", async () => {
    script(apiError(429, "rate_limit_error", "slow down"));
    expectFallback(await run(), /rate limit.*wait/i);
    expect(standin.requests).toHaveLength(2);
  });

  it("429: does not retry sooner than retry-after allows", async () => {
    script(apiError(429, "rate_limit_error", "slow down", { "retry-after": "120" }));
    expectFallback(await run(), /rate limit.*120 seconds/i);
    expect(standin.requests).toHaveLength(1);
  });

  it("429 at the spend cap: does not retry, raise the limit", async () => {
    script(apiError(429, "rate_limit_error", "You have reached your API usage limits", {}, { error_code: "enforced_spend_limit_reached" }));
    expectFallback(await run(), /spend cap.*Claude Console/i);
    expect(standin.requests).toHaveLength(1);
  });

  it.each([
    [529, "overloaded_error", /overloaded.*try again/i],
    [500, "api_error", /server error.*try again/i],
  ])("%s: retries, then says to try again", async (status, type, words) => {
    script(apiError(status, type, "Overloaded"));
    expectFallback(await run(), words);
    expect(standin.requests).toHaveLength(2);
  });

  it("obeys x-should-retry: false", async () => {
    script(apiError(500, "api_error", "no", { "x-should-retry": "false" }));
    await run();
    expect(standin.requests).toHaveLength(1);
  });

  it("timeout: names CLAUDE_TIMEOUT_MS", async () => {
    script(() => {});
    expectFallback(await run({ CLAUDE_TIMEOUT_MS: "150" }), /did not answer.*CLAUDE_TIMEOUT_MS/);
    expect(standin.requests).toHaveLength(2);
  });

  it("dropped connection: check the network", async () => {
    script((response) => response.socket!.destroy());
    expectFallback(await run(), /could not reach.*internet/i);
    expect(standin.requests).toHaveLength(2);
  });
});

describe("answers that must not become a letter", () => {
  it("refusal", async () => {
    script(message([], "refusal", { stop_details: { type: "refusal", category: "general_harms", explanation: null } }));
    expectFallback(await run(), /declined.*general_harms/);
    expect(standin.requests).toHaveLength(1);
  });

  it("a refusal that carries valid JSON", async () => {
    script(text('{"a":1}', "refusal"));
    expectFallback(await run(), /declined/);
  });

  it("cut off at max_tokens, even with valid JSON", async () => {
    script(text('{"a":1}', "max_tokens"));
    const result = await run();
    expectFallback(result, /cut off.*CLAUDE_MAX_TOKENS/);
    // The tokens were billed, so they are recorded.
    expect(result.meta.outputTokens).toBeGreaterThan(0);
  });

  it("thinking used the whole budget: no retry", async () => {
    script(message([{ type: "thinking", thinking: "", signature: "sig" }], "max_tokens"));
    expectFallback(await run(), /cut off/);
    expect(standin.requests).toHaveLength(1);
  });

  it("context window exceeded", async () => {
    script(text('{"a":1}', "model_context_window_exceeded"));
    expectFallback(await run(), /cut off/);
  });

  it("schema_enforcement_failed is retried", async () => {
    script(text("{", "schema_enforcement_failed"), text('{"a":1}'));
    expect((await run()).meta).toMatchObject({ mode: "live", retries: 1 });
  });

  it("schema_enforcement_failed every time", async () => {
    script(text("{", "schema_enforcement_failed"));
    expectFallback(await run(), /required format/);
    expect(standin.requests).toHaveLength(2);
  });

  it.each([
    ["fenced JSON", '```json\n{"a":1}\n```'],
    ["prose around JSON", 'Here is the draft. {"a":1} Kind regards.'],
  ])("reads %s", async (_name, value) => {
    script(text(value));
    expect((await run()).data).toEqual({ a: 1 });
  });

  it("invalid JSON", async () => {
    script(text('{"a":'));
    expectFallback(await run(), /not valid JSON/);
  });

  it("wrong amounts in a letter", async () => {
    const input = { corporateName: "Acme", billingContactEmail: "ap@acme.test", invoiceNumber: "INV-1", balanceDue: 500, daysPastDue: 31, dueDate: null };
    script(text(JSON.stringify({ subject: "Invoice INV-1", body: `The balance of $550.00 is past due.\n${paymentLine(input)}`, escalation_level: "courtesy" })),
    );
    const client = await load();
    const result = await client.runClaudeJson({ ...task, schema: arDraftSchema(input) as z.ZodType<unknown>, fallback: () => "template" });
    expect(result.data).toBe("template");
    expect(result.meta.error).toMatch(/amount that was not supplied/);
    expect(result.meta.error).not.toContain("{");
  });
});
