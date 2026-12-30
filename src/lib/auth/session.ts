/**
 * Single shared console login. Sessions are stateless signed cookies, so logout
 * clears the browser's copy but cannot revoke a token that was already copied.
 * Changing CONSOLE_PASSWORD or SESSION_SECRET invalidates every session.
 */
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { APP, SECURITY_CONFIG } from "@/lib/config";

export const SESSION_COOKIE = `${APP.name.toLowerCase()}_session`;
export const SESSION_TTL_SECONDS = 12 * 60 * 60;

export const sessionCookieOptions = {
  httpOnly: true,
  sameSite: "lax",
  secure: SECURITY_CONFIG.isProduction,
  path: "/",
  maxAge: SESSION_TTL_SECONDS,
} as const;

/** Hashing first gives equal-length inputs, so length does not leak through timing. */
export function safeEqual(a: string, b: string): boolean {
  const digest = (value: string) => createHash("sha256").update(value, "utf8").digest();
  return timingSafeEqual(digest(a), digest(b));
}

/** True when a required secret is missing somewhere that must not run open. */
export const mustFailClosed = (secret: string): boolean =>
  !secret && SECURITY_CONFIG.isProduction && !SECURITY_CONFIG.demoMode;

let cachedKey: { source: string; key: Buffer } | undefined;

// scrypt slows offline guessing of the password from a captured cookie when
// SESSION_SECRET is unset. It is cached because it runs on every request.
function signingKey(): Buffer {
  const { sessionSecret, consolePassword } = SECURITY_CONFIG;
  const source = JSON.stringify([sessionSecret || consolePassword, consolePassword]);
  if (cachedKey?.source !== source) {
    cachedKey = { source, key: scryptSync(source, "session-v1", 32) };
  }
  return cachedKey.key;
}

const sign = (payload: string): string => createHmac("sha256", signingKey()).update(payload).digest("base64url");

export function createSessionToken(now = Date.now()): string {
  const expires = Math.floor(now / 1000) + SESSION_TTL_SECONDS;
  const payload = `${expires}.${randomBytes(12).toString("base64url")}`;
  return `${payload}.${sign(payload)}`;
}

export function isValidSession(token: string | undefined, now = Date.now()): boolean {
  if (!SECURITY_CONFIG.consolePassword || !token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [expires, nonce, signature] = parts;
  if (!safeEqual(signature, sign(`${expires}.${nonce}`))) return false;
  return Number(expires) * 1000 > now;
}

export const isCorrectPassword = (candidate: string): boolean =>
  Boolean(SECURITY_CONFIG.consolePassword) && safeEqual(candidate, SECURITY_CONFIG.consolePassword);
