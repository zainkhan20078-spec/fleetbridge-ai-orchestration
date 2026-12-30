import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const create = vi.fn();

vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { create };
  },
}));

const load = async (env: Record<string, string> = {}) => {
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  vi.resetModules();
  return import("@/lib/claude/client");
};

const apiError = (status: number, headers: Record<string, string> = {}) =>
  Object.assign(new Error("boom"), { status, headers: new Headers(headers) });

const reply = (text: string) => ({ content: [{ type: "text", text }], model: "m", usage: {} });
const task = { system: "s", prompt: "p", schema: z.object({ a: z.number() }), fallback: () => ({ a: 0 }) };

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  create.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const run = async (client: Awaited<ReturnType<typeof load>>) => {
  const pending = client.runClaudeJson(task);
  await vi.runAllTimersAsync();
  return pending;
};

describe("retry", () => {
  it("waits as long as retry-after asks", async () => {
    const client = await load({ CLAUDE_BASE_BACKOFF_MS: "1" });
    create.mockRejectedValueOnce(apiError(429, { "retry-after": "7" })).mockResolvedValue(reply('{"a":1}'));
    const pending = client.runClaudeJson(task);
    await vi.advanceTimersByTimeAsync(6900);
    expect(create).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(200);
    expect((await pending).meta).toMatchObject({ mode: "live", retries: 1 });
  });

  it("reports no retries when a non-retryable error fails the first attempt", async () => {
    const client = await load();
    create.mockRejectedValue(apiError(401));
    expect((await run(client)).meta).toMatchObject({ mode: "degraded", retries: 0 });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("spreads the delay over the whole backoff window (full jitter)", async () => {
    const client = await load({ CLAUDE_BASE_BACKOFF_MS: "1000" });
    vi.spyOn(Math, "random").mockReturnValue(0.1);
    create.mockRejectedValueOnce(apiError(503)).mockResolvedValue(reply('{"a":1}'));
    const pending = client.runClaudeJson(task);
    await vi.advanceTimersByTimeAsync(150);
    expect(create).toHaveBeenCalledTimes(2);
    await pending;
  });

  it("makes one attempt when CLAUDE_MAX_RETRIES is 0", async () => {
    const client = await load({ CLAUDE_MAX_RETRIES: "0" });
    create.mockRejectedValue(apiError(503));
    expect((await run(client)).data).toEqual({ a: 0 });
    expect(create).toHaveBeenCalledTimes(1);
  });
});

describe("token limit", () => {
  it.each([
    ["500", 500],
    ["16000", 9800],
  ])("treats CLAUDE_MAX_TOKENS=%s as a ceiling on the workflow's request", async (limit, sent) => {
    const client = await load({ CLAUDE_MAX_TOKENS: limit });
    create.mockResolvedValue(reply('{"a":1}'));
    await client.runClaudeJson({ ...task, maxTokens: 1800 });
    expect(create.mock.calls[0][0].max_tokens).toBe(sent);
  });
});

describe("extractJson", () => {
  it.each([
    ['{"a":1}'],
    ['```json\n{"a":1}\n```'],
    ['Here is the draft:\n```\n{"a":1}\n```\nRegards {team}'],
    ['Sure. {"a":1} Done.'],
  ])("reads %s", async (text) => {
    const { extractJson } = await load();
    expect(extractJson(text)).toEqual({ a: 1 });
  });

  it("keeps backticks that are inside a string value", async () => {
    const { extractJson } = await load();
    expect(extractJson('{"body":"use ``` here ```"}')).toEqual({ body: "use ``` here ```" });
  });

  it("throws when there is no object", async () => {
    const { extractJson } = await load();
    expect(() => extractJson("no json")).toThrow();
  });
});
