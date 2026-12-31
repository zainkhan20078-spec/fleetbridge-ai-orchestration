import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const PASSWORD = "correct horse";

async function load(env: Record<string, string> = {}) {
  vi.resetModules();
  const defaults = { NODE_ENV: "test", DEMO_MODE: "", CONSOLE_PASSWORD: PASSWORD, SESSION_SECRET: "", PUBLIC_APP_URL: "" };
  for (const [key, value] of Object.entries({ ...defaults, ...env })) vi.stubEnv(key, value);
  return {
    auth: await import("@/lib/auth/session"),
    proxy: (await import("@/proxy")).proxy,
    login: (await import("@/app/api/auth/login/route")).POST,
    logout: (await import("@/app/api/auth/logout/route")).POST,
    throttle: await import("@/lib/auth/throttle"),
  };
}

afterEach(() => vi.unstubAllEnvs());

const request = (path: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
  new NextRequest(`http://localhost:3000${path}`, {
    method: init.method ?? "GET",
    headers: { host: "localhost:3000", ...init.headers },
  });

const passes = (response: Response) => response.headers.get("x-middleware-next") === "1";

describe("proxy", () => {
  it("redirects pages to login with a relative next path", async () => {
    const { proxy } = await load();
    const response = proxy(request("/events?q=a%20b"));
    expect(response.status).toBe(307);
    const location = new URL(response.headers.get("location") ?? "");
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("next")).toBe("/events?q=a%20b");
  });

  it("answers 401 JSON for API requests", async () => {
    const { proxy } = await load();
    const response = proxy(request("/api/runs"));
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ ok: false, error: "unauthorized" });
  });

  it("lets a valid session through and rejects a forged one", async () => {
    const { proxy, auth } = await load();
    const cookie = (value: string) => ({ headers: { cookie: `${auth.SESSION_COOKIE}=${value}` } });
    expect(passes(proxy(request("/api/runs", cookie(auth.createSessionToken()))))).toBe(true);
    expect(proxy(request("/api/runs", cookie("9999999999.a.b"))).status).toBe(401);
    expect(proxy(request("/api/runs", cookie(auth.createSessionToken(0)))).status).toBe(401);
  });

  it.each(["/login", "/api/auth/login", "/api/health", "/api/cron/daily-audit"])("leaves %s public", async (path) => {
    const { proxy } = await load();
    expect(passes(proxy(request(path)))).toBe(true);
  });

  it("fails closed in production without a password", async () => {
    const { proxy } = await load({ NODE_ENV: "production", CONSOLE_PASSWORD: "" });
    for (const path of ["/", "/api/runs"]) {
      const response = proxy(request(path));
      expect(response.status).toBe(503);
      expect((await response.json()).message).toContain("CONSOLE_PASSWORD");
    }
    expect(passes(proxy(request("/api/health")))).toBe(true);
  });

  it.each([
    { NODE_ENV: "development", DEMO_MODE: "" },
    { NODE_ENV: "production", DEMO_MODE: "true" },
  ])("is open without a password when %o", async (env) => {
    const { proxy } = await load({ ...env, CONSOLE_PASSWORD: "" });
    expect(passes(proxy(request("/api/runs")))).toBe(true);
  });

  it("rejects cross-origin writes, including in open mode", async () => {
    const { proxy } = await load({ CONSOLE_PASSWORD: "" });
    const post = (headers: Record<string, string>) => proxy(request("/api/simulate", { method: "POST", headers }));
    expect(post({ origin: "https://evil.example" }).status).toBe(403);
    expect(post({ origin: "null" }).status).toBe(403);
    expect(post({ "sec-fetch-site": "cross-site" }).status).toBe(403);
    expect(passes(post({ origin: "http://localhost:3000" }))).toBe(true);
    expect(passes(post({}))).toBe(true);
  });
});
