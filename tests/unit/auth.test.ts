import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { safeNextPath } from "@/lib/auth-redirect";

const PASSWORD = "correct horse";

async function load(env: Record<string, string> = {}) {
  vi.resetModules();
  const defaults = { NODE_ENV: "test", DEMO_MODE: "", CONSOLE_PASSWORD: PASSWORD, SESSION_SECRET: "", PUBLIC_APP_URL: "" };
  for (const [key, value] of Object.entries({ ...defaults, ...env })) vi.stubEnv(key, value);
  return {
    auth: await import("@/lib/auth"),
    proxy: (await import("@/proxy")).proxy,
    login: (await import("@/app/api/auth/login/route")).POST,
    logout: (await import("@/app/api/auth/logout/route")).POST,
    throttle: await import("@/lib/auth-throttle"),
  };
}

afterEach(() => vi.unstubAllEnvs());

const request = (path: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
  new NextRequest(`http://localhost:3000${path}`, {
    method: init.method ?? "GET",
    headers: { host: "localhost:3000", ...init.headers },
  });

const passes = (response: Response) => response.headers.get("x-middleware-next") === "1";

describe("sessions", () => {
  it("accepts a fresh token and rejects it after 12 hours", async () => {
    const { auth } = await load();
    const now = Date.now();
    const token = auth.createSessionToken(now);
    expect(auth.isValidSession(token, now + 1000)).toBe(true);
    expect(auth.isValidSession(token, now + auth.SESSION_TTL_SECONDS * 1000)).toBe(false);
  });

  it("rejects tampered and malformed tokens", async () => {
    const { auth } = await load();
    const token = auth.createSessionToken();
    const [expires, nonce, signature] = token.split(".");
    const flipped = (signature[0] === "A" ? "B" : "A") + signature.slice(1);
    for (const bad of [
      `${Number(expires) + 3600}.${nonce}.${signature}`,
      `${expires}.${nonce}.${flipped}`,
      `${expires}.${nonce}`,
      `${token}.x`,
      "",
      undefined,
    ]) {
      expect(auth.isValidSession(bad)).toBe(false);
    }
  });

  it("is invalidated by a password or secret change", async () => {
    const token = (await load()).auth.createSessionToken();
    expect((await load()).auth.isValidSession(token)).toBe(true);
    expect((await load({ CONSOLE_PASSWORD: "rotated" })).auth.isValidSession(token)).toBe(false);
    expect((await load({ SESSION_SECRET: "a-separate-secret" })).auth.isValidSession(token)).toBe(false);
  });
});

describe("safeNextPath", () => {
  it("keeps relative paths", () => {
    expect(safeNextPath("/events/abc?status=failed#top")).toBe("/events/abc?status=failed#top");
  });

  it.each([
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "/\t/evil.example",
    "/.//evil.example",
    "/a/..//evil.example",
    "javascript:alert(1)",
    "events",
    "",
    null,
    42,
  ])("replaces %j with /", (value) => {
    expect(safeNextPath(value)).toBe("/");
  });
});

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

describe("login and logout", () => {
  beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

  const attempt = (body: unknown, ip = "10.0.0.1") =>
    new Request("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { "x-forwarded-for": ip },
      body: JSON.stringify(body),
    });

  it("sets an HttpOnly, SameSite=Lax cookie that is Secure in production", async () => {
    const { login, auth } = await load({ NODE_ENV: "production" });
    const response = await login(attempt({ password: PASSWORD, next: "//evil.example" }));
    expect(await response.json()).toEqual({ ok: true, next: "/" });
    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie.startsWith(`${auth.SESSION_COOKIE}=`)).toBe(true);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toContain("Max-Age=43200");
  });

  it("rejects a wrong or missing password without a cookie", async () => {
    const { login } = await load();
    for (const body of [{ password: "nope" }, {}, { password: 1 }]) {
      const response = await login(attempt(body));
      expect(response.status).toBe(401);
      expect(response.headers.get("set-cookie")).toBeNull();
    }
  });

  it("returns 503 in production when no password is set", async () => {
    const { login } = await load({ NODE_ENV: "production", CONSOLE_PASSWORD: "" });
    expect((await login(attempt({ password: "x" }))).status).toBe(503);
  });

  it("throttles one client, then all clients at the global cap", async () => {
    const { login, throttle } = await load();
    for (let i = 0; i < throttle.MAX_FAILURES_PER_CLIENT; i += 1) await login(attempt({ password: "no" }));
    const blocked = await login(attempt({ password: PASSWORD }));
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await login(attempt({ password: PASSWORD }, "10.0.0.2"))).status).toBe(200);

    for (let i = 0; i < throttle.MAX_FAILURES_TOTAL; i += 1) throttle.recordFailure(`spoof-${i}`);
    expect((await login(attempt({ password: PASSWORD }, "10.0.0.3"))).status).toBe(429);
    expect(throttle.retryAfterSeconds("10.0.0.3", Date.now() + throttle.WINDOW_MS + 1)).toBe(0);
  });

  it("clears the cookie on logout", async () => {
    const { logout } = await load();
    expect((await logout()).headers.get("set-cookie")).toContain("Max-Age=0");
  });
});
