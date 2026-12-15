function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const byte of bytes) bin += String.fromCharCode(byte);
  return btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The OAuth callback must present the same browser token that started the login. */
export async function oauthBrowserMatches(cookieToken: string | null, storedHash: string): Promise<boolean> {
  if (!cookieToken || !storedHash) return false;
  return constantTimeEqual(await sha256Hex(cookieToken), storedHash);
}

export function randomToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

function decodeBase64Url(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
  const pad = value.length % 4 === 0 ? "" : "=".repeat(4 - (value.length % 4));
  try {
    const bin = atob(value.replaceAll("-", "+").replaceAll("_", "/") + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

async function hmacKey(secret: string, usage: "sign" | "verify"): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage],
  );
}

export async function signHmac(secret: string, message: string): Promise<string> {
  const key = await hmacKey(secret, "sign");
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return bytesToBase64Url(new Uint8Array(sig));
}

export async function verifyHmac(secret: string, message: string, signature: string): Promise<boolean> {
  const sig = decodeBase64Url(signature);
  if (!sig || sig.byteLength !== 32) return false;
  const key = await hmacKey(secret, "verify");
  return crypto.subtle.verify("HMAC", key, sig, new TextEncoder().encode(message));
}

export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await hmacKey(secret, "sign");
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (const byte of bytes) bin += String.fromCharCode(byte);
  return btoa(bin);
}

/** Standard base64 HMAC-SHA256. LINE webhook signatures use this, not the hex form. */
export async function hmacBase64(secret: string, message: string): Promise<string> {
  return hmacBase64Bytes(secret, new TextEncoder().encode(message));
}

export async function hmacBase64Bytes(secret: string, data: BufferSource): Promise<string> {
  const key = await hmacKey(secret, "sign");
  const sig = await crypto.subtle.sign("HMAC", key, data);
  return bytesToBase64(new Uint8Array(sig));
}

/** LINE's x-line-signature is standard base64 HMAC-SHA256 over the raw body. */
export async function lineSignatureMatches(secret: string, body: Uint8Array, presented: string): Promise<boolean> {
  if (!secret || !presented) return false;
  const expected = await hmacBase64Bytes(secret, body);
  return constantTimeEqual(presented.trim(), expected);
}

/** Compare two strings without leaking which one matched via === short-circuit. */
export async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  const left = new Uint8Array(ha);
  const right = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left[i] ^ right[i];
  return diff === 0;
}

export async function signSessionId(sessionId: string, secret: string): Promise<string> {
  const sig = await signHmac(secret, sessionId);
  return `${sessionId}.${sig}`;
}

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function readSessionId(token: string, secret: string): Promise<string | null> {
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const id = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!UUID.test(id)) return null;
  const ok = await verifyHmac(secret, id, sig);
  return ok ? id : null;
}

export function webhookSigningPayload(timestamp: string, body: string): string {
  return `${timestamp}.${body}`;
}
