/**
 * Small HTTP helpers shared by route handlers.
 */
import { NextResponse } from "next/server";
import { mustFailClosed, safeEqual } from "@/lib/auth";
import { WORKFLOW_CONFIG } from "@/lib/config";

export const noStore = { "Cache-Control": "no-store" } as const;

export const ok = (body: unknown, status = 200): NextResponse =>
  NextResponse.json(body, { status, headers: noStore });

export const fail = (error: string, message: string, status = 400, extra?: Record<string, unknown>): NextResponse =>
  NextResponse.json({ ok: false, error, message, ...extra }, { status, headers: noStore });

/** Logs the cause and returns a message that reveals nothing about internals. */
export const internalError = (code: string, message: string, cause: unknown): NextResponse => {
  console.error(`[api] ${code}`, cause);
  return fail(code, message, 500);
};

export const MAX_JSON_BYTES = 1024 * 1024;

/**
 * Reads at most `maxBytes` of the body, or returns null if it is larger. The
 * declared length is checked first; the stream is still counted because the
 * header can be absent or wrong.
 */
export async function readLimitedText(request: Request, maxBytes: number): Promise<string | null> {
  if (Number(request.headers.get("content-length")) > maxBytes) return null;
  if (!request.body) return "";

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

export const readJson = async (request: Request): Promise<Record<string, unknown> | null> => {
  try {
    const text = await readLimitedText(request, MAX_JSON_BYTES);
    const value = text === null ? null : (JSON.parse(text) as unknown);
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
};

/** A missing or non-numeric limit uses the fallback; numbers are clamped to 1..max. */
export function parseLimit(value: string | null, fallback: number, max = 200): number {
  const parsed = value?.trim() ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) ? Math.min(Math.max(Math.trunc(parsed), 1), max) : fallback;
}

/** Postgres raises on a malformed uuid, so routes check ids before querying. */
export const isUuid = (value: string): boolean =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

export type CronAuth = { ok: true } | { ok: false; response: NextResponse };

/** Header-only secret auth: query strings end up in access logs. */
export function authorizeCron(request: Request): CronAuth {
  const secret = WORKFLOW_CONFIG.cronSecret;
  if (mustFailClosed(secret)) {
    return { ok: false, response: fail("not_configured", "Set CRON_SECRET to enable scheduled jobs.", 503) };
  }
  if (!secret) return { ok: true };

  const bearer = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  const provided = bearer || (request.headers.get("x-cron-secret") ?? "");
  if (safeEqual(provided, secret)) return { ok: true };
  return { ok: false, response: fail("unauthorized", "Provide `Authorization: Bearer <CRON_SECRET>`.", 401) };
}
