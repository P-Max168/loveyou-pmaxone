import { log } from "./log.ts";

/** One image wake per OA user per this window, so a burst of photos is a single POST. */
export const IMAGE_WAKE_WINDOW_MS = 20_000;

const MAX_IDS_IN_WAKE = 30;

export type BotWakeEvent = {
  type: "order.created" | "line.message";
  order_id: string | null;
  line_user_id: string | null;
  message: string;
  ts: string;
  /** Stable per source event. The assistant drops a wake whose event_id it has already handled. */
  event_id?: string;
};

type ImageSlot = {
  lineUserId: string;
  orderId: string | null;
  photoIds: (string | null)[];
  ts: string;
  firstEventId: string | null;
  env: Env;
  timer: ReturnType<typeof setTimeout>;
  done: Promise<void>;
  finish: () => void;
};

const pending = new Map<string, ImageSlot>();
let windowMs = IMAGE_WAKE_WINDOW_MS;

export function setImageWakeWindowForTests(ms: number): void {
  windowMs = ms;
}

export function resetImageWakes(): void {
  for (const slot of pending.values()) {
    clearTimeout(slot.timer);
    slot.finish();
  }
  pending.clear();
  windowMs = IMAGE_WAKE_WINDOW_MS;
}

export function imageWakeMessage(photoIds: (string | null)[]): string {
  if (photoIds.length === 0) return "image";
  const shown = photoIds.slice(0, MAX_IDS_IN_WAKE).map((id) => (id ? `image:${id}` : "image"));
  const extra = photoIds.length - shown.length;
  if (extra > 0) shown.push(`+${extra}`);
  return shown.join(",");
}

/** Never throws. Missing config is a skip. A bad URL or a network error stays off the caller. */
export async function postBotWake(env: Env, event: BotWakeEvent): Promise<void> {
  const urlRaw = env.BOT_WAKE_URL?.trim() ?? "";
  const secret = env.BOT_WAKE_SECRET?.trim() ?? "";
  if (!urlRaw && !secret) return;
  if (!urlRaw || !secret) {
    log("error", "bot_wake_misconfigured", { hasUrl: Boolean(urlRaw), hasSecret: Boolean(secret) });
    return;
  }
  let url: URL;
  try {
    url = new URL(urlRaw);
  } catch {
    log("error", "bot_wake_bad_url", {});
    return;
  }
  if (url.protocol !== "https:") {
    log("error", "bot_wake_not_https", {});
    return;
  }
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      log("error", "bot_wake_rejected", { status: response.status, type: event.type });
    }
    await response.body?.cancel().catch(() => undefined);
  } catch (error) {
    log("error", "bot_wake_failed", {
      type: event.type,
      name: error instanceof Error ? error.name : "Error",
    });
  }
}

export function queueImageWake(
  env: Env,
  input: { lineUserId: string; orderId: string | null; photoId: string | null; ts: string; eventId?: string },
): Promise<void> {
  let slot = pending.get(input.lineUserId);
  if (!slot) {
    let finish = () => {};
    const done = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const delay = windowMs;
    slot = {
      lineUserId: input.lineUserId,
      orderId: input.orderId,
      photoIds: [],
      ts: input.ts,
      firstEventId: input.eventId ?? null,
      env,
      timer: setTimeout(() => {
        void flushImageWake(input.lineUserId);
      }, delay),
      done,
      finish,
    };
    pending.set(input.lineUserId, slot);
  }
  slot.photoIds.push(input.photoId);
  if (input.orderId) slot.orderId = input.orderId;
  slot.ts = input.ts;
  return slot.done;
}

export function noteImageOrder(lineUserId: string, orderId: string | null): void {
  const slot = pending.get(lineUserId);
  if (slot && orderId) slot.orderId = orderId;
}

export function imageWakeDone(lineUserId: string): Promise<void> {
  return pending.get(lineUserId)?.done ?? Promise.resolve();
}

export async function flushImageWake(lineUserId: string): Promise<void> {
  const slot = pending.get(lineUserId);
  if (!slot) return;
  clearTimeout(slot.timer);
  pending.delete(lineUserId);
  try {
    await postBotWake(slot.env, {
      type: "line.message",
      order_id: slot.orderId,
      line_user_id: slot.lineUserId,
      message: imageWakeMessage(slot.photoIds),
      ts: slot.ts,
      ...(slot.firstEventId ? { event_id: "line-images:" + slot.firstEventId } : {}),
    });
  } finally {
    slot.finish();
  }
}
