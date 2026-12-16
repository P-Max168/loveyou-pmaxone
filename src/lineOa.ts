import { lineSignatureMatches } from "./crypto.ts";
import {
  flushImageWake,
  imageWakeDone,
  noteImageOrder,
  postBotWake,
  queueImageWake,
  type BotWakeEvent,
} from "./botWake.ts";
import {
  attachLooseImages,
  claimLineEvent,
  releaseLineEvent,
  downloadLineContent,
  findLineLoginUser,
  findOrderByCode,
  getLineContact,
  latestOrderId,
  markOrderLineUser,
  saveInboundImage,
  saveLineContact,
  addLineMessage,
  type CodeOrder,
  type LineContact,
  type StoredImage,
} from "./lineChat.ts";
import { codeOwnerVerdict, handleUnmatchedCode, type UnmatchedCode } from "./lineCodeGuard.ts";
import { decideLink } from "./lineLink.ts";
import { LINE_USER_ID } from "./lineNotify.ts";
import { resolveNotifyAccessToken } from "./lineToken.ts";
import { log } from "./log.ts";
import { orderCodesInText } from "./orderCode.ts";
import { sniffImage } from "./photos.ts";

const MAX_BODY_BYTES = 1_000_000;

export type ParsedOaEvent = {
  eventId: string;
  kind: "message" | "follow" | "unfollow";
  oaUserId: string;
  messageType: string;
  text: string | null;
  lineMessageId: string | null;
  ts: string;
};

export type OaStore = {
  claimEvent(eventId: string): Promise<boolean>;
  releaseEvent(eventId: string): Promise<void>;
  findLineLoginUser(sub: string): Promise<{ id: string } | null>;
  findOrderByCode(code: string): Promise<CodeOrder | null>;
  latestOrderId(userId: string): Promise<string | null>;
  getContact(oaUserId: string): Promise<LineContact | null>;
  saveContact(contact: LineContact): Promise<void>;
  markOrderLineUser(applicationId: string, oaUserId: string): Promise<void>;
  addMessage(message: {
    oaUserId: string;
    eventType: string;
    messageType: string;
    text: string | null;
    lineMessageId: string | null;
    applicationId: string | null;
    createdAt: string;
  }): Promise<void>;
  saveImage(image: StoredImage): Promise<string | null>;
  attachLooseImages(oaUserId: string, applicationId: string, userId: string): Promise<void>;
};

export function d1OaStore(env: { DB: D1Database; PHOTOS: R2Bucket }): OaStore {
  return {
    claimEvent: (eventId) => claimLineEvent(env.DB, eventId),
    releaseEvent: (eventId) => releaseLineEvent(env.DB, eventId),
    findLineLoginUser: (sub) => findLineLoginUser(env.DB, sub),
    findOrderByCode: (code) => findOrderByCode(env.DB, code),
    latestOrderId: (userId) => latestOrderId(env.DB, userId),
    getContact: (oaUserId) => getLineContact(env.DB, oaUserId),
    saveContact: (contact) => saveLineContact(env.DB, contact),
    markOrderLineUser: (applicationId, oaUserId) => markOrderLineUser(env.DB, applicationId, oaUserId),
    async addMessage(message) {
      await addLineMessage(env.DB, {
        id: crypto.randomUUID(),
        oaUserId: message.oaUserId,
        direction: "in",
        eventType: message.eventType,
        messageType: message.messageType,
        text: message.text,
        photoId: null,
        r2Key: null,
        contentType: null,
        sizeBytes: null,
        lineMessageId: message.lineMessageId,
        applicationId: message.applicationId,
        createdAt: message.createdAt,
      });
    },
    saveImage: (image) => saveInboundImage(env, image),
    attachLooseImages: (oaUserId, applicationId, userId) =>
      attachLooseImages(env.DB, oaUserId, applicationId, userId),
  };
}

function isoFrom(value: unknown): string {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n) || n <= 0) return new Date().toISOString();
  return new Date(n).toISOString();
}

function parseOne(event: unknown): ParsedOaEvent | null {
  if (!event || typeof event !== "object") return null;
  const row = event as Record<string, unknown>;
  const source = row.source;
  if (!source || typeof source !== "object") return null;
  if ((source as { type?: unknown }).type !== "user") return null;
  const userId = (source as { userId?: unknown }).userId;
  if (typeof userId !== "string" || !LINE_USER_ID.test(userId)) return null;
  const type = row.type;
  if (type !== "message" && type !== "follow" && type !== "unfollow") return null;
  const ts = isoFrom(row.timestamp);
  const webhookId = typeof row.webhookEventId === "string" ? row.webhookEventId.slice(0, 128) : "";
  if (type === "follow" || type === "unfollow") {
    return {
      eventId: webhookId || `${type}:${userId}:${ts}`,
      kind: type,
      oaUserId: userId,
      messageType: type,
      text: null,
      lineMessageId: null,
      ts,
    };
  }
  const message = row.message;
  if (!message || typeof message !== "object") return null;
  const messageType = (message as { type?: unknown }).type;
  if (typeof messageType !== "string" || !messageType) return null;
  const rawId = (message as { id?: unknown }).id;
  const lineMessageId = typeof rawId === "string" ? rawId.slice(0, 64) : null;
  const text =
    messageType === "text" && typeof (message as { text?: unknown }).text === "string"
      ? (message as { text: string }).text.slice(0, 5000)
      : null;
  return {
    eventId: webhookId || (lineMessageId ? `m:${lineMessageId}` : `message:${userId}:${ts}:${messageType}`),
    kind: "message",
    oaUserId: userId,
    messageType: messageType.slice(0, 40),
    text,
    lineMessageId,
    ts,
  };
}

/** 1:1 user events only. Group and room sources are dropped. */
export function readOaEvents(payload: unknown): ParsedOaEvent[] {
  if (!payload || typeof payload !== "object") return [];
  const events = (payload as { events?: unknown }).events;
  if (!Array.isArray(events)) return [];
  const parsed: ParsedOaEvent[] = [];
  for (const event of events) {
    const one = parseOne(event);
    if (one) parsed.push(one);
  }
  return parsed.slice(0, 100);
}

export function wakeSummary(event: ParsedOaEvent, photoId: string | null): string {
  if (event.kind === "follow") return "follow";
  if (event.kind === "unfollow") return "unfollow";
  if (event.messageType === "image") return photoId ? `image:${photoId}` : "image";
  if (event.messageType === "text") return collapse(event.text ?? "");
  return event.messageType;
}

function collapse(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= 500) return flat;
  return `${flat.slice(0, 499)}…`;
}

async function resolveLink(store: OaStore, oaUserId: string, text: string | null) {
  const existing = await store.getContact(oaUserId);
  const codes = text ? orderCodesInText(text) : [];
  const codeHits = [];
  const unmatched: UnmatchedCode[] = [];
  for (const code of codes) {
    const order = await store.findOrderByCode(code);
    if (!order) continue;
    // A code is not proof of ownership. It links only when the sender is the order's own
    // LINE Login account (same provider, so sub == OA userId) and the order is not linked elsewhere.
    const verdict = codeOwnerVerdict(order, oaUserId);
    if (verdict !== "ok") {
      unmatched.push({ code, applicationId: order.id, reason: verdict });
      log("warn", "oa_code_unmatched", { oaUserId, applicationId: order.id, reason: verdict });
      continue;
    }
    codeHits.push({ code, applicationId: order.id, userId: order.userId });
  }
  const login = await store.findLineLoginUser(oaUserId);
  const latest = login ? await store.latestOrderId(login.id) : null;
  const decision = decideLink({
    codes,
    codeHits,
    loginUserId: login?.id ?? null,
    latestApplicationId: latest,
    existing: existing ? { applicationId: existing.applicationId, userId: existing.userId } : null,
  });
  return { ...decision, unmatched };
}

async function readLineImage(
  env: Env,
  messageId: string | null,
): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  if (!messageId || !/^[0-9]{1,40}$/.test(messageId)) return null;
  const access = await resolveNotifyAccessToken(env, Date.now());
  if (!access.ok) return null;
  const downloaded = await downloadLineContent(access.token, messageId);
  if (!downloaded) return null;
  const sniffed = sniffImage(downloaded.bytes.subarray(0, 16));
  if (sniffed !== "image/jpeg" && sniffed !== "image/png" && sniffed !== "image/webp") return null;
  return { bytes: downloaded.bytes, contentType: sniffed };
}

export async function ingestOaEvents(env: Env, store: OaStore, events: ParsedOaEvent[]): Promise<void> {
  const imageUsers = new Set<string>();
  for (const event of events) {
    const fresh = await store.claimEvent(event.eventId);
    if (!fresh) continue;
    try {
      await storeOaEvent(env, store, event, imageUsers);
    } catch (error) {
      await store.releaseEvent(event.eventId).catch(() => undefined);
      throw error;
    }
  }
  await Promise.all([...imageUsers].map((userId) => imageWakeDone(userId)));
}

async function storeOaEvent(
  env: Env,
  store: OaStore,
  event: ParsedOaEvent,
  imageUsers: Set<string>,
): Promise<void> {
    const link = await resolveLink(store, event.oaUserId, event.text);
    const canPush = event.kind === "unfollow" ? false : true;
    await store.saveContact({
      oaUserId: event.oaUserId,
      userId: link.userId,
      applicationId: link.applicationId,
      canPush,
    });
    if (link.applicationId && link.userId && (link.reason === "order_code" || link.reason === "login_sub")) {
      await store.markOrderLineUser(link.applicationId, event.oaUserId);
      await store.attachLooseImages(event.oaUserId, link.applicationId, link.userId);
    }
    if (event.kind === "message" && event.messageType === "image") {
      const image = await readLineImage(env, event.lineMessageId);
      let photoId: string | null = null;
      if (image) {
        photoId = await store.saveImage({
          oaUserId: event.oaUserId,
          userId: link.userId,
          applicationId: link.applicationId,
          bytes: image.bytes,
          contentType: image.contentType,
          lineMessageId: event.lineMessageId,
          eventType: "message",
          ts: event.ts,
        });
      }
      if (!photoId) {
        await store.addMessage({
          oaUserId: event.oaUserId,
          eventType: "message",
          messageType: "image",
          text: null,
          lineMessageId: event.lineMessageId,
          applicationId: link.applicationId,
          createdAt: event.ts,
        });
      }
      queueImageWake(env, {
        lineUserId: event.oaUserId,
        orderId: link.applicationId,
        photoId,
        ts: event.ts,
        eventId: event.eventId,
      });
      imageUsers.add(event.oaUserId);
      log("info", "oa_message_stored", {
        oaUserId: event.oaUserId,
        messageType: "image",
        linked: Boolean(link.applicationId),
      });
      return;
    }
    await store.addMessage({
      oaUserId: event.oaUserId,
      eventType: event.kind,
      messageType: event.messageType,
      text: event.text,
      lineMessageId: event.lineMessageId,
      applicationId: link.applicationId,
      createdAt: event.ts,
    });
    if (link.reason !== "order_code" && link.unmatched.length > 0) {
      await handleUnmatchedCode(env, { oaUserId: event.oaUserId, text: event.text ?? "", unmatched: link.unmatched });
    }
    noteImageOrder(event.oaUserId, link.applicationId);
    await flushImageWake(event.oaUserId);
    const wake: BotWakeEvent = {
      type: "line.message",
      order_id: link.applicationId,
      line_user_id: event.oaUserId,
      message: wakeSummary(event, null),
      ts: event.ts,
      event_id: "line:" + event.eventId,
    };
    await postBotWake(env, wake);
    log("info", "oa_message_stored", {
      oaUserId: event.oaUserId,
      messageType: event.messageType,
      linked: Boolean(link.applicationId),
    });
}

/**
 * Translator forwards the raw LINE webhook body and the original x-line-signature.
 * The channel webhook URL stays on pmaxlab-oa-translator.
 */
export async function handleOaEvents(
  request: Request,
  env: Env,
  ctx: { waitUntil(promise: Promise<unknown>): void },
): Promise<Response> {
  const secret = env.LINE_NOTIFY_CHANNEL_SECRET?.trim() ?? "";
  if (!secret) {
    log("warn", "oa_events_skipped", { reason: "unset" });
    return new Response(null, { status: 404 });
  }
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return new Response(null, { status: 413 });
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > MAX_BODY_BYTES) return new Response(null, { status: 413 });
  const ok = await lineSignatureMatches(secret, bytes, request.headers.get("x-line-signature") ?? "");
  if (!ok) {
    log("warn", "oa_events_bad_signature", {});
    return new Response(null, { status: 401 });
  }
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    log("warn", "oa_events_bad_json", {});
    return new Response(null, { status: 200 });
  }
  const events = readOaEvents(payload);
  if (events.length === 0) return new Response(null, { status: 200 });
  const task = (async () => {
    if (!env.DB || !env.PHOTOS) {
      log("error", "oa_events_unbound", {});
      return;
    }
    await ingestOaEvents(env, d1OaStore(env), events);
  })().catch((error: unknown) => {
    log("error", "oa_events_failed", { name: error instanceof Error ? error.name : "Error" });
  });
  try {
    ctx.waitUntil(task);
  } catch (error) {
    log("error", "oa_events_schedule_failed", { name: error instanceof Error ? error.name : "Error" });
  }
  return new Response(null, { status: 200 });
}
