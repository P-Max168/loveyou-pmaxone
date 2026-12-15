import { constantTimeEqual, hmacBase64Bytes } from "./crypto.ts";
import { LINE_USER_ID } from "./lineNotify.ts";
import { log } from "./log.ts";

const MAX_BODY_BYTES = 100_000;

export type LineWebhookSource = {
  eventType: string;
  userId: string;
  sourceType: string;
};

/** Pull user ids out of a verified LINE webhook body. Message text is ignored. */
export function readLineWebhookSources(payload: unknown): LineWebhookSource[] {
  if (!payload || typeof payload !== "object") return [];
  const events = (payload as { events?: unknown }).events;
  if (!Array.isArray(events)) return [];
  const sources: LineWebhookSource[] = [];
  for (const event of events) {
    if (!event || typeof event !== "object") continue;
    const eventType = (event as { type?: unknown }).type;
    const source = (event as { source?: unknown }).source;
    if (!source || typeof source !== "object") continue;
    const userId = (source as { userId?: unknown }).userId;
    const sourceType = (source as { type?: unknown }).type;
    if (typeof userId !== "string" || !LINE_USER_ID.test(userId)) continue;
    sources.push({
      eventType: typeof eventType === "string" ? eventType.slice(0, 40) : "unknown",
      userId,
      sourceType: typeof sourceType === "string" ? sourceType.slice(0, 40) : "unknown",
    });
  }
  return sources;
}

/**
 * Official-account webhook. Logs the Messaging API userId from follow and
 * message events so the owner can copy it into ADMIN_NOTIFY_LINE_USER_IDS.
 * Unsigned requests are rejected. The message text is never logged.
 */
export async function handleLineWebhook(request: Request, env: Env): Promise<Response> {
  try {
    return await receiveLineWebhook(request, env);
  } catch (error) {
    log("error", "line_webhook_failed", {
      name: error instanceof Error ? error.name : "Error",
    });
    return new Response(null, { status: 500 });
  }
}

async function receiveLineWebhook(request: Request, env: Env): Promise<Response> {
  const secret = env.LINE_NOTIFY_CHANNEL_SECRET?.trim() ?? "";
  if (!secret) {
    log("warn", "line_webhook_skipped", { reason: "unset" });
    return new Response(null, { status: 404 });
  }
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    log("warn", "line_webhook_too_large", { bytes: declared });
    return new Response(null, { status: 413 });
  }
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > MAX_BODY_BYTES) {
    log("warn", "line_webhook_too_large", { bytes: bytes.byteLength });
    return new Response(null, { status: 413 });
  }
  const signature = (request.headers.get("x-line-signature") ?? "").trim();
  const expected = await hmacBase64Bytes(secret, bytes);
  if (!(await constantTimeEqual(signature, expected))) {
    log("warn", "line_webhook_bad_signature", {});
    return new Response(null, { status: 401 });
  }
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    log("warn", "line_webhook_bad_json", {});
    return new Response(null, { status: 200 });
  }
  const sources = readLineWebhookSources(payload);
  if (sources.length === 0) {
    const events = payload && typeof payload === "object" ? (payload as { events?: unknown }).events : undefined;
    log("info", "line_webhook_received", { events: Array.isArray(events) ? events.length : 0 });
    return new Response(null, { status: 200 });
  }
  for (const source of sources) {
    log("info", "line_webhook_user", {
      eventType: source.eventType,
      userId: source.userId,
      sourceType: source.sourceType,
    });
  }
  return new Response(null, { status: 200 });
}
