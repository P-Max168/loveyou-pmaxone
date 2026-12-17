export function publicBase(configured: string | undefined, requestUrl: string): string {
  const url = new URL(requestUrl);
  if (url.hostname === "localhost" || url.hostname === "127.0.0.1") return url.origin;
  const canon = configured?.trim().replace(/\/$/, "");
  return canon || url.origin;
}

export function safeNext(raw: string | null | undefined): "/apply" | "/admin" {
  return raw === "/admin" ? "/admin" : "/apply";
}

export function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    if (key === name) return part.slice(eq + 1).trim();
  }
  return null;
}

export function cookiePair(name: string, value: string, opts: { maxAge: number; secure: boolean; httpOnly?: boolean }): string {
  const httpOnly = opts.httpOnly !== false;
  const bits = [
    `${name}=${value}`,
    "Path=/",
    `Max-Age=${opts.maxAge}`,
    "SameSite=Lax",
  ];
  if (httpOnly) bits.push("HttpOnly");
  if (opts.secure) bits.push("Secure");
  return bits.join("; ");
}

export const SESSION_COOKIE = "loveyou_session";
export const OAUTH_COOKIE = "loveyou_oauth";
export const LANG_COOKIE = "lang";
export const SESSION_SECONDS = 60 * 60 * 24 * 30;
export const OAUTH_SECONDS = 10 * 60;

export function isAssetPath(path: string): boolean {
  return (
    path.startsWith("/css/") ||
    path.startsWith("/js/") ||
    path.startsWith("/examples/") ||
    path.startsWith("/pay/") ||
    path === "/favicon.svg" ||
    path === "/robots.txt"
  );
}
