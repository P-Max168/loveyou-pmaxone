import type { CharacterType } from "./photos.ts";
import type { StickerCount } from "./pricing.ts";
import type { Status } from "./status.ts";

export type UserRow = {
  id: string;
  provider: "line" | "google";
  provider_user_id: string;
  email: string | null;
  display_name: string | null;
  picture_url: string | null;
  created_at: string;
  updated_at: string;
};

export type SessionRow = {
  id: string;
  user_id: string;
  csrf_token: string;
  expires_at: string;
  created_at: string;
};

export type ApplicationRow = {
  id: string;
  user_id: string;
  character_type: CharacterType;
  sticker_count: number;
  animated: number;
  extra_caption_languages: number;
  style_preference: string;
  notes: string | null;
  contact_line_id: string | null;
  contact_phone: string | null;
  price_baht: number;
  status: Status;
  admin_memo: string | null;
  public_code: string | null;
  oa_line_user_id: string | null;
  created_at: string;
  updated_at: string;
  display_name: string | null;
  email: string | null;
  provider: "line" | "google" | null;
  provider_user_id: string | null;
};

export type PhotoRow = {
  id: string;
  user_id: string;
  application_id: string | null;
  r2_key: string;
  content_type: string;
  size_bytes: number;
  original_name: string | null;
  created_at: string;
};

export function nowIso(): string {
  return new Date().toISOString();
}

type JoinedSession = UserRow & {
  session_id: string;
  csrf_token: string;
  expires_at: string;
  session_created_at: string;
};

export async function loadSession(
  db: D1Database,
  sessionId: string,
): Promise<{ user: UserRow; session: SessionRow } | null> {
  const row = await db
    .prepare(
      `SELECT
         s.id AS session_id,
         s.csrf_token,
         s.expires_at,
         s.created_at AS session_created_at,
         u.id,
         u.provider,
         u.provider_user_id,
         u.email,
         u.display_name,
         u.picture_url,
         u.created_at,
         u.updated_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.id = ?`,
    )
    .bind(sessionId)
    .first<JoinedSession>();
  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    await db.prepare("DELETE FROM sessions WHERE id = ?").bind(sessionId).run();
    return null;
  }
  return {
    user: {
      id: row.id,
      provider: row.provider,
      provider_user_id: row.provider_user_id,
      email: row.email,
      display_name: row.display_name,
      picture_url: row.picture_url,
      created_at: row.created_at,
      updated_at: row.updated_at,
    },
    session: {
      id: row.session_id,
      user_id: row.id,
      csrf_token: row.csrf_token,
      expires_at: row.expires_at,
      created_at: row.session_created_at,
    },
  };
}

export async function createSession(db: D1Database, userId: string, sessionId: string, csrf: string): Promise<void> {
  const now = nowIso();
  const expires = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString();
  await db
    .prepare("INSERT INTO sessions (id, user_id, csrf_token, expires_at, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(sessionId, userId, csrf, expires, now)
    .run();
}

export async function deleteSession(db: D1Database, sessionId: string): Promise<void> {
  await db.prepare("DELETE FROM sessions WHERE id = ?").bind(sessionId).run();
}

export async function upsertUser(
  db: D1Database,
  user: {
    id: string;
    provider: "line" | "google";
    providerUserId: string;
    email: string | null;
    displayName: string | null;
    pictureUrl: string | null;
  },
): Promise<string> {
  const now = nowIso();
  const row = await db
    .prepare(
      `INSERT INTO users (id, provider, provider_user_id, email, display_name, picture_url, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(provider, provider_user_id) DO UPDATE SET
         email = excluded.email,
         display_name = excluded.display_name,
         picture_url = excluded.picture_url,
         updated_at = excluded.updated_at
       RETURNING id`,
    )
    .bind(user.id, user.provider, user.providerUserId, user.email, user.displayName, user.pictureUrl, now, now)
    .first<{ id: string }>();
  if (!row) throw new Error("user_upsert_failed");
  return row.id;
}

export async function saveOauthState(
  db: D1Database,
  state: {
    state: string;
    provider: "line" | "google";
    nonce: string;
    redirectTo: string;
    browserTokenHash: string;
  },
): Promise<void> {
  const now = nowIso();
  const expires = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  await db.prepare("DELETE FROM oauth_states WHERE expires_at < ?").bind(now).run();
  await db
    .prepare(
      `INSERT INTO oauth_states (state, provider, nonce, redirect_to, browser_token_hash, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(state.state, state.provider, state.nonce, state.redirectTo, state.browserTokenHash, expires, now)
    .run();
}

export async function consumeOauthState(
  db: D1Database,
  state: string,
  provider: "line" | "google",
): Promise<{ nonce: string; redirectTo: string; browserTokenHash: string } | null> {
  const row = await db
    .prepare(
      "SELECT nonce, redirect_to, browser_token_hash, expires_at, provider FROM oauth_states WHERE state = ?",
    )
    .bind(state)
    .first<{
      nonce: string;
      redirect_to: string;
      browser_token_hash: string;
      expires_at: string;
      provider: string;
    }>();
  await db.prepare("DELETE FROM oauth_states WHERE state = ?").bind(state).run();
  if (!row || row.provider !== provider) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) return null;
  return { nonce: row.nonce, redirectTo: row.redirect_to, browserTokenHash: row.browser_token_hash };
}

/** Every staged photo must be claimed by this statement. A zero-row update is not success. */
export function allPhotosClaimed(changes: number[], expected: number): boolean {
  return expected > 0 && changes.length === expected && changes.every((count) => count === 1);
}

export type NewApplication = {
  id: string;
  userId: string;
  characterType: CharacterType;
  stickerCount: StickerCount;
  animated: boolean;
  extraCaptionLanguages: number;
  stylePreference: string;
  notes: string | null;
  contactLineId: string | null;
  contactPhone: string | null;
  priceBaht: number;
  publicCode?: string | null;
  /** Version of /policy the customer agreed to. Stored with the time of agreement. */
  policyVersion: string;
};

export async function insertApplication(db: D1Database, app: NewApplication, photoIds: string[]): Promise<boolean> {
  const now = nowIso();
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO applications (
           id, user_id, character_type, sticker_count, animated, extra_caption_languages,
           style_preference, notes, contact_line_id, contact_phone, price_baht,
           consent_portrait, consent_rights, consent_copyright, consent_no_refund, consent_ownership,
           status, admin_memo, public_code, oa_line_user_id, created_at, updated_at,
           policy_version, policy_agreed_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 1, 1, 1, 'received', NULL, ?, NULL, ?, ?, ?, ?)`,
      )
      .bind(
        app.id,
        app.userId,
        app.characterType,
        app.stickerCount,
        app.animated ? 1 : 0,
        app.extraCaptionLanguages,
        app.stylePreference,
        app.notes,
        app.contactLineId,
        app.contactPhone,
        app.priceBaht,
        app.publicCode ?? null,
        now,
        now,
        app.policyVersion,
        now,
      ),
  ];
  for (const photoId of photoIds) {
    statements.push(
      db
        .prepare(
          "UPDATE photos SET application_id = ? WHERE id = ? AND user_id = ? AND application_id IS NULL",
        )
        .bind(app.id, photoId, app.userId),
    );
  }
  const results = await db.batch(statements);
  const changes = results.slice(1).map((result) => result.meta.changes ?? 0);
  if (allPhotosClaimed(changes, photoIds.length)) return true;
  await db.batch([
    db.prepare("UPDATE photos SET application_id = NULL WHERE application_id = ? AND user_id = ?").bind(app.id, app.userId),
    db.prepare("DELETE FROM applications WHERE id = ? AND user_id = ?").bind(app.id, app.userId),
  ]);
  return false;
}

const APP_SELECT = `SELECT
  a.id, a.user_id, a.character_type, a.sticker_count, a.animated, a.extra_caption_languages,
  a.style_preference, a.notes, a.contact_line_id, a.contact_phone, a.price_baht, a.status,
  a.admin_memo, a.public_code, a.oa_line_user_id, a.created_at, a.updated_at,
  u.display_name, u.email, u.provider, u.provider_user_id
FROM applications a
JOIN users u ON u.id = a.user_id`;

export async function listUserApplications(db: D1Database, userId: string): Promise<ApplicationRow[]> {
  const result = await db
    .prepare(`${APP_SELECT} WHERE a.user_id = ? ORDER BY a.created_at DESC LIMIT 50`)
    .bind(userId)
    .all<ApplicationRow>();
  return result.results ?? [];
}

export type AppFilters = {
  status?: string;
  characterType?: string;
  q?: string;
};

function likeTerm(q: string): string {
  const escaped = q.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
  return `%${escaped}%`;
}

export async function queryApplications(
  db: D1Database,
  filters: AppFilters,
  limit: number,
): Promise<ApplicationRow[]> {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (filters.status) {
    where.push("a.status = ?");
    binds.push(filters.status);
  }
  if (filters.characterType) {
    where.push("a.character_type = ?");
    binds.push(filters.characterType);
  }
  const q = filters.q?.trim() ?? "";
  if (q) {
    const like = likeTerm(q.slice(0, 80));
    where.push(
      `(a.id LIKE ? ESCAPE '\\' OR IFNULL(u.email,'') LIKE ? ESCAPE '\\' OR IFNULL(u.display_name,'') LIKE ? ESCAPE '\\' OR IFNULL(a.contact_line_id,'') LIKE ? ESCAPE '\\' OR IFNULL(a.contact_phone,'') LIKE ? ESCAPE '\\' OR IFNULL(a.notes,'') LIKE ? ESCAPE '\\' OR IFNULL(a.style_preference,'') LIKE ? ESCAPE '\\')`,
    );
    for (let i = 0; i < 7; i += 1) binds.push(like);
  }
  const sql = `${APP_SELECT} ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY a.created_at DESC LIMIT ?`;
  binds.push(limit);
  const result = await db
    .prepare(sql)
    .bind(...binds)
    .all<ApplicationRow>();
  return result.results ?? [];
}

export async function getApplication(db: D1Database, id: string): Promise<ApplicationRow | null> {
  return db.prepare(`${APP_SELECT} WHERE a.id = ?`).bind(id).first<ApplicationRow>();
}

export async function updateApplicationStatus(db: D1Database, id: string, status: Status): Promise<void> {
  await db
    .prepare("UPDATE applications SET status = ?, updated_at = ? WHERE id = ?")
    .bind(status, nowIso(), id)
    .run();
}

export async function updateApplicationMemo(db: D1Database, id: string, memo: string | null): Promise<void> {
  await db
    .prepare("UPDATE applications SET admin_memo = ?, updated_at = ? WHERE id = ?")
    .bind(memo, nowIso(), id)
    .run();
}

export async function insertPhoto(
  db: D1Database,
  photo: {
    id: string;
    userId: string;
    r2Key: string;
    contentType: string;
    sizeBytes: number;
    originalName: string | null;
  },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO photos (id, user_id, application_id, r2_key, content_type, size_bytes, original_name, created_at)
       VALUES (?, ?, NULL, ?, ?, ?, ?, ?)`,
    )
    .bind(photo.id, photo.userId, photo.r2Key, photo.contentType, photo.sizeBytes, photo.originalName, nowIso())
    .run();
}

export async function listOpenPhotos(db: D1Database, userId: string): Promise<PhotoRow[]> {
  const result = await db
    .prepare("SELECT * FROM photos WHERE user_id = ? AND application_id IS NULL ORDER BY created_at ASC")
    .bind(userId)
    .all<PhotoRow>();
  return result.results ?? [];
}

export async function listApplicationPhotos(db: D1Database, applicationId: string): Promise<PhotoRow[]> {
  const result = await db
    .prepare("SELECT * FROM photos WHERE application_id = ? ORDER BY created_at ASC")
    .bind(applicationId)
    .all<PhotoRow>();
  return result.results ?? [];
}

export async function getPhoto(db: D1Database, id: string): Promise<PhotoRow | null> {
  return db.prepare("SELECT * FROM photos WHERE id = ?").bind(id).first<PhotoRow>();
}

export async function ownedOpenPhotoIds(db: D1Database, userId: string, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const marks = ids.map(() => "?").join(", ");
  const result = await db
    .prepare(`SELECT id FROM photos WHERE user_id = ? AND application_id IS NULL AND id IN (${marks})`)
    .bind(userId, ...ids)
    .all<{ id: string }>();
  const found = new Set((result.results ?? []).map((row) => row.id));
  return ids.filter((id) => found.has(id));
}

export async function deleteOpenPhoto(db: D1Database, userId: string, id: string): Promise<PhotoRow | null> {
  const row = await db
    .prepare("SELECT * FROM photos WHERE id = ? AND user_id = ? AND application_id IS NULL")
    .bind(id, userId)
    .first<PhotoRow>();
  if (!row) return null;
  await db.prepare("DELETE FROM photos WHERE id = ? AND user_id = ? AND application_id IS NULL").bind(id, userId).run();
  return row;
}

export async function countOpenPhotos(db: D1Database, userId: string): Promise<number> {
  const row = await db
    .prepare("SELECT COUNT(*) AS n FROM photos WHERE user_id = ? AND application_id IS NULL")
    .bind(userId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}
