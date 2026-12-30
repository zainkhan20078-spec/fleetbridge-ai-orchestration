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
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (body?: BodyInit, headers: Record<string, string> = {}) =>
  new Request(url, { method: "POST", body, headers });

describe("parseLimit", () => {
  it("falls back on non-numbers and clamps numbers", async () => {
    const { parseLimit } = await import("@/lib/api");
    for (const value of [null, "", "  ", "abc", "Infinity", "NaN"]) expect(parseLimit(value, 40)).toBe(40);
    expect(parseLimit("0", 40)).toBe(1);
    expect(parseLimit("-5", 40)).toBe(1);
    expect(parseLimit("2.9", 40)).toBe(2);
    expect(parseLimit("9999", 40)).toBe(200);
  });
});

describe("ids that are not uuids", () => {
  it.each(["abc", "1", "'; drop table invoices;--"])("answers 404 for %j", async (id) => {
    const routes = await Promise.all([
      import("@/app/api/events/[id]/replay/route"),
      import("@/app/api/invoices/[id]/escalate/route"),
      import("@/app/api/artifacts/[id]/review/route"),
    ]);
    for (const { POST } of routes) expect((await POST(post(), params(id))).status).toBe(404);
  });

  it("answers 422 for a rejection without a note", async () => {
    const { POST } = await import("@/app/api/artifacts/[id]/review/route");
    const id = "00000000-0000-4000-8000-000000000000";
    for (const body of [{ decision: "rejected" }, { decision: "rejected", note: "   " }]) {
      const response = await POST(post(JSON.stringify(body)), params(id));
      expect(response.status).toBe(422);
      expect((await response.json()).message).toBe("A rejection needs a note explaining why.");
    }
  });

  it("answers 422 for a note over 500 characters", async () => {
    const { POST } = await import("@/app/api/artifacts/[id]/review/route");
    const body = JSON.stringify({ decision: "approved", note: "x".repeat(501) });
    expect((await POST(post(body), params("00000000-0000-4000-8000-000000000000"))).status).toBe(422);
  });

  it("answers 422 for an invalid review decision", async () => {
    const { POST } = await import("@/app/api/artifacts/[id]/review/route");
    const id = "00000000-0000-4000-8000-000000000000";
    expect((await POST(post('{"decision":"maybe"}'), params(id))).status).toBe(422);
    expect((await POST(post("not json"), params(id))).status).toBe(422);
  });
});

describe("authorizeCron", () => {
  const call = async (headers: Record<string, string> = {}, path = "/cron/x") => {
    const { authorizeCron } = await import("@/lib/api");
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

describe("webhook intake", () => {
  const route = () => import("@/app/api/webhooks/limo-anywhere/route");

  it("fails closed in production without a secret", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const response = await (await route()).POST(post("{}"));
    expect(response.status).toBe(503);
    expect((await response.json()).message).toContain("LIMO_ANYWHERE_WEBHOOK_SECRET");
  });

  it("rejects an oversized declared length without reading the body", async () => {
    const request = post("{}", { "content-length": String(513 * 1024) });
    expect((await (await route()).POST(request)).status).toBe(413);
    expect(request.bodyUsed).toBe(false);
  });

  it("counts bytes, not characters", async () => {
    // 200,000 three-byte characters: under the limit as characters, over it as bytes.
    expect((await (await route()).POST(post("€".repeat(200_000)))).status).toBe(413);
  });

  it("rejects an empty body", async () => {
    expect((await (await route()).POST(post(""))).status).toBe(400);
  });
});

describe("simulator", () => {
  it("is refused in production without demo mode", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { POST } = await import("@/app/api/simulate/route");
    expect((await POST(post("{}"))).status).toBe(403);
  });
});
