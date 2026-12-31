import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
