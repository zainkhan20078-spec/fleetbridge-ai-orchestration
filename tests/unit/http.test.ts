import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.resetModules();
  // The pool connects lazily; these cases must all answer before any query.
  vi.stubEnv("DATABASE_URL", "postgresql://test:test@127.0.0.1:1/test");
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("DEMO_MODE", "");
  vi.stubEnv("CRON_SECRET", "");
  vi.stubEnv("LIMO_ANYWHERE_WEBHOOK_SECRET", "");
});

afterEach(() => vi.unstubAllEnvs());
const url = "http://localhost:3000/api";

describe("parseLimit", () => {
  it("falls back on non-numbers and clamps numbers", async () => {
    const { parseLimit } = await import("@/lib/http");
    for (const value of [null, "", "  ", "abc", "Infinity", "NaN"]) expect(parseLimit(value, 40)).toBe(40);
    expect(parseLimit("0", 40)).toBe(1);
    expect(parseLimit("-5", 40)).toBe(1);
    expect(parseLimit("2.9", 40)).toBe(2);
    expect(parseLimit("9999", 40)).toBe(200);
  });
});

describe("authorizeCron", () => {
  const call = async (headers: Record<string, string> = {}, path = "/cron/x") => {
    const { authorizeCron } = await import("@/lib/http");
    const result = authorizeCron(new Request(url + path, { headers }));
    return result.ok ? 200 : result.response.status;
  };

  it("accepts the secret from a header only", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    expect(await call({ authorization: "Bearer s3cret" })).toBe(200);
    expect(await call({ "x-cron-secret": "s3cret" })).toBe(200);
    expect(await call({ authorization: "Bearer s3cre" })).toBe(401);
    expect(await call({}, "/cron/x?secret=s3cret")).toBe(401);
  });

  it("fails closed in production and opens in demo mode", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(await call()).toBe(503);
    vi.resetModules();
    vi.stubEnv("DEMO_MODE", "true");
    expect(await call()).toBe(200);
  });
});
