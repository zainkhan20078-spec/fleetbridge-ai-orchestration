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
