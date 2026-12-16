// QA harness (isolated). Local SQLite D1 shim + in-memory R2 + network guard.
// No production bindings, no .env/.dev.vars, no Cloudflare access.
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { vi } from "vitest";
import { hmacBase64Bytes, signSessionId } from "../../src/crypto.ts";

export const QA = {
  SESSION_SECRET: "qa-session-secret-not-prod",
  CHANNEL_SECRET: "qa-channel-secret-not-prod",
  LINE_TOKEN: "qa-fake-line-token",
  BOT_API_KEY: "qa-bot-api-key",
  WAKE_URL: "https://bot.qa.invalid/wake",
  WAKE_SECRET: "qa-wake-secret",
  BASE: "https://qa-loveyou.invalid",
};

export const UA = "U" + "a".repeat(32);
export const UB = "U" + "b".repeat(32);
export const UC = "U" + "c".repeat(32);
export const UZ = "U" + "f".repeat(32);
/** Fake ADMIN_NOTIFY_LINE_USER_IDS entry. Only tests that set it get admin pushes. */
export const ADMIN = "U" + "9".repeat(32);

// ---------- D1 shim ----------
/** Node 22 StatementSync has no columns() on every minor, so decide from the SQL text. */
function returnsRows(sql: string): boolean {
  return /^\s*(SELECT|WITH|PRAGMA)\b/i.test(sql) || /\bRETURNING\b/i.test(sql);
}
class Stmt {
  constructor(private db: DatabaseSync, public sql: string, public args: unknown[] = []) {}
  bind(...args: unknown[]) {
    for (const a of args) if (a === undefined) throw new Error("D1_TYPE_ERROR: undefined bind");
    return new Stmt(this.db, this.sql, args.map((a) => (typeof a === "boolean" ? (a ? 1 : 0) : a)));
  }
  private s() { return this.db.prepare(this.sql); }
  async first<T>(col?: string): Promise<T | null> {
    const row = this.s().get(...(this.args as any[])) as any;
    if (!row) return null;
    return (col ? row[col] : { ...row }) as T;
  }
  async all<T>() {
    const rows = this.s().all(...(this.args as any[])) as any[];
    return { success: true, results: rows.map((r) => ({ ...r })) as T[], meta: { changes: 0 } };
  }
  async run() {
    const st = this.s();
    if (returnsRows(this.sql)) { const rows = st.all(...(this.args as any[])); return { success: true, results: rows, meta: { changes: 0 } }; }
    const r = st.run(...(this.args as any[]));
    return { success: true, results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
  runSync() {
    const st = this.s();
    if (returnsRows(this.sql)) return { success: true, results: st.all(...(this.args as any[])), meta: { changes: 0 } };
    const r = st.run(...(this.args as any[]));
    return { success: true, results: [], meta: { changes: Number(r.changes) } };
  }
}

export function makeD1() {
  const db = new DatabaseSync(":memory:");
  const dir = new URL("../../migrations/", import.meta.url);
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) db.exec(readFileSync(new URL(f, dir), "utf8"));
  const d1 = {
    raw: db,
    prepare: (sql: string) => new Stmt(db, sql),
    async batch(stmts: Stmt[]) {
      db.exec("BEGIN");
      try { const out = stmts.map((s) => s.runSync()); db.exec("COMMIT"); return out; }
      catch (e) { db.exec("ROLLBACK"); throw e; }
    },
    async exec(sql: string) { db.exec(sql); return { count: 0 }; },
    q(sql: string, ...a: any[]) { return db.prepare(sql).all(...a) as any[]; },
  };
  return d1;
}

// ---------- R2 mock ----------
export function makeR2() {
  const store = new Map<string, { bytes: Uint8Array; contentType?: string }>();
  const obj = (key: string, bytes: Uint8Array, ct?: string) => ({
    key, size: bytes.byteLength, httpMetadata: { contentType: ct }, etag: "qa", uploaded: new Date(),
    body: new Response(bytes).body, arrayBuffer: async () => bytes.slice().buffer,
    writeHttpMetadata(h: Headers) { if (ct) h.set("content-type", ct); },
  });
  return {
    store,
    async put(key: string, value: any, opts?: any) {
      const bytes = value instanceof Uint8Array ? value.slice() : typeof value === "string" ? new TextEncoder().encode(value) : new Uint8Array(value);
      store.set(key, { bytes, contentType: opts?.httpMetadata?.contentType });
      return obj(key, bytes, opts?.httpMetadata?.contentType);
    },
    async head(key: string) { const v = store.get(key); return v ? obj(key, v.bytes, v.contentType) : null; },
    async get(key: string, opts?: any) {
      const v = store.get(key); if (!v) return null;
      if (opts?.range) { const { offset, length } = opts.range; return obj(key, v.bytes.slice(offset, offset + length), v.contentType); }
      return obj(key, v.bytes, v.contentType);
    },
    async delete(key: string) { store.delete(key); },
  };
}

// ---------- tiny PNG ----------
export function png(extra = 0, seed = 1): Uint8Array {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const ihdr = [0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89];
  const out = new Uint8Array(sig.length + ihdr.length + extra + 12);
  out.set(sig, 0); out.set(ihdr, sig.length);
  for (let i = 0; i < extra; i++) out[sig.length + ihdr.length + i] = (i * 31 + seed) & 0xff;
  out.set([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82], out.length - 12);
  return out;
}
/** Valid PNG magic, garbage after. */
export function corruptPng(): Uint8Array { const b = new Uint8Array(64); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); b.fill(0x41, 8); return b; }

// ---------- network guard ----------
export type Call = { url: string; method: string; headers: Record<string, string>; body: string; bytes?: Uint8Array };
export const net = {
  realAttempts: 0,          // calls that reached the original fetch (must stay 0)
  blocked: [] as string[],  // unapproved hosts that were refused
  wake: [] as Call[],
  linePush: [] as Call[],
  lineContent: [] as Call[],
  other: [] as Call[],
  wakeMode: "ok" as "ok" | "500" | "throw" | "hang",
  pushMode: "ok" as "ok" | "500",
  contentBytes: new Map<string, Uint8Array>(),
};
const realFetch = globalThis.fetch;
export function installNetGuard() {
  net.realAttempts = 0; net.blocked = []; net.wake = []; net.linePush = []; net.lineContent = []; net.other = [];
  net.wakeMode = "ok"; net.pushMode = "ok"; net.contentBytes.clear();
  // If anything ever reached the real fetch it is counted and refused.
  const sentinel = async () => { net.realAttempts++; throw new Error("QA: real network refused"); };
  void realFetch;
  vi.stubGlobal("fetch", async (input: any, init: any = {}) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const headers: Record<string, string> = {};
    new Headers(init.headers ?? {}).forEach((v, k) => (headers[k] = v));
    const body = typeof init.body === "string" ? init.body : init.body ? new TextDecoder().decode(init.body) : "";
    const call: Call = { url, method: init.method ?? "GET", headers, body };
    const signal: AbortSignal | undefined = init.signal;
    if (url === QA.WAKE_URL) {
      net.wake.push(call);
      if (net.wakeMode === "500") return new Response("err", { status: 500 });
      if (net.wakeMode === "throw") throw new TypeError("network down (mock)");
      if (net.wakeMode === "hang") return new Promise((_, rej) => signal?.addEventListener("abort", () => rej(signal.reason)));
      return new Response("{}", { status: 200 });
    }
    if (url === "https://api.line.me/v2/bot/message/push") {
      net.linePush.push(call);
      return net.pushMode === "500" ? new Response("{}", { status: 500 }) : new Response("{}", { status: 200 });
    }
    const m = /^https:\/\/api-data\.line\.me\/v2\/bot\/message\/(\d+)\/content$/.exec(url);
    if (m) {
      net.lineContent.push(call);
      const b = net.contentBytes.get(m[1]) ?? png(32, Number(m[1]) % 250);
      return new Response(b, { status: 200, headers: { "content-type": "image/png", "content-length": String(b.byteLength) } });
    }
    net.blocked.push(url);
    return sentinel();
  });
}

// ---------- env / ctx ----------
export function makeEnv(over: Record<string, unknown> = {}) {
  const DB = makeD1();
  const PHOTOS = makeR2();
  const env: any = {
    DB, PHOTOS,
    ASSETS: { fetch: async () => new Response("nf", { status: 404 }) },
    PUBLIC_BASE_URL: "https://qa-loveyou.invalid",
    SESSION_SECRET: QA.SESSION_SECRET,
    LINE_LOGIN_CHANNEL_ID: "qa", LINE_LOGIN_CHANNEL_SECRET: "qa", GOOGLE_CLIENT_ID: "qa", GOOGLE_CLIENT_SECRET: "qa",
    ADMIN_EMAILS: "admin@qa.invalid", ADMIN_LINE_USER_IDS: "",
    LINE_NOTIFY_CHANNEL_SECRET: QA.CHANNEL_SECRET,
    LINE_NOTIFY_CHANNEL_ACCESS_TOKEN: QA.LINE_TOKEN,
    BOT_API_KEY: QA.BOT_API_KEY,
    BOT_WAKE_URL: QA.WAKE_URL,
    BOT_WAKE_SECRET: QA.WAKE_SECRET,
    ...over,
  };
  return env;
}

export function makeCtx() {
  const jobs: Promise<unknown>[] = [];
  return { jobs, waitUntil(p: Promise<unknown>) { jobs.push(p); }, passThroughOnException() {}, props: {}, async settle() { await Promise.all(jobs); } };
}

let ipSeq = 0;
export function freshIp() { ipSeq++; return "10.0." + (ipSeq >> 8) + "." + (ipSeq & 255); }

export async function createUser(env: any, label: string, provider: "google" | "line" = "google", sub?: string) {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  env.DB.raw.prepare("INSERT INTO users (id, provider, provider_user_id, email, display_name, picture_url, created_at, updated_at) VALUES (?,?,?,?,?,NULL,?,?)")
    .run(id, provider, sub ?? "qa-sub-" + label, label + "@qa.invalid", "QA " + label, now, now);
  const sessionId = crypto.randomUUID();
  const csrf = "csrf-" + label + "-" + crypto.randomUUID();
  const exp = new Date(Date.now() + 86400_000).toISOString();
  env.DB.raw.prepare("INSERT INTO sessions (id, user_id, csrf_token, expires_at, created_at) VALUES (?,?,?,?,?)").run(sessionId, id, csrf, exp, now);
  const cookie = "loveyou_session=" + (await signSessionId(sessionId, QA.SESSION_SECRET));
  return { id, csrf, cookie };
}

export function applyForm(user: { csrf: string }, photos = 2) {
  const form = new FormData();
  form.set("csrf", user.csrf);
  form.set("character_type", "person");
  form.set("sticker_count", "8");
  form.set("extra_caption_languages", "0");
  form.set("style_preference", "QA style");
  form.set("contact_phone", "000-qa");
  for (const n of ["consent_portrait", "consent_rights", "consent_copyright", "consent_no_refund", "consent_ownership"]) form.set(n, "1");
  for (let i = 0; i < photos; i++) form.append("photos", new File([png(16, i + 3)], "qa" + i + ".png", { type: "image/png" }));
  return form;
}

export function oaBody(events: unknown[]): Uint8Array {
  return new TextEncoder().encode(JSON.stringify({ destination: "U" + "0".repeat(32), events }));
}
let evSeq = 0;
export function textEvent(userId: string, text: string, over: Record<string, unknown> = {}) {
  evSeq++;
  return { type: "message", timestamp: Date.now(), webhookEventId: "qa-evt-" + evSeq + "-" + Math.random().toString(36).slice(2), source: { type: "user", userId }, message: { type: "text", id: String(800000 + evSeq), text }, ...over };
}
export function imageEvent(userId: string, messageId: string) {
  evSeq++;
  return { type: "message", timestamp: Date.now(), webhookEventId: "qa-img-" + evSeq + "-" + messageId, source: { type: "user", userId }, message: { type: "image", id: messageId } };
}
export async function sign(bytes: Uint8Array, secret = QA.CHANNEL_SECRET) { return hmacBase64Bytes(secret, bytes); }

export function silenceLogs() {
  const lines: string[] = [];
  for (const k of ["log", "warn", "error", "info"] as const) vi.spyOn(console, k).mockImplementation((l?: unknown) => { lines.push(String(l)); });
  return lines;
}
