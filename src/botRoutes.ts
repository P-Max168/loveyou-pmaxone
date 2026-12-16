import { Hono, type Context } from "hono";
import { botAuthStatus } from "./botAuth.ts";
import { BOT_RATE, allowRequest, botRateKind } from "./botRate.ts";
import { parseOutbound, sendToCustomer, type OutboundMessage } from "./botSend.ts";
import { getApplication, listApplicationPhotos, nowIso, type ApplicationRow } from "./db.ts";
import { publicBase } from "./http.ts";
import {
  addLineMessage,
  appendAdminMemo,
  attachLooseImages,
  findContactByApplication,
  getBotAsset,
  getLineContact,
  insertBotAsset,
  listBotOrders,
  listLineMessages,
  markOrderLineUser,
  saveLineContact,
  setOrderStatus,
} from "./lineChat.ts";
import { LINE_USER_ID, pushLineTestNotice } from "./lineNotify.ts";
import { rangedR2Response } from "./range.ts";
import { log } from "./log.ts";
import { assetSignatureOk, signedAssetPath, signedPhotoPath } from "./media.ts";
import { sniffImage } from "./photos.ts";
import { canTransition, isStatus, nextStatuses } from "./status.ts";

type BotEnv = { Bindings: Env };

export const botApp = new Hono<BotEnv>();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** LINE preview images must be 1MB or smaller. This upload is used as both original and preview. */
export const MAX_BOT_PNG_BYTES = 1_000_000;

botApp.onError((error, c) => {
  log("error", "bot_api_failed", { name: error.name });
  return c.json({ ok: false, error: "internal" }, 500);
});

botApp.use("*", async (c, next) => {
  const verdict = await botAuthStatus(c.req.header("authorization"), c.env.BOT_API_KEY);
  if (verdict === "unset") return c.json({ ok: false, error: "not_found" }, 404);
  const ip = c.req.header("cf-connecting-ip") ?? "unknown";
  const now = Date.now();
  if (verdict === "denied") {
    if (!allowRequest(`anon:${ip}`, now, BOT_RATE.anon.limit, BOT_RATE.anon.windowMs)) {
      return rateLimited(c);
    }
    return c.json({ ok: false, error: "unauthorized" }, 401);
  }
  const kind = botRateKind(c.req.method, c.req.path);
  const rule = BOT_RATE[kind];
  if (!allowRequest(`${kind}:${ip}`, now, rule.limit, rule.windowMs)) return rateLimited(c);
  await next();
});

botApp.notFound((c) => c.json({ ok: false, error: "not_found" }, 404));

botApp.get("/orders", async (c) => {
  const status = c.req.query("status") ?? "";
  if (status && !isStatus(status)) return c.json({ ok: false, error: "bad_status" }, 400);
  const sinceRaw = c.req.query("since") ?? "";
  let since = "";
  if (sinceRaw) {
    const parsed = Date.parse(sinceRaw);
    if (!Number.isFinite(parsed)) return c.json({ ok: false, error: "bad_since" }, 400);
    since = new Date(parsed).toISOString();
  }
  const rows = await listBotOrders(c.env.DB, { status, since }, 50);
  return c.json({
    ok: true,
    orders: rows.map((row) => ({
      id: row.id,
      public_code: row.public_code ?? null,
      status: row.status,
      character_type: row.character_type,
      sticker_count: row.sticker_count,
      animated: row.animated === 1 || row.animated === true,
      extra_caption_languages: row.extra_caption_languages,
      price_baht: row.price_baht,
      line_user_id: row.oa_line_user_id ?? null,
      display_name: row.display_name ?? null,
      contact_line_id: row.contact_line_id ?? null,
      contact_phone: row.contact_phone ?? null,
      created_at: row.created_at,
      updated_at: row.updated_at,
    })),
  });
});

botApp.get("/orders/:id", async (c) => {
  const id = c.req.param("id");
  if (!UUID.test(id)) return c.json({ ok: false, error: "order_not_found" }, 404);
  const row = await getApplication(c.env.DB, id);
  if (!row) return c.json({ ok: false, error: "order_not_found" }, 404);
  const photos = await listApplicationPhotos(c.env.DB, row.id);
  const listed = [];
  for (const photo of photos) {
    const path = c.env.SESSION_SECRET ? await signedPhotoPath(c.env.SESSION_SECRET, photo.id) : null;
    listed.push({
      id: photo.id,
      content_type: photo.content_type,
      size_bytes: photo.size_bytes,
      created_at: photo.created_at,
      url: path ? absolute(c, path) : null,
    });
  }
  let lineUserId = row.oa_line_user_id;
  if (!lineUserId) {
    const contact = await findContactByApplication(c.env.DB, row.id);
    lineUserId = contact?.oaUserId ?? null;
  }
  return c.json({ ok: true, order: orderJson(row, lineUserId, listed) });
});

botApp.get("/conversations/:lineUserId", async (c) => {
  const lineUserId = c.req.param("lineUserId");
  if (!LINE_USER_ID.test(lineUserId)) return c.json({ ok: false, error: "bad_line_user_id" }, 400);
  const contact = await getLineContact(c.env.DB, lineUserId);
  const messages = await listLineMessages(c.env.DB, lineUserId, 50);
  const listed = [];
  for (const message of messages) {
    const path =
      message.photo_id && c.env.SESSION_SECRET ? await signedPhotoPath(c.env.SESSION_SECRET, message.photo_id) : null;
    listed.push({
      id: message.id,
      direction: message.direction,
      event_type: message.event_type,
      message_type: message.message_type,
      text: message.text,
      photo_id: message.photo_id,
      url: path ? absolute(c, path) : null,
      created_at: message.created_at,
    });
  }
  let order: Record<string, unknown> | null = null;
  if (contact?.applicationId) {
    const row = await getApplication(c.env.DB, contact.applicationId);
    if (row) {
      order = {
        id: row.id,
        public_code: row.public_code,
        status: row.status,
        line_user_id: row.oa_line_user_id ?? lineUserId,
      };
    }
  }
  return c.json({
    ok: true,
    line_user_id: lineUserId,
    can_push: contact?.canPush ?? false,
    order,
    messages: listed,
  });
});

botApp.post("/notify-test", async (c) => {
  const result = await pushLineTestNotice(c.env);
  const body = {
    ok: result.ok,
    error: result.error,
    token_status: result.tokenStatus,
    results: result.results.map((item) => ({ line_user_id: item.lineUserId, status: item.status })),
  };
  if (result.ok) return c.json(body);
  if (result.error === "unset" || result.error === "no_recipients" || result.error === "incomplete") {
    return c.json(body, 409);
  }
  return c.json(body, 502);
});

botApp.post("/line/send", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ ok: false, error: "bad_body" }, 400);
  }
  const parsed = parseOutbound(body);
  if (!parsed.ok) return c.json({ ok: false, error: parsed.error }, 400);
  const contact = await getLineContact(c.env.DB, parsed.lineUserId);
  const base = publicBase(c.env.PUBLIC_BASE_URL, c.req.url);
  for (const message of contact?.canPush ? parsed.messages : []) {
    if (message.type !== "image") continue;
    const verdict = await imageAllowedFor(c.env, base, message.url, contact?.applicationId ?? null, parsed.lineUserId);
    if (verdict !== "ok") return c.json({ ok: false, error: verdict }, 403);
  }
  const sent = await sendToCustomer(c.env, contact, parsed.lineUserId, parsed.messages);
  if (!sent.ok) {
    const status = sent.status === 403 ? 403 : 502;
    return c.json({ ok: false, error: sent.error }, status);
  }
  await logOutbound(c.env.DB, parsed.lineUserId, contact?.applicationId ?? null, parsed.messages);
  log("info", "bot_send_ok", { lineUserId: parsed.lineUserId, count: parsed.messages.length });
  return c.json({ ok: true });
});

botApp.post("/orders/:id/status", async (c) => {
  const id = c.req.param("id");
  if (!UUID.test(id)) return c.json({ ok: false, error: "order_not_found" }, 404);
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ ok: false, error: "bad_body" }, 400);
  }
  if (!body || typeof body !== "object") return c.json({ ok: false, error: "bad_body" }, 400);
  const status = (body as { status?: unknown }).status;
  const note = (body as { note?: unknown }).note;
  if (typeof status !== "string" || !isStatus(status)) return c.json({ ok: false, error: "bad_status" }, 400);
  if (note !== undefined && note !== null && typeof note !== "string") return c.json({ ok: false, error: "bad_note" }, 400);
  if (typeof note === "string" && note.trim().length > 1000) return c.json({ ok: false, error: "bad_note" }, 400);
  const row = await getApplication(c.env.DB, id);
  if (!row) return c.json({ ok: false, error: "order_not_found" }, 404);
  if (!canTransition(row.status, status)) {
    return c.json({ ok: false, error: "transition", allowed: nextStatuses(row.status) }, 409);
  }
  const memo = typeof note === "string" && note.trim() ? appendAdminMemo(row.admin_memo, note, nowIso()) : row.admin_memo;
  const changed = await setOrderStatus(c.env.DB, id, status, memo, row.status);
  if (!changed) {
    const fresh = await getApplication(c.env.DB, id);
    return c.json({ ok: false, error: "transition", allowed: nextStatuses(fresh?.status ?? row.status) }, 409);
  }
  log("info", "bot_status_changed", { applicationId: id, from: row.status, to: status });
  return c.json({ ok: true, status, admin_memo: memo });
});

/**
 * Manual link after the owner has confirmed who placed the order. Chat codes link on their own
 * only for the order's LINE Login account, so Google-login orders and mismatches end up here.
 * Never moves an order that is already linked to someone else.
 */
botApp.post("/orders/:id/link", async (c) => {
  const id = c.req.param("id");
  if (!UUID.test(id)) return c.json({ ok: false, error: "order_not_found" }, 404);
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ ok: false, error: "bad_body" }, 400);
  }
  const lineUserId = body && typeof body === "object" ? (body as { line_user_id?: unknown }).line_user_id : undefined;
  if (typeof lineUserId !== "string" || !LINE_USER_ID.test(lineUserId)) {
    return c.json({ ok: false, error: "bad_line_user_id" }, 400);
  }
  const row = await getApplication(c.env.DB, id);
  if (!row) return c.json({ ok: false, error: "order_not_found" }, 404);
  if (row.oa_line_user_id && row.oa_line_user_id !== lineUserId) {
    return c.json({ ok: false, error: "already_linked" }, 409);
  }
  const contact = await getLineContact(c.env.DB, lineUserId);
  if (!contact) return c.json({ ok: false, error: "not_a_friend" }, 403);
  await markOrderLineUser(c.env.DB, id, lineUserId);
  const after = await getApplication(c.env.DB, id);
  if (after?.oa_line_user_id !== lineUserId) return c.json({ ok: false, error: "already_linked" }, 409);
  await saveLineContact(c.env.DB, { ...contact, userId: row.user_id, applicationId: id });
  await attachLooseImages(c.env.DB, lineUserId, id, row.user_id);
  log("info", "bot_order_linked", { applicationId: id, lineUserId });
  return c.json({ ok: true, order_id: id, line_user_id: lineUserId });
});

botApp.post("/orders/:id/assets", async (c) => {
  const id = c.req.param("id");
  if (!UUID.test(id)) return c.json({ ok: false, error: "order_not_found" }, 404);
  const row = await getApplication(c.env.DB, id);
  if (!row) return c.json({ ok: false, error: "order_not_found" }, 404);
  if (!c.env.SESSION_SECRET) return c.json({ ok: false, error: "unsigned" }, 500);
  const declared = Number(c.req.header("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BOT_PNG_BYTES + 256 * 1024) {
    return c.json({ ok: false, error: "too_large" }, 413);
  }
  const bytes = await readPng(c);
  if (bytes instanceof Response) return bytes;
  const sniffed = sniffImage(bytes.subarray(0, 16));
  if (sniffed !== "image/png") return c.json({ ok: false, error: "bad_type" }, 400);
  if (bytes.byteLength > MAX_BOT_PNG_BYTES) return c.json({ ok: false, error: "too_large" }, 413);
  if (!pngLooksWhole(bytes)) return c.json({ ok: false, error: "bad_type" }, 400);
  const assetId = crypto.randomUUID();
  const key = `drafts/${id}/${assetId}.png`;
  try {
    await c.env.PHOTOS.put(key, bytes, { httpMetadata: { contentType: "image/png" } });
    await insertBotAsset(c.env.DB, { id: assetId, applicationId: id, r2Key: key, sizeBytes: bytes.byteLength });
  } catch (error) {
    await c.env.PHOTOS.delete(key).catch(() => undefined);
    log("error", "bot_asset_failed", { name: error instanceof Error ? error.name : "Error" });
    return c.json({ ok: false, error: "store_failed" }, 500);
  }
  const path = await signedAssetPath(c.env.SESSION_SECRET, assetId);
  const url = absolute(c, path);
  return c.json({
    ok: true,
    asset_id: assetId,
    url,
    preview_url: `${url}&preview=1`,
    content_type: "image/png",
    size_bytes: bytes.byteLength,
  });
});

export async function serveBotAsset(c: {
  env: Env;
  req: { raw: Request; param: (name: string) => string; query: (name: string) => string | undefined };
}): Promise<Response> {
  const id = c.req.param("id");
  const secret = c.env.SESSION_SECRET ?? "";
  const ok = await assetSignatureOk(secret, id, c.req.query("exp") ?? "", c.req.query("sig") ?? "");
  if (!ok) return new Response(null, { status: 404 });
  const asset = await getBotAsset(c.env.DB, id);
  if (!asset || asset.content_type !== "image/png") return new Response(null, { status: 404 });
  const ranged = await rangedR2Response(c.env.PHOTOS, asset.r2_key, c.req.raw, {
    contentType: "image/png",
    disposition: 'inline; filename="draft.png"',
    cacheControl: "public, max-age=600",
  });
  if (!ranged) return new Response(null, { status: 404 });
  return ranged;
}

async function imageAllowedFor(
  env: Env,
  base: string,
  raw: string,
  applicationId: string | null,
  lineUserId: string,
): Promise<"ok" | "foreign_image" | "asset_not_for_recipient"> {
  const url = new URL(raw);
  if (url.origin !== new URL(base).origin) return "foreign_image";
  if (url.pathname.startsWith("/examples/")) return "ok";
  const match = /^\/media\/bot-assets\/([0-9a-f-]{36})$/i.exec(url.pathname);
  if (!match) return "foreign_image";
  const asset = await getBotAsset(env.DB, match[1]);
  if (!asset || !applicationId || asset.application_id !== applicationId) return "asset_not_for_recipient";
  const order = await getApplication(env.DB, applicationId);
  if (!order || (order.oa_line_user_id && order.oa_line_user_id !== lineUserId)) return "asset_not_for_recipient";
  return "ok";
}

/** Magic bytes, an IHDR chunk first, and an IEND chunk last. Not a full decoder. */
export function pngLooksWhole(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 8 + 25 + 12) return false;
  const tag = (at: number) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
  const ihdrLen = (bytes[8] << 24) | (bytes[9] << 16) | (bytes[10] << 8) | bytes[11];
  if (ihdrLen !== 13 || tag(12) !== "IHDR") return false;
  const end = bytes.byteLength - 12;
  const iendLen = (bytes[end] << 24) | (bytes[end + 1] << 16) | (bytes[end + 2] << 8) | bytes[end + 3];
  return iendLen === 0 && tag(end + 4) === "IEND";
}

function rateLimited(c: Context<BotEnv>): Response {
  c.header("retry-after", "60");
  return c.json({ ok: false, error: "rate_limited" }, 429);
}

function absolute(c: { req: { url: string }; env: Env }, path: string): string {
  return `${publicBase(c.env.PUBLIC_BASE_URL, c.req.url)}${path}`;
}

function orderJson(
  row: ApplicationRow,
  lineUserId: string | null,
  photos: { id: string; content_type: string; size_bytes: number; created_at: string; url: string | null }[],
) {
  return {
    id: row.id,
    public_code: row.public_code,
    user_id: row.user_id,
    status: row.status,
    character_type: row.character_type,
    sticker_count: row.sticker_count,
    animated: row.animated === 1,
    extra_caption_languages: row.extra_caption_languages,
    style_preference: row.style_preference,
    notes: row.notes,
    price_baht: row.price_baht,
    admin_memo: row.admin_memo,
    created_at: row.created_at,
    updated_at: row.updated_at,
    contact: {
      line_id: row.contact_line_id,
      phone: row.contact_phone,
      email: row.email,
      display_name: row.display_name,
      provider: row.provider,
      provider_user_id: row.provider_user_id,
    },
    line_user_id: lineUserId,
    photos,
  };
}

async function logOutbound(
  db: D1Database,
  lineUserId: string,
  applicationId: string | null,
  messages: OutboundMessage[],
): Promise<void> {
  const now = nowIso();
  for (const message of messages) {
    await addLineMessage(db, {
      id: crypto.randomUUID(),
      oaUserId: lineUserId,
      direction: "out",
      eventType: "message",
      messageType: message.type,
      text: message.type === "text" ? message.text : message.url,
      photoId: null,
      r2Key: null,
      contentType: message.type === "image" ? "image/png" : null,
      sizeBytes: null,
      lineMessageId: null,
      applicationId,
      createdAt: now,
    });
  }
}

async function readPng(c: { req: { header: (name: string) => string | undefined; arrayBuffer: () => Promise<ArrayBuffer>; formData: () => Promise<FormData> } }): Promise<Uint8Array | Response> {
  const type = c.req.header("content-type") ?? "";
  if (type.startsWith("multipart/form-data")) {
    const form = await c.req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return Response.json({ ok: false, error: "bad_type" }, { status: 400 });
    return new Uint8Array(await file.arrayBuffer());
  }
  return new Uint8Array(await c.req.arrayBuffer());
}
