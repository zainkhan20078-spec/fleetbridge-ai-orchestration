/** Access rules for every page and API route. */
import { type NextRequest, NextResponse } from "next/server";
import { isValidSession, mustFailClosed, SESSION_COOKIE } from "@/lib/auth/session";
import { SECURITY_CONFIG } from "@/lib/config";
import { fail } from "@/lib/http";

export const config = {
  // The webhook is left out so Next does not buffer its body before the route's size check.
  matcher: ["/((?!_next/|favicon\\.ico$|icon\\.svg$|api/webhooks/).*)"],
};

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// Server-to-server endpoints that authenticate with their own secret, not a cookie.
const hasOwnSecret = (path: string): boolean =>
  path === "/api/webhooks/limo-anywhere" || path.startsWith("/api/cron/");

const isPublic = (path: string): boolean =>
  path === "/login" || path.startsWith("/api/auth/") || path === "/api/health" || hasOwnSecret(path);

const hostOf = (url: string | undefined): string | null => {
  try {
    return url ? new URL(url).host : null;
  } catch {
    return null;
  }
};

// SameSite=Lax still sends cookies from sibling subdomains, and open modes have no cookie at all.
function isCrossOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (origin === null) {
    const site = request.headers.get("sec-fetch-site");
    return site === "cross-site" || site === "same-site";
  }
  const originHost = hostOf(origin);
  if (!originHost) return true;
  return ![
    request.headers.get("host"),
    request.headers.get("x-forwarded-host"),
    hostOf(process.env.PUBLIC_APP_URL),
    request.nextUrl.host,
  ].includes(originHost);
}

export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;

  if (!SAFE_METHODS.has(request.method) && !hasOwnSecret(pathname) && isCrossOrigin(request)) {
    return fail("cross_origin", "Cross-origin requests are not allowed.", 403);
  }
  if (isPublic(pathname)) return NextResponse.next();

  const { consolePassword } = SECURITY_CONFIG;
  if (mustFailClosed(consolePassword)) {
    return fail("not_configured", "Set CONSOLE_PASSWORD to use the console in production.", 503);
  }
  if (!consolePassword || isValidSession(request.cookies.get(SESSION_COOKIE)?.value)) {
    return NextResponse.next();
  }
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return fail("unauthorized", "Sign in to continue.", 401);
  }

  const login = request.nextUrl.clone();
  login.pathname = "/login";
  login.search = "";
  login.searchParams.set("next", `${pathname}${search}`);
  return NextResponse.redirect(login);
}
