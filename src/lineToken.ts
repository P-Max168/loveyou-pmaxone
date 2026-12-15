import { log } from "./log.ts";

/** Stateless channel access token. Does not revoke the channel's long-lived token. */
export const LINE_TOKEN_ENDPOINT = "https://api.line.me/oauth2/v3/token";

/** Refresh this long before expires_in so a send does not start on a dying token. */
export const LINE_TOKEN_REFRESH_SKEW_MS = 60_000;

type CachedToken = { token: string; refreshAt: number };

type MintResult = { token: string | null; status: number | null };

const cache = new Map<string, CachedToken>();
const inflight = new Map<string, Promise<MintResult>>();

export function clearLineNotifyTokenCache(): void {
  cache.clear();
  inflight.clear();
}

export type NotifyAccessToken =
  | { ok: true; token: string; via: "static" | "stateless" }
  | { ok: false; reason: "unset" | "incomplete" | "mint_failed"; status: number | null };

/**
 * A fixed LINE_NOTIFY_CHANNEL_ACCESS_TOKEN wins.
 * Otherwise mint a 15-minute stateless token from the channel id and secret.
 * The minted value stays in this isolate's memory until near expiry.
 */
export async function resolveNotifyAccessToken(env: Env, nowMs: number): Promise<NotifyAccessToken> {
  const staticToken = env.LINE_NOTIFY_CHANNEL_ACCESS_TOKEN?.trim() ?? "";
  if (staticToken) return { ok: true, token: staticToken, via: "static" };
  const channelId = env.LINE_NOTIFY_CHANNEL_ID?.trim() ?? "";
  const channelSecret = env.LINE_NOTIFY_CHANNEL_SECRET?.trim() ?? "";
  if (!channelId && !channelSecret) return { ok: false, reason: "unset", status: null };
  if (!channelId || !channelSecret) return { ok: false, reason: "incomplete", status: null };
  const minted = await mintStateless(channelId, channelSecret, nowMs);
  if (!minted.token) return { ok: false, reason: "mint_failed", status: minted.status };
  return { ok: true, token: minted.token, via: "stateless" };
}

function cacheKey(channelId: string, channelSecret: string): string {
  return `${channelId}\n${channelSecret}`;
}

async function mintStateless(channelId: string, channelSecret: string, nowMs: number): Promise<MintResult> {
  const key = cacheKey(channelId, channelSecret);
  const cached = cache.get(key);
  if (cached && nowMs < cached.refreshAt) return { token: cached.token, status: null };
  const pending = inflight.get(key);
  if (pending) return pending;
  const task = issueStateless(channelId, channelSecret, nowMs);
  inflight.set(key, task);
  try {
    return await task;
  } finally {
    inflight.delete(key);
  }
}

function redact(value: string, secrets: string[]): string {
  let out = value;
  for (const secret of secrets) {
    if (secret) out = out.split(secret).join("(hidden)");
  }
  return out;
}

function expiresInSeconds(value: unknown): number {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return parsed;
}

async function issueStateless(channelId: string, channelSecret: string, nowMs: number): Promise<MintResult> {
  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: channelId,
    client_secret: channelSecret,
  });
  let response: Response;
  try {
    response = await fetch(LINE_TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: AbortSignal.timeout(5000),
    });
  } catch (error) {
    log("error", "line_token_mint_failed", {
      status: null,
      name: error instanceof Error ? error.name : "Error",
    });
    return { token: null, status: null };
  }
  const raw = await response.text().catch(() => "");
  if (!response.ok) {
    let code = "";
    try {
      const parsed = JSON.parse(raw) as { error?: unknown };
      if (typeof parsed.error === "string") code = parsed.error.slice(0, 40);
    } catch {
      code = "";
    }
    log("error", "line_token_mint_failed", {
      status: response.status,
      code: redact(code, [channelSecret]),
    });
    return { token: null, status: response.status };
  }
  let accessToken = "";
  let expiresIn = 0;
  try {
    const parsed = JSON.parse(raw) as { access_token?: unknown; expires_in?: unknown };
    if (typeof parsed.access_token === "string") accessToken = parsed.access_token.trim();
    expiresIn = expiresInSeconds(parsed.expires_in);
  } catch {
    accessToken = "";
  }
  if (!accessToken) {
    log("error", "line_token_mint_failed", { status: response.status, code: "no_access_token" });
    return { token: null, status: response.status };
  }
  const refreshAt = nowMs + Math.max(0, expiresIn * 1000 - LINE_TOKEN_REFRESH_SKEW_MS);
  cache.set(cacheKey(channelId, channelSecret), { token: accessToken, refreshAt });
  return { token: accessToken, status: response.status };
}
