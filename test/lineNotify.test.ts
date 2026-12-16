import { spawnSync } from "child_process";
import { readFileSync } from "fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { NewApplication, UserRow } from "../src/db.ts";
import {
  adminOrderUrl,
  buildOrderNotice,
  formatBangkok,
  LINE_PUSH_ENDPOINT,
  parseLineUserIds,
  pushLineOrderNotice,
} from "../src/lineNotify.ts";
import {
  clearLineNotifyTokenCache,
  LINE_TOKEN_ENDPOINT,
  LINE_TOKEN_REFRESH_SKEW_MS,
  resolveNotifyAccessToken,
} from "../src/lineToken.ts";
import { scheduleOrderNotifications } from "../src/notify.ts";

const TOKEN = "super-secret-token-xyz";
const OWNER = "U0123456789abcdef0123456789abcdef";
const SECOND = "Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const WHEN = new Date("2026-12-15T06:09:00.000Z");

const app: NewApplication = {
  id: "11111111-1111-4111-8111-111111111111",
  userId: "user-1",
  characterType: "person",
  stickerCount: 16,
  animated: true,
  extraCaptionLanguages: 1,
  stylePreference: "PMax Lab에 맡김",
  notes: "메모는 알림 본문에 넣지 않습니다",
  contactLineId: "maxline",
  contactPhone: "0812345678",
  priceBaht: 950,
  policyVersion: "2026-12-15",
};

const user: UserRow = {
  id: "user-1",
  provider: "line",
  provider_user_id: "Ulogin-not-the-push-id",
  email: null,
  display_name: "테스트고객",
  picture_url: null,
  created_at: "2026-12-15T06:09:00.000Z",
  updated_at: "2026-12-15T06:09:00.000Z",
};

type Call = { url: string; init?: RequestInit };

function notifyEnv(extra: Partial<Env> = {}): Env {
  return {
    PUBLIC_BASE_URL: "https://loveyou.pmaxone.com",
    LINE_NOTIFY_CHANNEL_ACCESS_TOKEN: TOKEN,
    ADMIN_NOTIFY_LINE_USER_IDS: OWNER,
    ...extra,
  } as Env;
}

function captureConsole(): string[] {
  const lines: string[] = [];
  vi.spyOn(console, "log").mockImplementation((line?: unknown) => {
    lines.push(String(line));
  });
  vi.spyOn(console, "warn").mockImplementation((line?: unknown) => {
    lines.push(String(line));
  });
  vi.spyOn(console, "error").mockImplementation((line?: unknown) => {
    lines.push(String(line));
  });
  return lines;
}

afterEach(() => {
  clearLineNotifyTokenCache();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Bangkok stamp", () => {
  it("shifts UTC into Asia/Bangkok without a 24:00 hour", () => {
    expect(formatBangkok(WHEN)).toBe("2026-12-15 13:09:00 (Asia/Bangkok)");
    expect(formatBangkok(new Date("2026-12-14T17:00:00.000Z"))).toBe("2026-12-15 00:00:00 (Asia/Bangkok)");
  });
});

describe("order notice", () => {
  it("includes the order, the LINE display name, the package, options, Bangkok time, and the admin link", () => {
    const text = buildOrderNotice({
      app,
      user,
      submittedAt: WHEN,
      adminBaseUrl: "https://loveyou.pmaxone.com/",
    });
    expect(text).toContain("[LoveYou] 새 주문이 접수되었습니다.");
    expect(text).toContain(`주문 ID: ${app.id}`);
    expect(text).toContain("고객: 테스트고객 (LINE 표시 이름)");
    expect(text).toContain("패키지: 스티커 16장 / 950바트");
    expect(text).toContain("옵션: 사람 · 움직이는 스티커 · 추가 자막 언어 1개 · PMax Lab에 맡김");
    expect(text).toContain("연락: LINE maxline · 전화 0812345678");
    expect(text).toContain("접수 시각: 2026-12-15 13:09:00 (Asia/Bangkok)");
    expect(text).toContain(`관리 페이지: https://loveyou.pmaxone.com/admin/applications/${app.id}`);
    expect(text).not.toContain("메모는 알림");
    expect(adminOrderUrl("https://loveyou.pmaxone.com/", app.id)).toBe(
      `https://loveyou.pmaxone.com/admin/applications/${app.id}`,
    );
  });

  it("labels a Google account and a still sticker set", () => {
    const text = buildOrderNotice({
      app: { ...app, characterType: "pet", animated: false, extraCaptionLanguages: 0, contactLineId: null, contactPhone: null },
      user: { ...user, provider: "google", display_name: "  Google\n이름  " },
      submittedAt: WHEN,
      adminBaseUrl: undefined,
    });
    expect(text).toContain("고객: Google 이름 (Google 표시 이름)");
    expect(text).toContain("옵션: 반려동물 · 정지 스티커 · 추가 자막 없음 · PMax Lab에 맡김");
    expect(text).not.toContain("연락:");
    expect(text).toContain("관리 페이지: https://loveyou.pmaxone.com/admin/applications/");
  });
});

describe("recipient list", () => {
  it("trims, dedupes, and drops values that are not LINE user ids", () => {
    const parsed = parseLineUserIds(` ${OWNER}, ${OWNER.toUpperCase()} , , not-an-id, ${SECOND} `);
    expect(parsed.valid).toEqual([OWNER, SECOND]);
    expect(parsed.invalid).toBe(1);
    expect(parsed.dropped).toBe(0);
    expect(parseLineUserIds("")).toEqual({ valid: [], invalid: 0, dropped: 0 });
    expect(parseLineUserIds(undefined).valid).toEqual([]);
  });
});

describe("LINE push", () => {
  it("posts one push per recipient and never puts the token in the logs", async () => {
    const calls: Call[] = [];
    const logs = captureConsole();
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response("{}", { status: 200 });
    });
    await pushLineOrderNotice(
      notifyEnv({ ADMIN_NOTIFY_LINE_USER_IDS: `${OWNER}, ${SECOND}` }),
      app,
      user,
      WHEN,
    );
    expect(calls).toHaveLength(2);
    expect(calls.every((call) => call.url === LINE_PUSH_ENDPOINT)).toBe(true);
    const bodies = calls.map((call) => JSON.parse(String(call.init?.body)) as { to: string; messages: { type: string; text: string }[] });
    expect(bodies.map((body) => body.to)).toEqual([OWNER, SECOND]);
    expect(bodies[0]?.messages).toEqual([{ type: "text", text: expect.stringContaining("새 주문이 접수되었습니다") }]);
    expect(bodies[0]?.messages[0]?.text).toContain("2026-12-15 13:09:00 (Asia/Bangkok)");
    const headers = new Headers(calls[0]?.init?.headers);
    expect(headers.get("authorization")).toBe(`Bearer ${TOKEN}`);
    expect(headers.get("content-type")).toBe("application/json");
    expect(logs.join("\n")).not.toContain(TOKEN);
    expect(logs.join("\n")).not.toContain("테스트고객");
    expect(logs.join("\n")).toContain("line_notify_sent");
  });

  it("skips quietly when the secrets are missing and does not call fetch", async () => {
    const calls: string[] = [];
    const logs = captureConsole();
    vi.stubGlobal("fetch", async (url: string | URL) => {
      calls.push(String(url));
      return new Response("{}", { status: 200 });
    });
    await expect(pushLineOrderNotice(notifyEnv({
      LINE_NOTIFY_CHANNEL_ACCESS_TOKEN: undefined,
      ADMIN_NOTIFY_LINE_USER_IDS: undefined,
    }), app, user, WHEN)).resolves.toBeUndefined();
    await expect(pushLineOrderNotice(notifyEnv({
      LINE_NOTIFY_CHANNEL_ACCESS_TOKEN: "   ",
      ADMIN_NOTIFY_LINE_USER_IDS: OWNER,
    }), app, user, WHEN)).resolves.toBeUndefined();
    await expect(pushLineOrderNotice(notifyEnv({
      ADMIN_NOTIFY_LINE_USER_IDS: "not-a-user-id",
    }), app, user, WHEN)).resolves.toBeUndefined();
    expect(calls).toEqual([]);
    expect(logs.join("\n")).toContain("line_notify_skipped");
    expect(logs.join("\n")).not.toContain(TOKEN);
  });

  it("keeps going when LINE rejects or the network fails", async () => {
    const tos: string[] = [];
    const logs = captureConsole();
    vi.stubGlobal("fetch", async (_url: string | URL, init?: RequestInit) => {
      const to = (JSON.parse(String(init?.body)) as { to: string }).to;
      tos.push(to);
      if (to === OWNER) return new Response(JSON.stringify({ message: `no ${TOKEN}` }), { status: 400 });
      throw new Error("network down");
    });
    await expect(
      pushLineOrderNotice(notifyEnv({ ADMIN_NOTIFY_LINE_USER_IDS: `${OWNER},${SECOND}` }), app, user, WHEN),
    ).resolves.toBeUndefined();
    expect(tos).toEqual([OWNER, SECOND]);
    expect(logs.join("\n")).not.toContain(TOKEN);
    expect(logs.join("\n")).toContain("line_notify_rejected");
    expect(logs.join("\n")).toContain("line_notify_failed");
  });
});

describe("stateless channel token", () => {
  const channelId = "1234567890";
  const channelSecret = "channel-secret-value";
  const minted = "minted-stateless-token";

  function statelessEnv(extra: Partial<Env> = {}): Env {
    return notifyEnv({
      LINE_NOTIFY_CHANNEL_ACCESS_TOKEN: undefined,
      LINE_NOTIFY_CHANNEL_ID: channelId,
      LINE_NOTIFY_CHANNEL_SECRET: channelSecret,
      ...extra,
    });
  }

  it("mints once, caches until near expiry, and uses the minted token on the push", async () => {
    const calls: Call[] = [];
    const logs = captureConsole();
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      if (String(url) === LINE_TOKEN_ENDPOINT) {
        return new Response(JSON.stringify({ token_type: "Bearer", access_token: minted, expires_in: 900 }), {
          status: 200,
        });
      }
      return new Response("{}", { status: 200 });
    });
    const started = WHEN.getTime();
    await pushLineOrderNotice(statelessEnv(), app, user, WHEN);
    await pushLineOrderNotice(statelessEnv(), app, user, new Date(started + 800_000));
    const tokenCalls = calls.filter((call) => call.url === LINE_TOKEN_ENDPOINT);
    expect(tokenCalls).toHaveLength(1);
    const form = new URLSearchParams(String(tokenCalls[0]?.init?.body));
    expect(form.get("grant_type")).toBe("client_credentials");
    expect(form.get("client_id")).toBe(channelId);
    expect(form.get("client_secret")).toBe(channelSecret);
    expect(new Headers(tokenCalls[0]?.init?.headers).get("content-type")).toBe("application/x-www-form-urlencoded");
    const pushes = calls.filter((call) => call.url === LINE_PUSH_ENDPOINT);
    expect(pushes).toHaveLength(2);
    expect(new Headers(pushes[0]?.init?.headers).get("authorization")).toBe(`Bearer ${minted}`);
    expect(logs.join("\n")).not.toContain(channelSecret);
    expect(logs.join("\n")).not.toContain(minted);

    await pushLineOrderNotice(
      statelessEnv(),
      app,
      user,
      new Date(started + 900_000 - LINE_TOKEN_REFRESH_SKEW_MS),
    );
    expect(calls.filter((call) => call.url === LINE_TOKEN_ENDPOINT)).toHaveLength(2);
  });

  it("keeps a fixed token and does not call the token endpoint", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string | URL) => {
      urls.push(String(url));
      return new Response("{}", { status: 200 });
    });
    await pushLineOrderNotice(
      statelessEnv({ LINE_NOTIFY_CHANNEL_ACCESS_TOKEN: TOKEN }),
      app,
      user,
      WHEN,
    );
    expect(urls).toEqual([LINE_PUSH_ENDPOINT]);
  });

  it("shares one in-flight mint", async () => {
    let tokenCalls = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal("fetch", async (url: string | URL) => {
      if (String(url) === LINE_TOKEN_ENDPOINT) {
        tokenCalls += 1;
        await gate;
        return new Response(JSON.stringify({ access_token: minted, expires_in: 900 }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });
    const env = statelessEnv();
    const first = resolveNotifyAccessToken(env, WHEN.getTime());
    const second = resolveNotifyAccessToken(env, WHEN.getTime());
    release();
    await expect(Promise.all([first, second])).resolves.toEqual([
      { ok: true, token: minted, via: "stateless" },
      { ok: true, token: minted, via: "stateless" },
    ]);
    expect(tokenCalls).toBe(1);
  });

  it("does not push or log the secret when minting fails", async () => {
    const urls: string[] = [];
    const logs = captureConsole();
    vi.stubGlobal("fetch", async (url: string | URL) => {
      urls.push(String(url));
      return new Response(JSON.stringify({ error: "invalid_client", error_description: channelSecret }), { status: 401 });
    });
    await expect(pushLineOrderNotice(statelessEnv(), app, user, WHEN)).resolves.toBeUndefined();
    expect(urls).toEqual([LINE_TOKEN_ENDPOINT]);
    const joined = logs.join("\n");
    expect(joined).toContain("line_token_mint_failed");
    expect(joined).toContain("line_notify_token_failed");
    expect(joined).not.toContain(channelSecret);
    expect(joined).not.toContain(minted);
  });

  it("skips when only the channel id is set", async () => {
    const urls: string[] = [];
    const logs = captureConsole();
    vi.stubGlobal("fetch", async (url: string | URL) => {
      urls.push(String(url));
      return new Response("{}", { status: 200 });
    });
    await pushLineOrderNotice(
      statelessEnv({ LINE_NOTIFY_CHANNEL_SECRET: undefined }),
      app,
      user,
      WHEN,
    );
    expect(urls).toEqual([]);
    expect(logs.join("\n")).toContain("line_notify_skipped");
  });
});

describe("order notifications", () => {
  it("sends the signed webhook and the LINE push, and a LINE failure does not reject", async () => {
    const calls: Call[] = [];
    captureConsole();
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      if (String(url) === LINE_PUSH_ENDPOINT) throw new Error("line down");
      return new Response("ok", { status: 200 });
    });
    let task: Promise<unknown> = Promise.resolve();
    expect(() =>
      scheduleOrderNotifications(
        {
          waitUntil(promise) {
            task = promise;
          },
        },
        notifyEnv({
          WEBHOOK_URL: "https://hooks.example/loveyou",
          WEBHOOK_SECRET: "hook-secret",
        }),
        app,
        user,
      ),
    ).not.toThrow();
    await expect(task).resolves.toBeUndefined();
    const urls = calls.map((call) => call.url);
    expect(urls).toContain("https://hooks.example/loveyou");
    expect(urls).toContain(LINE_PUSH_ENDPOINT);
    const hook = calls.find((call) => call.url.startsWith("https://hooks.example"));
    const payload = JSON.parse(String(hook?.init?.body)) as { event: string };
    expect(payload.event).toBe("application.created");
    const headers = new Headers(hook?.init?.headers);
    expect(headers.get("x-loveyou-signature")).toMatch(/^sha256=[0-9a-f]{64}$/);
  });

  it("still delivers the webhook when LINE secrets are unset", async () => {
    const urls: string[] = [];
    const logs = captureConsole();
    vi.stubGlobal("fetch", async (url: string | URL) => {
      urls.push(String(url));
      return new Response("ok", { status: 200 });
    });
    let task: Promise<unknown> = Promise.resolve();
    scheduleOrderNotifications(
      {
        waitUntil(promise) {
          task = promise;
        },
      },
      notifyEnv({
        LINE_NOTIFY_CHANNEL_ACCESS_TOKEN: undefined,
        ADMIN_NOTIFY_LINE_USER_IDS: undefined,
        WEBHOOK_URL: "https://hooks.example/loveyou",
        WEBHOOK_SECRET: "hook-secret",
      }),
      app,
      user,
    );
    await task;
    expect(urls).toEqual(["https://hooks.example/loveyou"]);
    expect(logs.join("\n")).toContain("line_notify_skipped");
  });

  it("does not throw when waitUntil itself fails", () => {
    const logs = captureConsole();
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 200 }));
    expect(() =>
      scheduleOrderNotifications(
        {
          waitUntil() {
            throw new Error("no ctx");
          },
        },
        notifyEnv(),
        app,
        user,
      ),
    ).not.toThrow();
    expect(logs.join("\n")).toContain("notify_schedule_failed");
  });
});

describe("deploy secrets stay optional", () => {
  it("does not add the notify secrets to the required check, and still syncs them when set", () => {
    const toml = readFileSync("wrangler.toml", "utf8");
    const start = toml.indexOf("required = [");
    const end = toml.indexOf("]", start);
    const required = toml.slice(start, end);
    for (const name of [
      "LINE_LOGIN_CHANNEL_ID",
      "LINE_LOGIN_CHANNEL_SECRET",
      "GOOGLE_CLIENT_ID",
      "GOOGLE_CLIENT_SECRET",
      "SESSION_SECRET",
      "ADMIN_EMAILS",
      "ADMIN_LINE_USER_IDS",
    ]) {
      expect(required).toContain(`"${name}"`);
    }
    expect(required).not.toContain("LINE_NOTIFY");
    expect(required).not.toContain("ADMIN_NOTIFY");
    expect(required).not.toContain("WEBHOOK_");

    const workflow = readFileSync(".github/workflows/deploy.yml", "utf8");
    expect(workflow).toContain("LINE_NOTIFY_CHANNEL_ACCESS_TOKEN");
    expect(workflow).toContain("LINE_NOTIFY_CHANNEL_ID");
    expect(workflow).toContain("LINE_NOTIFY_CHANNEL_SECRET");
    expect(workflow).toContain("ADMIN_NOTIFY_LINE_USER_IDS");
    expect(workflow).toContain("ADMIN_LINE_USER_IDS");
    expect(workflow).toContain('echo "Skipping empty secret: $name"');
    expect(workflow).not.toMatch(/^\s*set -x/m);

    const source = readFileSync("src/index.ts", "utf8");
    expect(source).toContain("scheduleOrderNotifications(c.executionCtx, c.env, application, auth.user)");
    expect(source).toContain('app.post("/line/webhook"');
    expect(source).not.toContain("waitUntil(notifyNewApplication");
  });
});

describe("dry-run script", () => {
  it("prints the test message and does not reveal the token or call LINE", () => {
    const result = spawnSync(process.execPath, ["scripts/line-notify-dry-run.mjs"], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        LINE_NOTIFY_CHANNEL_ACCESS_TOKEN: TOKEN,
        ADMIN_NOTIFY_LINE_USER_IDS: ` ${OWNER}, ${SECOND} `,
      },
      encoding: "utf8",
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("드라이런입니다");
    expect(result.stdout).toContain("[LoveYou] LINE 알림 테스트");
    expect(result.stdout).toContain("주문을 만들지 않았습니다.");
    expect(result.stdout).toContain(`to: ${OWNER}`);
    expect(result.stdout).not.toContain(TOKEN);
    expect(result.stderr).not.toContain(TOKEN);
  });

  it("refuses a missing secret or a non-user id without printing the value", () => {
    const missing = spawnSync(process.execPath, ["scripts/line-notify-dry-run.mjs"], {
      cwd: process.cwd(),
      env: { ...process.env, LINE_NOTIFY_CHANNEL_ACCESS_TOKEN: "", ADMIN_NOTIFY_LINE_USER_IDS: "" },
      encoding: "utf8",
    });
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain("LINE_NOTIFY_CHANNEL_ACCESS_TOKEN");

    const bad = spawnSync(process.execPath, ["scripts/line-notify-dry-run.mjs"], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        LINE_NOTIFY_CHANNEL_ACCESS_TOKEN: TOKEN,
        ADMIN_NOTIFY_LINE_USER_IDS: TOKEN,
      },
      encoding: "utf8",
    });
    expect(bad.status).toBe(1);
    expect(`${bad.stdout}${bad.stderr}`).not.toContain(TOKEN);
    expect(bad.stderr).toContain("값은 출력하지 않습니다");
  });

  it("recommends a stateless token and warns against the translator token and webhook", () => {
    const secret = "channel-secret-value";
    const result = spawnSync(process.execPath, ["scripts/line-notify-dry-run.mjs"], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        LINE_NOTIFY_CHANNEL_ACCESS_TOKEN: "",
        LINE_NOTIFY_CHANNEL_ID: "1234567890",
        LINE_NOTIFY_CHANNEL_SECRET: secret,
        ADMIN_NOTIFY_LINE_USER_IDS: OWNER,
      },
      encoding: "utf8",
    });
    const output = `${result.stdout}${result.stderr}`;
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("15분짜리 stateless 토큰");
    expect(result.stdout).toContain("드라이런입니다");
    expect(output).toContain("다시 발급하지 마세요");
    expect(output).toContain("pmaxlab-oa-translator");
    expect(output).toContain("웹훅 URL을 loveyou 로 바꾸지 마세요");
    expect(output).not.toContain(secret);

    const setup = readFileSync("docs/SETUP.md", "utf8");
    expect(setup).toContain("https://api.line.me/oauth2/v3/token");
    expect(setup).toContain("다시 발급하지 마세요");
    expect(setup).toContain("웹훅 URL을 바꾸지 마세요");
    expect(setup).not.toContain("Webhook URL을 `https://loveyou.pmaxone.com/line/webhook` 으로 둡니다");
  });
});
