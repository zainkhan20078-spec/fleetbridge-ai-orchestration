/** POST /api/auth/login — exchanges the console password for a session cookie. */
import { fail, ok, readJson } from "@/lib/api";
import {
  createSessionToken,
  isCorrectPassword,
  mustFailClosed,
  SESSION_COOKIE,
  sessionCookieOptions,
} from "@/lib/auth";
import { safeNextPath } from "@/lib/auth-redirect";
import { clearFailures, recordFailure, retryAfterSeconds } from "@/lib/auth-throttle";
import { SECURITY_CONFIG } from "@/lib/config";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  const { consolePassword } = SECURITY_CONFIG;
  if (mustFailClosed(consolePassword)) {
    return fail("not_configured", "Set CONSOLE_PASSWORD to enable sign-in.", 503);
  }

  const client = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  const wait = retryAfterSeconds(client);
  if (wait > 0) {
    const response = fail("too_many_attempts", "Too many failed sign-ins. Try again later.", 429);
    response.headers.set("Retry-After", String(wait));
    return response;
  }

  const body = await readJson(request);
  const next = safeNextPath(body?.next);
  if (!consolePassword) return ok({ ok: true, next });

  if (typeof body?.password !== "string" || !isCorrectPassword(body.password)) {
    recordFailure(client);
    return fail("invalid_credentials", "Incorrect password.", 401);
  }

  clearFailures(client);
  const response = ok({ ok: true, next });
  response.cookies.set(SESSION_COOKIE, createSessionToken(), sessionCookieOptions);
  return response;
}
