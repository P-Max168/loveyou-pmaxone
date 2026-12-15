import { afterEach, describe, expect, it, vi } from "vitest";
import type { UserRow } from "../src/db.ts";
import worker from "../src/index.ts";
import {
  LINE_PUSH_ENDPOINT,
  buildTestNotice,
  notifyLineQuery,
  pushLineTestNotice,
} from "../src/lineNotify.ts";
import { contentRangeHeader, fetchAssetWithRange, parseByteRange, rangedR2Response } from "../src/range.ts";
import { adminListPage } from "../src/views/pages.ts";

const USER = "U0123456789abcdef0123456789abcdef";
const API_KEY = "bot-api-key";
const WHEN = new Date("2026-12-15T06:09:00.000Z");

function exec(): ExecutionContext {
  return { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("test notification", () => {
  it("sends one labelled 테스트 push and reports the LINE status", async () => {
    const bodies: string[] = [];
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      expect(String(url)).toBe(LINE_PUSH_ENDPOINT);
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer channel-token");
      bodies.push(String(init?.body));
      return new Response("{}", { status: 200 });
    });
    const text = buildTestNotice(WHEN);
    expect(text.startsWith("[LoveYou] 테스트")).toBe(true);
    expect(text).toContain("이 메시지는 주문이 아닙니다.");
    const result = await pushLineTestNotice(
      {
        LINE_NOTIFY_CHANNEL_ACCESS_TOKEN: "channel-token",
        ADMIN_NOTIFY_LINE_USER_IDS: USER,
      } as Env,
      WHEN,
    );
    expect(result).toMatchObject({ ok: true, error: null, results: [{ lineUserId: USER, status: 200 }] });
    expect(notifyLineQuery(result)).toBe("200");
    expect(JSON.parse(bodies[0] ?? "{}")).toMatchObject({
      to: USER,
      messages: [{ type: "text", text }],
    });
  });

  it("keeps a rejected LINE status visible", async () => {
    vi.stubGlobal("fetch", async () => new Response("no", { status: 400 }));
    const result = await pushLineTestNotice(
      {
        LINE_NOTIFY_CHANNEL_ACCESS_TOKEN: "channel-token",
        ADMIN_NOTIFY_LINE_USER_IDS: USER,
      } as Env,
      WHEN,
    );
    expect(result.ok).toBe(false);
    expect(result.results[0]?.status).toBe(400);
    expect(notifyLineQuery(result)).toBe("400");
  });

  it("requires an admin session on the page and a bot key on the API", async () => {
    const html = adminListPage({
      lang: "ko",
      path: "/admin",
      user: adminUser(),
      isAdmin: true,
      csrf: "csrf-token",
      rows: [],
      filters: { status: "", characterType: "", q: "" },
      notice: "notify",
      notifyLine: "200",
    });
    expect(html).toContain('action="/admin/notify-test"');
    expect(html).toContain('name="csrf" value="csrf-token"');
    expect(html).toContain("테스트 알림");
    expect(html).toContain("LINE 응답: 200");

    const denied = await worker.fetch(
      new Request("https://loveyou.pmaxone.com/admin/notify-test", { method: "POST" }),
      {} as Env,
      exec(),
    );
    expect(denied.status).toBe(303);
    expect(denied.headers.get("location")).toContain("/login");

    vi.stubGlobal("fetch", async () => new Response("{}", { status: 200 }));
    const hidden = await worker.fetch(
      new Request("https://loveyou.pmaxone.com/bot/notify-test", { method: "POST" }),
      {} as Env,
      exec(),
    );
    expect(hidden.status).toBe(404);

    const opened = await worker.fetch(
      new Request("https://loveyou.pmaxone.com/bot/notify-test", {
        method: "POST",
        headers: { authorization: `Bearer ${API_KEY}` },
      }),
      {
        BOT_API_KEY: API_KEY,
        LINE_NOTIFY_CHANNEL_ACCESS_TOKEN: "channel-token",
        ADMIN_NOTIFY_LINE_USER_IDS: USER,
      } as Env,
      exec(),
    );
    expect(opened.status).toBe(200);
    expect(await opened.json()).toMatchObject({
      ok: true,
      results: [{ line_user_id: USER, status: 200 }],
    });
  });
});

describe("byte ranges", () => {
  it("answers 206 with Content-Range for an asset probe", async () => {
    const bytes = new Uint8Array(2048);
    bytes[0] = 9;
    bytes[1023] = 8;
    bytes[1024] = 7;
    const assets = {
      async fetch() {
        return new Response(bytes, {
          headers: { "content-type": "video/mp4", "content-length": String(bytes.byteLength) },
        });
      },
    };
    const ranged = await worker.fetch(
      new Request("https://loveyou.pmaxone.com/examples/hero.mp4", { headers: { range: "bytes=0-1023" } }),
      { ASSETS: assets } as unknown as Env,
      exec(),
    );
    expect(ranged.status).toBe(206);
    expect(ranged.headers.get("content-range")).toBe("bytes 0-1023/2048");
    expect(ranged.headers.get("accept-ranges")).toBe("bytes");
    expect(ranged.headers.get("content-length")).toBe("1024");
    expect(ranged.headers.get("content-type")).toBe("video/mp4");
    expect(ranged.headers.get("cache-control")).toBe("private, no-store");
    expect(ranged.headers.get("cdn-cache-control")).toBe("no-store");
    const slice = new Uint8Array(await ranged.arrayBuffer());
    expect(slice.byteLength).toBe(1024);
    expect(slice[0]).toBe(9);
    expect(slice[1023]).toBe(8);
    expect(slice.includes(7)).toBe(false);

    const whole = await fetchAssetWithRange(
      new Request("https://loveyou.pmaxone.com/examples/hero.mp4"),
      assets as unknown as Fetcher,
    );
    expect(whole.status).toBe(200);
    expect(whole.headers.get("accept-ranges")).toBe("bytes");
    expect(Number(whole.headers.get("content-length"))).toBe(2048);

    const missing = await fetchAssetWithRange(
      new Request("https://loveyou.pmaxone.com/examples/hero.mp4", { headers: { range: "bytes=5000-6000" } }),
      assets as unknown as Fetcher,
    );
    expect(missing.status).toBe(416);
    expect(missing.headers.get("content-range")).toBe("bytes */2048");
    expect(missing.headers.get("accept-ranges")).toBe("bytes");
    const openEnded = await fetchAssetWithRange(
      new Request("https://loveyou.pmaxone.com/examples/hero.mp4", { headers: { range: "bytes=99999999-" } }),
      assets as unknown as Fetcher,
    );
    expect(openEnded.status).toBe(416);
    expect(openEnded.headers.get("content-range")).toBe("bytes */2048");
    expect(parseByteRange("bytes=1024-", 2048)).toEqual({ kind: "ok", start: 1024, end: 2047 });
    expect(contentRangeHeader(0, 1023, 2048)).toBe("bytes 0-1023/2048");
  });

  it("slices an example asset that has no content-length", async () => {
    const bytes = new Uint8Array(1500);
    bytes[0] = 3;
    bytes[1023] = 4;
    const assets = {
      async fetch() {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(bytes);
            controller.close();
          },
        });
        return new Response(stream, { headers: { "content-type": "image/jpeg" } });
      },
    } as unknown as Fetcher;
    const ranged = await fetchAssetWithRange(
      new Request("https://loveyou.pmaxone.com/examples/couple-photo.jpg", { headers: { range: "bytes=0-1023" } }),
      assets,
    );
    expect(ranged.status).toBe(206);
    expect(ranged.headers.get("content-range")).toBe("bytes 0-1023/1500");
    expect(ranged.headers.get("accept-ranges")).toBe("bytes");
    expect(ranged.headers.get("cdn-cache-control")).toBe("no-store");
    expect(new Uint8Array(await ranged.arrayBuffer()).byteLength).toBe(1024);

    const tooFar = await fetchAssetWithRange(
      new Request("https://loveyou.pmaxone.com/examples/couple-photo.jpg", { headers: { range: "bytes=99999999-" } }),
      assets,
    );
    expect(tooFar.status).toBe(416);
    expect(tooFar.headers.get("content-range")).toBe("bytes */1500");
  });

  it("serves an R2 object with the same range headers", async () => {
    const bytes = new Uint8Array(3000);
    bytes[10] = 4;
    bytes[20] = 5;
    const bucket = {
      async head() {
        return { size: bytes.byteLength };
      },
      async get(_key: string, options?: { range?: { offset?: number; length?: number } }) {
        const offset = options?.range?.offset ?? 0;
        const length = options?.range?.length ?? bytes.byteLength - offset;
        const slice = bytes.subarray(offset, offset + length);
        return { body: new Response(slice).body, size: bytes.byteLength };
      },
    } as unknown as R2Bucket;
    const response = await rangedR2Response(
      bucket,
      "photos/user/a",
      new Request("https://loveyou.pmaxone.com/media/photos/a", { headers: { range: "bytes=10-19" } }),
      { contentType: "image/jpeg", disposition: 'inline; filename="photo.jpg"', cacheControl: "private, max-age=60" },
    );
    expect(response?.status).toBe(206);
    expect(response?.headers.get("content-range")).toBe("bytes 10-19/3000");
    expect(response?.headers.get("accept-ranges")).toBe("bytes");
    expect(response?.headers.get("content-length")).toBe("10");
    const slice = new Uint8Array(await response!.arrayBuffer());
    expect(slice[0]).toBe(4);
    expect(slice[slice.byteLength - 1]).toBe(0);
    expect(slice.byteLength).toBe(10);
  });
});

function adminUser(): UserRow {
  return {
    id: "user-1",
    provider: "google",
    provider_user_id: "google-1",
    email: "admin@preview.loveyou.test",
    display_name: "관리자",
    picture_url: null,
    created_at: "2026-12-15T00:00:00.000Z",
    updated_at: "2026-12-15T00:00:00.000Z",
  };
}
