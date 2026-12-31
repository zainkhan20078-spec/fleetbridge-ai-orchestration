/** Clears the session cookie. */
import { SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth/session";
import { ok } from "@/lib/http";

export const runtime = "nodejs";

export async function POST(): Promise<Response> {
  const response = ok({ ok: true });
  response.cookies.set(SESSION_COOKIE, "", { ...sessionCookieOptions, maxAge: 0 });
  return response;
}
