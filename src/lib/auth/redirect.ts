// Kept free of Node imports so client components can use it.

/** Returns `next` only if it is a path on this site, otherwise "/". */
export function safeNextPath(next: unknown): string {
  // Browsers treat backslashes as slashes and drop tabs and newlines inside URLs.
  if (typeof next !== "string" || !next.startsWith("/") || /[\\\u0000-\u001f]/.test(next)) return "/";

  const base = "http://internal.invalid";
  let url: URL;
  try {
    url = new URL(next, base);
  } catch {
    return "/";
  }
  // Dot segments can normalise into a protocol-relative "//host" path.
  if (url.origin !== base || url.pathname.startsWith("//")) return "/";
  return `${url.pathname}${url.search}${url.hash}`;
}
