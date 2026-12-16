import { readFileSync } from "fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { botAuthStatus } from "../src/botAuth.ts";
import { allowRequest, resetRateLimits } from "../src/botRate.ts";
import { customerMayReceive, parseOutbound, sendToCustomer, toLinePushMessages } from "../src/botSend.ts";
import {
  imageWakeMessage,
  postBotWake,
  queueImageWake,
  resetImageWakes,
  setImageWakeWindowForTests,
  type BotWakeEvent,
} from "../src/botWake.ts";
import type { ApplicationRow, UserRow } from "../src/db.ts";
import worker from "../src/index.ts";
import { lineContentUrl, downloadLineContent, type LineContact } from "../src/lineChat.ts";
import { decideLink } from "../src/lineLink.ts";
import { LINE_PUSH_ENDPOINT } from "../src/lineNotify.ts";
import { handleOaEvents, ingestOaEvents, readOaEvents, type OaStore, type ParsedOaEvent } from "../src/lineOa.ts";
import { hmacBase64 } from "../src/crypto.ts";
import { t } from "../src/i18n.ts";
import { LINE_OA_CONSULT_PREFIX, lineConsultUrl, newOrderCode, orderCodesInText } from "../src/orderCode.ts";
import { applyPage } from "../src/views/pages.ts";

const SECRET = "channel-secret";
const USER_ID = "U8189cf6745fc0d808977bdb0b9f22995";
const ORDER_ID = "11111111-1111-4111-8111-111111111111";
const CODE = "LY-ABCDEFGH";
const WAKE = "https://bot.example/wake";
const WAKE_SECRET = "wake-secret";
const API_KEY = "bot-api-key";

function exec(): ExecutionContext {
  return ctx() as unknown as ExecutionContext;
}

function ctx(): { waitUntil(promise: Promise<unknown>): void; passThroughOnException(): void; job: Promise<unknown>; waited: boolean } {
  const box = {
    waited: false,
    job: Promise.resolve() as Promise<unknown>,
    waitUntil(promise: Promise<unknown>) {
      box.waited = true;
      box.job = promise;
    },
    passThroughOnException() {},
  };
  return box;
}

function userEvent(text: string, id = "1001"): ParsedOaEvent {
  return readOaEvents({
    events: [
      {
        type: "message",
        timestamp: 1_700_000_000_000,
        webhookEventId: `evt-${id}`,
        source: { type: "user", userId: USER_ID },
        message: { type: "text", id, text },
      },
    ],
  })[0];
}

class MemoryStore implements OaStore {
  events = new Set<string>();
  login = new Map<string, { id: string }>();
  codes = new Map<string, { id: string; userId: string; ownerProvider?: string; ownerSub?: string }>();
  latest = new Map<string, string>();
  contacts = new Map<string, LineContact>();
  messages: { oaUserId: string; messageType: string; text: string | null; applicationId: string | null; photoId?: string }[] = [];
  marked: { applicationId: string; oaUserId: string }[] = [];

  async claimEvent(eventId: string): Promise<boolean> {
    if (this.events.has(eventId)) return false;
    this.events.add(eventId);
    return true;
  }
  async releaseEvent(eventId: string): Promise<void> {
    this.events.delete(eventId);
  }
  async findLineLoginUser(sub: string) {
    return this.login.get(sub) ?? null;
  }
  async findOrderByCode(code: string) {
    return this.codes.get(code) ?? null;
  }
  async latestOrderId(userId: string) {
    return this.latest.get(userId) ?? null;
  }
  async getContact(oaUserId: string) {
    return this.contacts.get(oaUserId) ?? null;
  }
  async saveContact(contact: LineContact) {
    this.contacts.set(contact.oaUserId, contact);
  }
  async markOrderLineUser(applicationId: string, oaUserId: string) {
    this.marked.push({ applicationId, oaUserId });
  }
  async addMessage(message: {
    oaUserId: string;
    eventType: string;
    messageType: string;
    text: string | null;
    lineMessageId: string | null;
    applicationId: string | null;
    createdAt: string;
  }) {
    this.messages.push(message);
  }
  async saveImage(image: { oaUserId: string; applicationId: string | null }) {
    const photoId = `photo-${this.messages.length + 1}`;
    this.messages.push({
      oaUserId: image.oaUserId,
      messageType: "image",
      text: null,
      applicationId: image.applicationId,
      photoId,
    });
    return photoId;
  }
  async attachLooseImages() {}
}

function wakeEnv(): Env {
  return { BOT_WAKE_URL: WAKE, BOT_WAKE_SECRET: WAKE_SECRET } as Env;
}

afterEach(() => {
  resetImageWakes();
  resetRateLimits();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("LINE signature", () => {
  it("rejects a bad signature and a missing secret, and accepts the raw body", async () => {
    const body = JSON.stringify({
      events: [
        {
          type: "message",
          source: { type: "group", groupId: "C123", userId: USER_ID },
          message: { type: "text", id: "1", text: "그룹 문장" },
        },
      ],
    });
    const signature = await hmacBase64(SECRET, body);
    const execution = ctx();
    const denied = await handleOaEvents(
      new Request("https://loveyou.pmaxone.com/line/oa-events", {
        method: "POST",
        headers: { "x-line-signature": "not-the-signature" },
        body,
      }),
      { LINE_NOTIFY_CHANNEL_SECRET: SECRET } as Env,
      execution,
    );
    expect(denied.status).toBe(401);
    expect(execution.waited).toBe(false);

    const missing = await handleOaEvents(
      new Request("https://loveyou.pmaxone.com/line/oa-events", { method: "POST", body }),
      {} as Env,
      ctx(),
    );
    expect(missing.status).toBe(404);

    const tampered = await hmacBase64(SECRET, `${body} `);
    const changed = await handleOaEvents(
      new Request("https://loveyou.pmaxone.com/line/oa-events", {
        method: "POST",
        headers: { "x-line-signature": tampered },
        body,
      }),
      { LINE_NOTIFY_CHANNEL_SECRET: SECRET } as Env,
      ctx(),
    );
    expect(changed.status).toBe(401);

    const okCtx = ctx();
    const ok = await handleOaEvents(
      new Request("https://loveyou.pmaxone.com/line/oa-events", {
        method: "POST",
        headers: { "x-line-signature": signature },
        body,
      }),
      { LINE_NOTIFY_CHANNEL_SECRET: SECRET } as Env,
      okCtx,
    );
    expect(ok.status).toBe(200);
    expect(okCtx.waited).toBe(false);
    expect(readOaEvents(JSON.parse(body))).toEqual([]);
  });
});

describe("order linking", () => {
  it("reads a code from the consult message and prefers it over the login sub", () => {
    expect(newOrderCode()).toMatch(/^LY-[A-HJ-NP-Z2-9]{8}$/);
    const message = t("ko", "consult_message", { code: CODE });
    const url = lineConsultUrl(message);
    expect(url.startsWith(`${LINE_OA_CONSULT_PREFIX}?`)).toBe(true);
    expect(orderCodesInText(decodeURIComponent(url.slice(url.indexOf("?") + 1)))).toEqual([CODE]);
    expect(orderCodesInText("앞 LY-ABCDEFGI 뒤")).toEqual([]);
    const decision = decideLink({
      codes: [CODE],
      codeHits: [{ code: CODE, applicationId: "from-code", userId: "owner" }],
      loginUserId: "login-user",
      latestApplicationId: "from-login",
      existing: { applicationId: "old", userId: "owner" },
    });
    expect(decision).toEqual({ applicationId: "from-code", userId: "owner", reason: "order_code" });
    expect(
      decideLink({
        codes: [],
        codeHits: [],
        loginUserId: "login-user",
        latestApplicationId: "from-login",
        existing: null,
      }),
    ).toEqual({ applicationId: "from-login", userId: "login-user", reason: "login_sub" });
  });

  it("links a code, a matching login sub, and still wakes when nothing matches", async () => {
    const wakes: BotWakeEvent[] = [];
    vi.stubGlobal("fetch", async (_url: string | URL, init?: RequestInit) => {
      wakes.push(JSON.parse(String(init?.body)) as BotWakeEvent);
      return new Response("ok");
    });
    const store = new MemoryStore();
    store.codes.set(CODE, { id: ORDER_ID, userId: "user-1", ownerProvider: "line", ownerSub: USER_ID });
    await ingestOaEvents(wakeEnv(), store, [userEvent(`주문 ${CODE} 상담 시작`)]);
    expect(store.contacts.get(USER_ID)?.applicationId).toBe(ORDER_ID);
    expect(store.marked).toEqual([{ applicationId: ORDER_ID, oaUserId: USER_ID }]);
    expect(wakes[0]).toMatchObject({ type: "line.message", order_id: ORDER_ID, line_user_id: USER_ID });
    expect(wakes[0]?.message).toContain(CODE);

    const follow = new MemoryStore();
    follow.login.set(USER_ID, { id: "user-9" });
    follow.latest.set("user-9", "order-9");
    const followEvent = readOaEvents({
      events: [{ type: "follow", timestamp: 1_700_000_000_000, webhookEventId: "follow-1", source: { type: "user", userId: USER_ID } }],
    });
    await ingestOaEvents(wakeEnv(), follow, followEvent);
    expect(follow.contacts.get(USER_ID)).toMatchObject({ applicationId: "order-9", userId: "user-9", canPush: true });
    expect(wakes.at(-1)).toMatchObject({ order_id: "order-9", message: "follow" });

    const loose = new MemoryStore();
    await ingestOaEvents(wakeEnv(), loose, [userEvent("사진 더 보낼게요", "2002")]);
    expect(loose.contacts.get(USER_ID)?.applicationId).toBeNull();
    expect(wakes.at(-1)).toMatchObject({ type: "line.message", order_id: null, line_user_id: USER_ID, message: "사진 더 보낼게요" });
  });

  it("drops the receipt when storing fails so the same event can be replayed", async () => {
    vi.stubGlobal("fetch", async () => new Response("ok"));
    const store = new MemoryStore();
    let failed = false;
    const original = store.saveContact.bind(store);
    store.saveContact = async (contact) => {
      if (!failed) {
        failed = true;
        throw new Error("d1 down");
      }
      await original(contact);
    };
    const event = userEvent("다시 보내 주세요", "4040");
    await expect(ingestOaEvents(wakeEnv(), store, [event])).rejects.toThrow("d1 down");
    expect(store.events.has(event.eventId)).toBe(false);
    expect(store.messages).toHaveLength(0);
    await ingestOaEvents(wakeEnv(), store, [event]);
    expect(store.events.has(event.eventId)).toBe(true);
    expect(store.messages).toHaveLength(1);
  });

  it("shows the LINE consult button with the order code after submit", () => {
    const html = applyPage({
      lang: "ko",
      path: "/apply?submitted=1",
      user: {
        id: "user-1",
        provider: "line",
        provider_user_id: USER_ID,
        email: null,
        display_name: "테스트",
        picture_url: null,
        created_at: "2026-12-15T00:00:00.000Z",
        updated_at: "2026-12-15T00:00:00.000Z",
      } satisfies UserRow,
      isAdmin: false,
      csrf: "csrf",
      applications: [applicationRow()],
      staged: [],
      notice: "submitted",
      character: null,
    });
    expect(html).toContain("LINE으로 상담 시작");
    expect(html).toContain("https://line.me/R/oaMessage/@499ojibh/?");
    expect(html).toContain(encodeURIComponent(`주문 ${CODE} 상담 시작`));
    expect(t("th", "consult_message", { code: CODE })).toContain(CODE);
    expect(t("en", "consult_message", { code: CODE })).toContain(CODE);
  });
});

describe("bot auth", () => {
  it("hides the API until a key is set, then requires that bearer", async () => {
    expect(await botAuthStatus(null, "")).toBe("unset");
    expect(await botAuthStatus(`Bearer ${API_KEY}`, undefined)).toBe("unset");
    expect(await botAuthStatus("Bearer wrong", API_KEY)).toBe("denied");
    expect(await botAuthStatus(`Bearer ${API_KEY}`, API_KEY)).toBe("ok");

    const hidden = await worker.fetch(
      new Request("https://loveyou.pmaxone.com/bot/orders"),
      {} as Env,
      exec(),
    );
    expect(hidden.status).toBe(404);
    expect(await hidden.json()).toEqual({ ok: false, error: "not_found" });

    const denied = await worker.fetch(
      new Request("https://loveyou.pmaxone.com/bot/orders", { headers: { authorization: "Bearer wrong" } }),
      { BOT_API_KEY: API_KEY } as Env,
      exec(),
    );
    expect(denied.status).toBe(401);
    expect(await denied.json()).toEqual({ ok: false, error: "unauthorized" });

    const authed = await worker.fetch(
      new Request(`https://loveyou.pmaxone.com/bot/orders/${ORDER_ID}`),
      { BOT_API_KEY: API_KEY, DB: emptyDb() } as Env,
      exec(),
    );
    expect(authed.status).toBe(401);

    const opened = await worker.fetch(
      new Request(`https://loveyou.pmaxone.com/bot/orders/${ORDER_ID}`, {
        headers: { authorization: `Bearer ${API_KEY}` },
      }),
      { BOT_API_KEY: API_KEY, DB: emptyDb(), PUBLIC_BASE_URL: "https://loveyou.pmaxone.com" } as Env,
      exec(),
    );
    expect(opened.status).toBe(404);
    expect(await opened.json()).toEqual({ ok: false, error: "order_not_found" });

    const photoId = "22222222-2222-4222-8222-222222222222";
    const conversation = await worker.fetch(
      new Request(`https://loveyou.pmaxone.com/bot/conversations/${USER_ID}`, {
        headers: { authorization: `Bearer ${API_KEY}` },
      }),
      {
        BOT_API_KEY: API_KEY,
        SESSION_SECRET: "session-secret",
        PUBLIC_BASE_URL: "https://loveyou.pmaxone.com",
        DB: conversationDb(photoId),
      } as Env,
      exec(),
    );
    expect(conversation.status).toBe(200);
    const body = (await conversation.json()) as { messages: { photo_id: string; url: string | null }[] };
    expect(body.messages[0]?.photo_id).toBe(photoId);
    expect(body.messages[0]?.url).toContain(`https://loveyou.pmaxone.com/media/photos/${photoId}?exp=`);
  });
});

describe("image wake debounce", () => {
  it("merges a burst into one wake and sends the bearer token", async () => {
    setImageWakeWindowForTests(30);
    const wakes: { event: BotWakeEvent; authorization: string | null }[] = [];
    vi.stubGlobal("fetch", async (_url: string | URL, init?: RequestInit) => {
      wakes.push({
        event: JSON.parse(String(init?.body)) as BotWakeEvent,
        authorization: new Headers(init?.headers).get("authorization"),
      });
      return new Response("ok");
    });
    const ids = Array.from({ length: 10 }, (_, index) => `photo-${index}`);
    await Promise.all(
      ids.map((photoId) =>
        queueImageWake(wakeEnv(), { lineUserId: USER_ID, orderId: null, photoId, ts: "2026-12-15T00:00:00.000Z" }),
      ),
    );
    expect(wakes).toHaveLength(1);
    expect(wakes[0]?.authorization).toBe(`Bearer ${WAKE_SECRET}`);
    expect(wakes[0]?.event).toMatchObject({
      type: "line.message",
      order_id: null,
      line_user_id: USER_ID,
      message: imageWakeMessage(ids),
    });
    expect(wakes[0]?.event.message.split(",")).toHaveLength(10);

    await queueImageWake(wakeEnv(), {
      lineUserId: USER_ID,
      orderId: ORDER_ID,
      photoId: "photo-later",
      ts: "2026-12-15T00:00:30.000Z",
    });
    expect(wakes).toHaveLength(2);
    expect(wakes[1]?.event.message).toBe("image:photo-later");
    expect(wakes[1]?.event.order_id).toBe(ORDER_ID);

    setImageWakeWindowForTests(5_000);
    const early = queueImageWake(wakeEnv(), {
      lineUserId: USER_ID,
      orderId: null,
      photoId: "early",
      ts: "2026-12-15T00:01:00.000Z",
    });
    const linked = new MemoryStore();
    linked.codes.set(CODE, { id: ORDER_ID, userId: "user-1", ownerProvider: "line", ownerSub: USER_ID });
    await ingestOaEvents(wakeEnv(), linked, [userEvent(`주문 ${CODE} 상담 시작`, "3003")]);
    await early;
    expect(wakes.at(-2)?.event).toMatchObject({ message: "image:early", order_id: ORDER_ID });
    expect(wakes.at(-1)?.event.message).toContain(CODE);

    await expect(
      postBotWake({ BOT_WAKE_URL: "http://bot.example/wake", BOT_WAKE_SECRET: WAKE_SECRET } as Env, wakes[0].event),
    ).resolves.toBeUndefined();
    expect(wakes).toHaveLength(4);
  });

  it("stores one wake for ten photos in a single webhook", async () => {
    setImageWakeWindowForTests(30);
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const wakes: BotWakeEvent[] = [];
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      const href = String(url);
      if (href.startsWith("https://api-data.line.me/")) {
        expect(new Headers(init?.headers).get("authorization")).toBe("Bearer channel-token");
        return new Response(jpeg, { status: 200, headers: { "content-type": "image/jpeg" } });
      }
      wakes.push(JSON.parse(String(init?.body)) as BotWakeEvent);
      return new Response("ok");
    });
    const events = readOaEvents({
      events: Array.from({ length: 10 }, (_, index) => ({
        type: "message",
        timestamp: 1_700_000_000_000 + index,
        webhookEventId: `img-${index}`,
        source: { type: "user", userId: USER_ID },
        message: { type: "image", id: String(1000 + index) },
      })),
    });
    expect(events).toHaveLength(10);
    const store = new MemoryStore();
    await ingestOaEvents(
      { ...wakeEnv(), LINE_NOTIFY_CHANNEL_ACCESS_TOKEN: "channel-token" } as Env,
      store,
      events,
    );
    expect(wakes).toHaveLength(1);
    expect(wakes[0]?.order_id).toBeNull();
    expect(wakes[0]?.message.split(",")).toHaveLength(10);
    expect(store.messages.filter((message) => message.photoId).length).toBe(10);
    expect(lineContentUrl("1000")).toBe("https://api-data.line.me/v2/bot/message/1000/content");
  });
});

describe("send guard", () => {
  it("does not push unless this OA user has followed or messaged", async () => {
    expect(customerMayReceive(null)).toBe(false);
    expect(customerMayReceive({ canPush: false })).toBe(false);
    expect(customerMayReceive({ canPush: true })).toBe(true);
    const calls: { url: string; body: string; authorization: string | null }[] = [];
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      calls.push({
        url: String(url),
        body: String(init?.body ?? ""),
        authorization: new Headers(init?.headers).get("authorization"),
      });
      return new Response("{}", { status: 200 });
    });
    const env = { LINE_NOTIFY_CHANNEL_ACCESS_TOKEN: "channel-token" } as Env;
    const image = { type: "image" as const, url: "https://cdn.example/draft.png" };
    await expect(sendToCustomer(env, null, USER_ID, [image])).resolves.toMatchObject({ ok: false, error: "not_a_friend", status: 403 });
    await expect(sendToCustomer(env, { canPush: false }, USER_ID, [image])).resolves.toMatchObject({ error: "not_a_friend" });
    expect(calls).toEqual([]);

    const sent = await sendToCustomer(env, { canPush: true }, USER_ID, [
      { type: "text", text: "시안입니다" },
      image,
    ]);
    expect(sent).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(LINE_PUSH_ENDPOINT);
    expect(calls[0]?.authorization).toBe("Bearer channel-token");
    const payload = JSON.parse(calls[0]?.body ?? "{}") as { to: string; messages: { type: string; originalContentUrl?: string; previewImageUrl?: string }[] };
    expect(payload.to).toBe(USER_ID);
    expect(payload.messages[1]).toEqual({
      type: "image",
      originalContentUrl: image.url,
      previewImageUrl: image.url,
    });
    expect(toLinePushMessages([image])[0]).toMatchObject({ previewImageUrl: image.url });

    const blocked = await worker.fetch(
      new Request("https://loveyou.pmaxone.com/bot/line/send", {
        method: "POST",
        headers: { authorization: `Bearer ${API_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({ line_user_id: USER_ID, messages: [image] }),
      }),
      { BOT_API_KEY: API_KEY, DB: contactDb(0), LINE_NOTIFY_CHANNEL_ACCESS_TOKEN: "channel-token" } as Env,
      exec(),
    );
    expect(blocked.status).toBe(403);
    expect(await blocked.json()).toEqual({ ok: false, error: "not_a_friend" });
    expect(calls).toHaveLength(1);
    expect(parseOutbound({ line_user_id: USER_ID, messages: [{ type: "image", url: "http://insecure.example/a.png" }] }).ok).toBe(false);
  });

  it("downloads LINE image bytes from api-data.line.me", async () => {
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      expect(String(url)).toBe(lineContentUrl("55"));
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer channel-token");
      return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "image/jpeg" } });
    });
    const got = await downloadLineContent("channel-token", "55");
    expect(got?.bytes).toEqual(new Uint8Array([1, 2, 3]));
    expect(await downloadLineContent("channel-token", "../etc")).toBeNull();
  });
});

describe("optional bot secrets", () => {
  it("keeps the bot secrets out of the deploy required list", () => {
    const toml = readFileSync("wrangler.toml", "utf8");
    const start = toml.indexOf("required = [");
    const required = toml.slice(start, toml.indexOf("]", start));
    expect(required).not.toContain("BOT_");
    expect(required).toContain("ADMIN_EMAILS");
    const workflow = readFileSync(".github/workflows/deploy.yml", "utf8");
    expect(workflow).toContain("BOT_WAKE_URL");
    expect(workflow).toContain("BOT_WAKE_SECRET");
    expect(workflow).toContain("BOT_API_KEY");
    expect(workflow).toContain('echo "Skipping empty secret: $name"');
  });

  it("limits a burst of calls", () => {
    expect(allowRequest("bot-test", 1_000, 2, 500)).toBe(true);
    expect(allowRequest("bot-test", 1_000, 2, 500)).toBe(true);
    expect(allowRequest("bot-test", 1_000, 2, 500)).toBe(false);
    expect(allowRequest("bot-test", 1_500, 2, 500)).toBe(true);
  });
});

function applicationRow(): ApplicationRow {
  return {
    id: ORDER_ID,
    user_id: "user-1",
    character_type: "person",
    sticker_count: 8,
    animated: 0,
    extra_caption_languages: 0,
    style_preference: "PMax Lab에 맡김",
    notes: null,
    contact_line_id: "max",
    contact_phone: null,
    price_baht: 100,
    status: "received",
    admin_memo: null,
    public_code: CODE,
    oa_line_user_id: null,
    created_at: "2026-12-15T00:00:00.000Z",
    updated_at: "2026-12-15T00:00:00.000Z",
    display_name: "테스트",
    email: null,
    provider: "line",
    provider_user_id: USER_ID,
  };
}

function conversationDb(photoId: string): D1Database {
  const statement = {
    bind() {
      return statement;
    },
    async first() {
      return { oa_user_id: USER_ID, user_id: null, application_id: null, can_push: 1 };
    },
    async all() {
      return {
        results: [
          {
            id: "m1",
            oa_user_id: USER_ID,
            direction: "in",
            event_type: "message",
            message_type: "image",
            text: null,
            photo_id: photoId,
            application_id: null,
            created_at: "2026-12-15T00:00:00.000Z",
          },
        ],
      };
    },
    async run() {
      return { meta: { changes: 1 } };
    },
  };
  return { prepare() { return statement; } } as unknown as D1Database;
}

function emptyDb(): D1Database {
  const statement = {
    bind() {
      return statement;
    },
    async first() {
      return null;
    },
    async all() {
      return { results: [] };
    },
    async run() {
      return { meta: { changes: 0 } };
    },
  };
  return { prepare() { return statement; } } as unknown as D1Database;
}

function contactDb(canPush: number): D1Database {
  const statement = {
    bind() {
      return statement;
    },
    async first() {
      return { oa_user_id: USER_ID, user_id: null, application_id: null, can_push: canPush };
    },
    async all() {
      return { results: [] };
    },
    async run() {
      return { meta: { changes: 1 } };
    },
  };
  return { prepare() { return statement; } } as unknown as D1Database;
}
