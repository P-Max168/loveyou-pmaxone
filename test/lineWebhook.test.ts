import { afterEach, describe, expect, it, vi } from "vitest";
import { hmacBase64 } from "../src/crypto.ts";
import { handleLineWebhook, readLineWebhookSources } from "../src/lineWebhook.ts";
import worker from "../src/index.ts";

const SECRET = "channel-secret";
const USER_ID = "U8189cf6745fc0d808977bdb0b9f22995";

function followBody(text = "고객이 보낸 문장"): string {
  return JSON.stringify({
    destination: "Udeadbeefdeadbeefdeadbeefdeadbeef",
    events: [
      {
        type: "follow",
        source: { type: "user", userId: USER_ID },
        replyToken: "reply-token",
      },
      {
        type: "message",
        source: { type: "user", userId: USER_ID },
        message: { type: "text", text },
      },
    ],
  });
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
  vi.restoreAllMocks();
});

describe("LINE webhook sources", () => {
  it("keeps user ids and drops message text", () => {
    const sources = readLineWebhookSources(JSON.parse(followBody("비밀 문장")));
    expect(sources).toEqual([
      { eventType: "follow", userId: USER_ID, sourceType: "user" },
      { eventType: "message", userId: USER_ID, sourceType: "user" },
    ]);
    expect(JSON.stringify(sources)).not.toContain("비밀 문장");
    expect(readLineWebhookSources({ events: [] })).toEqual([]);
    expect(readLineWebhookSources(null)).toEqual([]);
  });
});

describe("LINE webhook handler", () => {
  it("logs the user id only when the signature matches", async () => {
    const body = followBody("로그에 남으면 안 되는 문장");
    const signature = await hmacBase64(SECRET, body);
    const logs = captureConsole();
    const ok = await handleLineWebhook(
      new Request("https://loveyou.pmaxone.com/line/webhook", {
        method: "POST",
        headers: { "content-type": "application/json", "x-line-signature": signature },
        body,
      }),
      { LINE_NOTIFY_CHANNEL_SECRET: SECRET } as Env,
    );
    expect(ok.status).toBe(200);
    const joined = logs.join("\n");
    expect(joined).toContain("line_webhook_user");
    expect(joined).toContain(USER_ID);
    expect(joined).toContain("\"eventType\":\"follow\"");
    expect(joined).not.toContain("로그에 남으면 안 되는 문장");
    expect(joined).not.toContain(SECRET);

    const denied = captureConsole();
    const bad = await handleLineWebhook(
      new Request("https://loveyou.pmaxone.com/line/webhook", {
        method: "POST",
        headers: { "x-line-signature": "not-the-signature" },
        body,
      }),
      { LINE_NOTIFY_CHANNEL_SECRET: SECRET } as Env,
    );
    expect(bad.status).toBe(401);
    expect(denied.join("\n")).not.toContain(USER_ID);
    expect(denied.join("\n")).toContain("line_webhook_bad_signature");
  });

  it("stays dark until the channel secret is set", async () => {
    const logs = captureConsole();
    const response = await handleLineWebhook(
      new Request("https://loveyou.pmaxone.com/line/webhook", {
        method: "POST",
        body: followBody(),
      }),
      {} as Env,
    );
    expect(response.status).toBe(404);
    expect(logs.join("\n")).toContain("line_webhook_skipped");
    expect(logs.join("\n")).not.toContain(USER_ID);
  });

  it("accepts LINE's empty verification event", async () => {
    const body = JSON.stringify({ destination: "Udeadbeefdeadbeefdeadbeefdeadbeef", events: [] });
    const signature = await hmacBase64(SECRET, body);
    const logs = captureConsole();
    const response = await handleLineWebhook(
      new Request("https://loveyou.pmaxone.com/line/webhook", {
        method: "POST",
        headers: { "x-line-signature": signature },
        body,
      }),
      { LINE_NOTIFY_CHANNEL_SECRET: SECRET } as Env,
    );
    expect(response.status).toBe(200);
    expect(logs.join("\n")).toContain("line_webhook_received");
  });
});

describe("worker route", () => {
  it("serves POST /line/webhook without a session", async () => {
    const body = followBody();
    const signature = await hmacBase64(SECRET, body);
    const logs = captureConsole();
    const response = await worker.fetch(
      new Request("https://loveyou.pmaxone.com/line/webhook", {
        method: "POST",
        headers: { "content-type": "application/json", "x-line-signature": signature },
        body,
      }),
      { LINE_NOTIFY_CHANNEL_SECRET: SECRET, PUBLIC_BASE_URL: "https://loveyou.pmaxone.com" } as Env,
      { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext,
    );
    expect(response.status).toBe(200);
    expect(logs.join("\n")).toContain(USER_ID);
    expect(logs.join("\n")).not.toContain("고객이 보낸 문장");
  });
});
