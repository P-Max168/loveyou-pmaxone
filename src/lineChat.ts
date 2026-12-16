import { nowIso } from "./db.ts";
import { log } from "./log.ts";

export type LineContact = {
  oaUserId: string;
  userId: string | null;
  applicationId: string | null;
  canPush: boolean;
};

export type LineMessageRow = {
  id: string;
  oa_user_id: string;
  direction: "in" | "out";
  event_type: string;
  message_type: string;
  text: string | null;
  photo_id: string | null;
  application_id: string | null;
  created_at: string;
};

/** An order found by its public code, with the login that placed it. */
export type CodeOrder = {
  id: string;
  userId: string;
  oaLineUserId?: string | null;
  ownerProvider?: string | null;
  ownerSub?: string | null;
};

export type StoredImage = {
  oaUserId: string;
  userId: string | null;
  applicationId: string | null;
  bytes: Uint8Array;
  contentType: string;
  lineMessageId: string | null;
  eventType: string;
  ts: string;
};

type ContactSql = {
  oa_user_id: string;
  user_id: string | null;
  application_id: string | null;
  can_push: number;
};

function mapContact(row: ContactSql): LineContact {
  return {
    oaUserId: row.oa_user_id,
    userId: row.user_id,
    applicationId: row.application_id,
    canPush: row.can_push === 1,
  };
}

export async function claimLineEvent(db: D1Database, eventId: string): Promise<boolean> {
  try {
    await db.prepare("INSERT INTO line_event_receipts (event_id, created_at) VALUES (?, ?)").bind(eventId, nowIso()).run();
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/UNIQUE/i.test(message)) return false;
    throw error;
  }
}

/** Drop a receipt when storing the event failed, so a replay can try again. */
export async function releaseLineEvent(db: D1Database, eventId: string): Promise<void> {
  await db.prepare("DELETE FROM line_event_receipts WHERE event_id = ?").bind(eventId).run();
}

export async function findLineLoginUser(db: D1Database, sub: string): Promise<{ id: string } | null> {
  return db
    .prepare("SELECT id FROM users WHERE provider = 'line' AND provider_user_id = ?")
    .bind(sub)
    .first<{ id: string }>();
}

export async function findOrderByCode(
  db: D1Database,
  code: string,
): Promise<CodeOrder | null> {
  const row = await db
    .prepare(
      `SELECT a.id, a.user_id, a.oa_line_user_id, u.provider, u.provider_user_id
       FROM applications a JOIN users u ON u.id = a.user_id
       WHERE a.public_code = ?`,
    )
    .bind(code)
    .first<{ id: string; user_id: string; oa_line_user_id: string | null; provider: string | null; provider_user_id: string | null }>();
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    oaLineUserId: row.oa_line_user_id ?? null,
    ownerProvider: row.provider ?? null,
    ownerSub: row.provider_user_id ?? null,
  };
}

export async function latestOrderId(db: D1Database, userId: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT id FROM applications WHERE user_id = ? ORDER BY created_at DESC LIMIT 1")
    .bind(userId)
    .first<{ id: string }>();
  return row?.id ?? null;
}

export async function getLineContact(db: D1Database, oaUserId: string): Promise<LineContact | null> {
  const row = await db
    .prepare("SELECT oa_user_id, user_id, application_id, can_push FROM line_contacts WHERE oa_user_id = ?")
    .bind(oaUserId)
    .first<ContactSql>();
  return row ? mapContact(row) : null;
}

export async function findContactByUserId(db: D1Database, userId: string): Promise<LineContact | null> {
  const row = await db
    .prepare(
      `SELECT oa_user_id, user_id, application_id, can_push
       FROM line_contacts WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1`,
    )
    .bind(userId)
    .first<ContactSql>();
  return row ? mapContact(row) : null;
}

export async function findContactByApplication(db: D1Database, applicationId: string): Promise<LineContact | null> {
  const row = await db
    .prepare(
      `SELECT oa_user_id, user_id, application_id, can_push
       FROM line_contacts WHERE application_id = ? ORDER BY updated_at DESC LIMIT 1`,
    )
    .bind(applicationId)
    .first<ContactSql>();
  return row ? mapContact(row) : null;
}

export async function saveLineContact(db: D1Database, contact: LineContact): Promise<void> {
  const now = nowIso();
  await db
    .prepare(
      `INSERT INTO line_contacts (oa_user_id, user_id, application_id, can_push, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(oa_user_id) DO UPDATE SET
         user_id = excluded.user_id,
         application_id = excluded.application_id,
         can_push = excluded.can_push,
         updated_at = excluded.updated_at`,
    )
    .bind(contact.oaUserId, contact.userId, contact.applicationId, contact.canPush ? 1 : 0, now, now)
    .run();
}

export async function markOrderLineUser(db: D1Database, applicationId: string, oaUserId: string): Promise<void> {
  await db
    .prepare(
      "UPDATE applications SET oa_line_user_id = ?, updated_at = ? WHERE id = ? AND (oa_line_user_id IS NULL OR oa_line_user_id = ?)",
    )
    .bind(oaUserId, nowIso(), applicationId, oaUserId)
    .run();
}

export async function addLineMessage(
  db: D1Database,
  message: {
    id: string;
    oaUserId: string;
    direction: "in" | "out";
    eventType: string;
    messageType: string;
    text: string | null;
    photoId: string | null;
    r2Key: string | null;
    contentType: string | null;
    sizeBytes: number | null;
    lineMessageId: string | null;
    applicationId: string | null;
    createdAt: string;
  },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO line_messages (
         id, oa_user_id, direction, event_type, message_type, text, photo_id, r2_key,
         content_type, size_bytes, line_message_id, application_id, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      message.id,
      message.oaUserId,
      message.direction,
      message.eventType,
      message.messageType,
      message.text,
      message.photoId,
      message.r2Key,
      message.contentType,
      message.sizeBytes,
      message.lineMessageId,
      message.applicationId,
      message.createdAt,
    )
    .run();
}

export async function listLineMessages(db: D1Database, oaUserId: string, limit = 50): Promise<LineMessageRow[]> {
  const result = await db
    .prepare(
      `SELECT id, oa_user_id, direction, event_type, message_type, text, photo_id, application_id, created_at
       FROM line_messages WHERE oa_user_id = ? ORDER BY created_at DESC LIMIT ?`,
    )
    .bind(oaUserId, limit)
    .all<LineMessageRow>();
  return (result.results ?? []).slice().reverse();
}

export async function saveInboundImage(
  env: { DB: D1Database; PHOTOS: R2Bucket },
  image: StoredImage,
): Promise<string | null> {
  const photoId = crypto.randomUUID();
  const owner = image.userId ?? `line:${image.oaUserId}`;
  const key = image.userId ? `photos/${image.userId}/${photoId}` : `line/${image.oaUserId}/${photoId}`;
  try {
    await env.PHOTOS.put(key, image.bytes, { httpMetadata: { contentType: image.contentType } });
    await env.DB.prepare(
      `INSERT INTO photos (id, user_id, application_id, r2_key, content_type, size_bytes, original_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'line', ?)`,
    )
      .bind(photoId, owner, image.applicationId, key, image.contentType, image.bytes.byteLength, image.ts)
      .run();
    await addLineMessage(env.DB, {
      id: crypto.randomUUID(),
      oaUserId: image.oaUserId,
      direction: "in",
      eventType: image.eventType,
      messageType: "image",
      text: null,
      photoId,
      r2Key: key,
      contentType: image.contentType,
      sizeBytes: image.bytes.byteLength,
      lineMessageId: image.lineMessageId,
      applicationId: image.applicationId,
      createdAt: image.ts,
    });
  } catch (error) {
    await env.PHOTOS.delete(key).catch(() => undefined);
    await env.DB.prepare("DELETE FROM photos WHERE id = ?").bind(photoId).run().catch(() => undefined);
    log("error", "line_image_store_failed", { name: error instanceof Error ? error.name : "Error" });
    return null;
  }
  return photoId;
}

/** Point earlier unlinked LINE photos at the order once we know which one it is. */
export async function attachLooseImages(
  db: D1Database,
  oaUserId: string,
  applicationId: string,
  userId: string,
): Promise<void> {
  await db
    .prepare(
      `UPDATE photos SET user_id = ?, application_id = ?
       WHERE application_id IS NULL
         AND id IN (
           SELECT photo_id FROM line_messages
           WHERE oa_user_id = ? AND photo_id IS NOT NULL AND application_id IS NULL
         )`,
    )
    .bind(userId, applicationId, oaUserId)
    .run();
  await db
    .prepare("UPDATE line_messages SET application_id = ? WHERE oa_user_id = ? AND application_id IS NULL")
    .bind(applicationId, oaUserId)
    .run();
}

export async function listBotOrders(
  db: D1Database,
  filters: { status: string; since: string },
  limit: number,
): Promise<Record<string, unknown>[]> {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (filters.status) {
    where.push("a.status = ?");
    binds.push(filters.status);
  }
  if (filters.since) {
    where.push("a.updated_at >= ?");
    binds.push(filters.since);
  }
  const sql = `SELECT
      a.id, a.public_code, a.status, a.character_type, a.sticker_count, a.animated,
      a.extra_caption_languages, a.price_baht, a.oa_line_user_id, a.contact_line_id,
      a.contact_phone, a.created_at, a.updated_at, u.display_name
    FROM applications a
    JOIN users u ON u.id = a.user_id
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
    ORDER BY a.updated_at DESC
    LIMIT ?`;
  binds.push(limit);
  const result = await db
    .prepare(sql)
    .bind(...binds)
    .all<Record<string, unknown>>();
  return result.results ?? [];
}

export function appendAdminMemo(existing: string | null, note: string, now: string): string {
  const line = `[${now}] ${note.trim()}`;
  const merged = existing && existing.trim() ? `${existing.trim()}\n${line}` : line;
  if (merged.length <= 2000) return merged;
  return merged.slice(merged.length - 2000);
}

export async function setOrderStatus(
  db: D1Database,
  id: string,
  status: string,
  memo: string | null,
  from: string,
): Promise<boolean> {
  const result = await db
    .prepare("UPDATE applications SET status = ?, admin_memo = ?, updated_at = ? WHERE id = ? AND status = ?")
    .bind(status, memo, nowIso(), id, from)
    .run();
  return (result.meta?.changes ?? 0) === 1;
}

export type BotAssetRow = {
  id: string;
  application_id: string;
  r2_key: string;
  content_type: string;
  size_bytes: number;
  created_at: string;
};

export async function insertBotAsset(
  db: D1Database,
  asset: { id: string; applicationId: string; r2Key: string; sizeBytes: number },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO bot_assets (id, application_id, r2_key, content_type, size_bytes, created_at)
       VALUES (?, ?, ?, 'image/png', ?, ?)`,
    )
    .bind(asset.id, asset.applicationId, asset.r2Key, asset.sizeBytes, nowIso())
    .run();
}

export async function getBotAsset(db: D1Database, id: string): Promise<BotAssetRow | null> {
  return db.prepare("SELECT * FROM bot_assets WHERE id = ?").bind(id).first<BotAssetRow>();
}

/** LINE content API. messageId is the id on a message event, not the user id. */
export function lineContentUrl(messageId: string): string {
  return `https://api-data.line.me/v2/bot/message/${encodeURIComponent(messageId)}/content`;
}

const LINE_MESSAGE_ID = /^[0-9]{1,40}$/;
const MAX_LINE_IMAGE_BYTES = 10 * 1024 * 1024;

export async function downloadLineContent(
  token: string,
  messageId: string,
): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  if (!LINE_MESSAGE_ID.test(messageId)) return null;
  let response: Response;
  try {
    response = await fetch(lineContentUrl(messageId), {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return null;
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    return null;
  }
  const declared = Number(response.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_LINE_IMAGE_BYTES) {
    await response.body?.cancel().catch(() => undefined);
    return null;
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_LINE_IMAGE_BYTES) return null;
  const contentType = (response.headers.get("content-type") ?? "application/octet-stream").split(";")[0].trim();
  return { bytes, contentType };
}
