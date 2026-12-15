import { LINE_PUSH_ENDPOINT, LINE_USER_ID } from "./lineNotify.ts";
import { resolveNotifyAccessToken } from "./lineToken.ts";
import { log } from "./log.ts";

export type OutboundMessage = { type: "text"; text: string } | { type: "image"; url: string };

const MAX_MESSAGES = 5;
const MAX_TEXT = 5000;
const MAX_URL = 2000;

export function customerMayReceive(contact: { canPush: boolean } | null): boolean {
  return Boolean(contact?.canPush);
}

export function parseOutbound(body: unknown):
  | { ok: true; lineUserId: string; messages: OutboundMessage[] }
  | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "bad_body" };
  const row = body as { line_user_id?: unknown; messages?: unknown };
  if (typeof row.line_user_id !== "string" || !LINE_USER_ID.test(row.line_user_id)) {
    return { ok: false, error: "bad_line_user_id" };
  }
  if (!Array.isArray(row.messages) || row.messages.length < 1 || row.messages.length > MAX_MESSAGES) {
    return { ok: false, error: "bad_messages" };
  }
  const messages: OutboundMessage[] = [];
  for (const item of row.messages) {
    if (!item || typeof item !== "object") return { ok: false, error: "bad_messages" };
    const type = (item as { type?: unknown }).type;
    if (type === "text") {
      const text = (item as { text?: unknown }).text;
      if (typeof text !== "string") return { ok: false, error: "bad_messages" };
      const trimmed = text.trim();
      if (!trimmed || trimmed.length > MAX_TEXT) return { ok: false, error: "bad_messages" };
      messages.push({ type: "text", text: trimmed });
      continue;
    }
    if (type === "image") {
      const url = httpsUrl((item as { url?: unknown }).url);
      if (!url) return { ok: false, error: "bad_messages" };
      messages.push({ type: "image", url });
      continue;
    }
    return { ok: false, error: "bad_messages" };
  }
  return { ok: true, lineUserId: row.line_user_id, messages };
}

function httpsUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > MAX_URL) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  return url.toString();
}

export function toLinePushMessages(messages: OutboundMessage[]): unknown[] {
  return messages.map((message) =>
    message.type === "text"
      ? { type: "text", text: message.text }
      : { type: "image", originalContentUrl: message.url, previewImageUrl: message.url },
  );
}

export type SendResult =
  | { ok: true }
  | { ok: false; error: "not_a_friend" | "line_token" | "line_rejected" | "line_failed"; status: number };

/**
 * Push only when this OA user has followed or messaged @499ojibh.
 * Uses the same stateless (or static) channel token as the admin order notice.
 */
export async function sendToCustomer(
  env: Env,
  contact: { canPush: boolean } | null,
  lineUserId: string,
  messages: OutboundMessage[],
): Promise<SendResult> {
  if (!customerMayReceive(contact)) return { ok: false, error: "not_a_friend", status: 403 };
  const access = await resolveNotifyAccessToken(env, Date.now());
  if (!access.ok) {
    log("error", "bot_send_token_failed", { reason: access.reason, status: access.status });
    return { ok: false, error: "line_token", status: 502 };
  }
  try {
    const response = await fetch(LINE_PUSH_ENDPOINT, {
      method: "POST",
      headers: {
        authorization: `Bearer ${access.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        to: lineUserId,
        messages: toLinePushMessages(messages),
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      log("error", "bot_send_rejected", { status: response.status });
      return { ok: false, error: "line_rejected", status: 502 };
    }
    await response.body?.cancel().catch(() => undefined);
    return { ok: true };
  } catch (error) {
    log("error", "bot_send_failed", { name: error instanceof Error ? error.name : "Error" });
    return { ok: false, error: "line_failed", status: 502 };
  }
}
