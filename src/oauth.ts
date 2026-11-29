import { log } from "./log.ts";

export type Profile = {
  provider: "line" | "google";
  providerUserId: string;
  email: string | null;
  displayName: string | null;
  pictureUrl: string | null;
};

const LINE_AUTHORIZE = "https://access.line.me/oauth2/v2.1/authorize";
const LINE_TOKEN = "https://api.line.me/oauth2/v2.1/token";
const LINE_VERIFY = "https://api.line.me/oauth2/v2.1/verify";
const GOOGLE_AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO = "https://openidconnect.googleapis.com/v1/userinfo";

export function lineAuthorizeUrl(input: {
  channelId: string;
  redirectUri: string;
  state: string;
  nonce: string;
}): string {
  const url = new URL(LINE_AUTHORIZE);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", input.channelId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("state", input.state);
  url.searchParams.set("scope", "profile openid email");
  url.searchParams.set("nonce", input.nonce);
  url.searchParams.set("bot_prompt", "aggressive");
  return url.toString();
}

export function googleAuthorizeUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  nonce: string;
}): string {
  const url = new URL(GOOGLE_AUTHORIZE);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("state", input.state);
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("nonce", input.nonce);
  url.searchParams.set("prompt", "select_account");
  return url.toString();
}

function clean(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, max);
}

function decodeJwtPayload(jwt: string): Record<string, unknown> | null {
  const parts = jwt.split(".");
  if (parts.length !== 3) return null;
  try {
    const pad = parts[1].length % 4 === 0 ? "" : "=".repeat(4 - (parts[1].length % 4));
    const json = atob(parts[1].replaceAll("-", "+").replaceAll("_", "/") + pad);
    const parsed = JSON.parse(json) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function postForm(url: string, body: URLSearchParams): Promise<Record<string, unknown> | null> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    log("error", "oauth_http", { status: response.status });
    return null;
  }
  const parsed = (await response.json()) as unknown;
  if (!parsed || typeof parsed !== "object") return null;
  return parsed as Record<string, unknown>;
}

export async function lineProfile(input: {
  code: string;
  channelId: string;
  channelSecret: string;
  redirectUri: string;
  nonce: string;
}): Promise<Profile | null> {
  const token = await postForm(
    LINE_TOKEN,
    new URLSearchParams({
      grant_type: "authorization_code",
      code: input.code,
      redirect_uri: input.redirectUri,
      client_id: input.channelId,
      client_secret: input.channelSecret,
    }),
  );
  const idToken = token && typeof token.id_token === "string" ? token.id_token : "";
  if (!idToken) return null;
  const verified = await postForm(
    LINE_VERIFY,
    new URLSearchParams({ id_token: idToken, client_id: input.channelId }),
  );
  if (!verified || verified.nonce !== input.nonce || typeof verified.sub !== "string" || !verified.sub) return null;
  return {
    provider: "line",
    providerUserId: verified.sub,
    email: clean(verified.email, 200),
    displayName: clean(verified.name, 120),
    pictureUrl: clean(verified.picture, 500),
  };
}

export async function googleProfile(input: {
  code: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  nonce: string;
}): Promise<Profile | null> {
  const token = await postForm(
    GOOGLE_TOKEN,
    new URLSearchParams({
      grant_type: "authorization_code",
      code: input.code,
      redirect_uri: input.redirectUri,
      client_id: input.clientId,
      client_secret: input.clientSecret,
    }),
  );
  const access = token && typeof token.access_token === "string" ? token.access_token : "";
  const idToken = token && typeof token.id_token === "string" ? token.id_token : "";
  if (!access || !idToken) return null;
  const payload = decodeJwtPayload(idToken);
  if (!payload || payload.nonce !== input.nonce || typeof payload.sub !== "string") return null;
  const response = await fetch(GOOGLE_USERINFO, {
    headers: { authorization: `Bearer ${access}` },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    log("error", "oauth_userinfo", { status: response.status });
    return null;
  }
  const info = (await response.json()) as Record<string, unknown>;
  if (info.sub !== payload.sub) return null;
  return {
    provider: "google",
    providerUserId: payload.sub,
    email: clean(info.email, 200),
    displayName: clean(info.name, 120),
    pictureUrl: clean(info.picture, 500),
  };
}
