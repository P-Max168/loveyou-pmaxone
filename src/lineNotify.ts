import type { NewApplication, UserRow } from "./db.ts";
import { resolveNotifyAccessToken } from "./lineToken.ts";
import { log } from "./log.ts";

/** Messaging API push. One recipient per request. */
export const LINE_PUSH_ENDPOINT = "https://api.line.me/v2/bot/message/push";

/**
 * LINE user IDs are `U` plus 32 hex characters.
 * https://developers.line.biz/en/docs/messaging-api/getting-user-ids/
 */
export const LINE_USER_ID = /^U[0-9a-f]{32}$/i;

const MAX_RECIPIENTS = 20;
const MAX_TEXT = 5000;

/** Asia/Bangkok is UTC+7 all year. Fixed offset keeps the stamp stable in Workers and tests. */
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;

export type ParsedLineUserIds = {
  valid: string[];
  invalid: number;
  dropped: number;
};

export function parseLineUserIds(raw: string | undefined): ParsedLineUserIds {
  const seen = new Set<string>();
  const all: string[] = [];
  let invalid = 0;
  for (const part of (raw ?? "").split(",")) {
    const id = part.trim();
    if (!id) continue;
    if (!LINE_USER_ID.test(id)) {
      invalid += 1;
      continue;
    }
    const key = id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    all.push(id);
  }
  return {
    valid: all.slice(0, MAX_RECIPIENTS),
    invalid,
    dropped: Math.max(0, all.length - MAX_RECIPIENTS),
  };
}

export function formatBangkok(date: Date): string {
  const shifted = new Date(date.getTime() + BANGKOK_OFFSET_MS);
  const pad = (value: number) => String(value).padStart(2, "0");
  const stamp = [
    `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`,
    `${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}`,
  ].join(" ");
  return `${stamp} (Asia/Bangkok)`;
}

export function adminOrderUrl(base: string | undefined, id: string): string {
  const root = (base ?? "").trim().replace(/\/$/, "") || "https://loveyou.pmaxone.com";
  return `${root}/admin/applications/${encodeURIComponent(id)}`;
}

function oneLine(value: string, max: number): string {
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (cleaned.length <= max) return cleaned;
  return `${cleaned.slice(0, max - 1)}…`;
}

function contactLine(app: NewApplication): string | null {
  const bits: string[] = [];
  if (app.contactLineId) bits.push(`LINE ${oneLine(app.contactLineId, 80)}`);
  if (app.contactPhone) bits.push(`전화 ${oneLine(app.contactPhone, 80)}`);
  return bits.length ? `연락: ${bits.join(" · ")}` : null;
}

export function buildOrderNotice(input: {
  app: NewApplication;
  user: UserRow;
  submittedAt: Date;
  adminBaseUrl: string | undefined;
}): string {
  const name = oneLine(input.user.display_name ?? "", 80) || "이름 없음";
  const via = input.user.provider === "line" ? "LINE 표시 이름" : "Google 표시 이름";
  const character = input.app.characterType === "pet" ? "반려동물" : "사람";
  const motion = input.app.animated ? "움직이는 스티커" : "정지 스티커";
  const langs =
    input.app.extraCaptionLanguages > 0
      ? `추가 자막 언어 ${input.app.extraCaptionLanguages}개`
      : "추가 자막 없음";
  const style = oneLine(input.app.stylePreference, 120) || "스타일 없음";
  const contact = contactLine(input.app);
  const lines = [
    "[LoveYou] 새 주문이 접수되었습니다.",
    "",
    `주문 ID: ${oneLine(input.app.id, 80)}`,
    `고객: ${name} (${via})`,
    `패키지: 스티커 ${input.app.stickerCount}장 / ${input.app.priceBaht}바트`,
    `옵션: ${character} · ${motion} · ${langs} · ${style}`,
  ];
  if (contact) lines.push(contact);
  lines.push(`접수 시각: ${formatBangkok(input.submittedAt)}`);
  lines.push(`관리 페이지: ${adminOrderUrl(input.adminBaseUrl, input.app.id)}`);
  const text = lines.join("\n");
  return text.length <= MAX_TEXT ? text : `${text.slice(0, MAX_TEXT - 1)}…`;
}

function redact(value: string, secret: string): string {
  if (!secret) return value;
  return value.split(secret).join("(hidden)");
}

async function lineErrorDetail(response: Response, token: string): Promise<string> {
  try {
    const raw = (await response.text()).slice(0, 300);
    try {
      const parsed = JSON.parse(raw) as { message?: unknown };
      if (typeof parsed.message === "string") return redact(parsed.message.slice(0, 200), token);
    } catch {
      // LINE sometimes returns a plain sentence.
    }
    return redact(raw.slice(0, 200), token);
  } catch {
    return "";
  }
}

async function pushOne(token: string, to: string, text: string, applicationId: string): Promise<number | null> {
  try {
    const response = await fetch(LINE_PUSH_ENDPOINT, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        to,
        messages: [{ type: "text", text }],
      }),
      signal: AbortSignal.timeout(5000),
    });
    const status = response.status;
    if (!response.ok) {
      const detail = await lineErrorDetail(response, token);
      log("error", "line_notify_rejected", { status, applicationId, to, detail });
      return status;
    }
    await response.body?.cancel();
    log("info", "line_notify_sent", { applicationId, to });
    return status;
  } catch (error) {
    log("error", "line_notify_failed", {
      applicationId,
      to,
      name: error instanceof Error ? error.name : "Error",
    });
    return null;
  }
}

/** Korean, and obviously not a real order. The first line is the label the owner looks for. */
export function buildTestNotice(now: Date): string {
  return [
    "[LoveYou] 테스트",
    "이 메시지는 주문이 아닙니다.",
    "알림 발송만 확인하는 테스트입니다.",
    `시각: ${formatBangkok(now)}`,
  ].join("\n");
}

export type TestPushResult = {
  ok: boolean;
  error: "unset" | "incomplete" | "mint_failed" | "no_recipients" | null;
  tokenStatus: number | null;
  results: { lineUserId: string; status: number | null }[];
};

/** One labelled test push per ADMIN_NOTIFY_LINE_USER_IDS entry. Returns each LINE HTTP status. */
export async function pushLineTestNotice(env: Env, now: Date = new Date()): Promise<TestPushResult> {
  const access = await resolveNotifyAccessToken(env, now.getTime());
  const parsed = parseLineUserIds(env.ADMIN_NOTIFY_LINE_USER_IDS);
  if (!access.ok && access.reason === "mint_failed") {
    log("error", "line_notify_token_failed", { applicationId: "notify-test", status: access.status });
    return { ok: false, error: "mint_failed", tokenStatus: access.status, results: [] };
  }
  const credentialsUnset = !access.ok && access.reason === "unset";
  const noList = parsed.valid.length === 0 && parsed.invalid === 0;
  if (credentialsUnset && noList) {
    return { ok: false, error: "unset", tokenStatus: null, results: [] };
  }
  if (!access.ok) {
    return { ok: false, error: access.reason === "unset" ? "unset" : "incomplete", tokenStatus: access.status, results: [] };
  }
  if (parsed.valid.length === 0) {
    return { ok: false, error: "no_recipients", tokenStatus: null, results: [] };
  }
  const text = buildTestNotice(now);
  const results: TestPushResult["results"] = [];
  for (const to of parsed.valid) {
    const status = await pushOne(access.token, to, text, "notify-test");
    results.push({ lineUserId: to, status });
  }
  return { ok: results.every((item) => item.status === 200), error: null, tokenStatus: null, results };
}

/** Safe query value for the admin banner. Never echoes a raw LINE body. */
export function notifyLineQuery(result: TestPushResult): string {
  if (result.error === "mint_failed") return "token";
  if (result.error === "no_recipients" || result.error === "incomplete") return "recipients";
  if (result.error === "unset" || result.results.length === 0) return "unset";
  return result.results.map((item) => (item.status === null ? "0" : String(item.status))).join(",");
}

/**
 * Push a Korean order notice to each admin LINE user id.
 * Never throws. A fixed channel access token wins. Otherwise a stateless
 * token is minted from the channel id and secret. Does not read
 * ADMIN_LINE_USER_IDS: that list is the LINE Login id, which matches this
 * official account only when both channels share a provider.
 */
export async function pushLineOrderNotice(
  env: Env,
  app: NewApplication,
  user: UserRow,
  now: Date = new Date(),
): Promise<void> {
  try {
    const access = await resolveNotifyAccessToken(env, now.getTime());
    const parsed = parseLineUserIds(env.ADMIN_NOTIFY_LINE_USER_IDS);
    if (!access.ok && access.reason === "mint_failed") {
      log("error", "line_notify_token_failed", { applicationId: app.id, status: access.status });
      return;
    }
    const credentialsUnset = !access.ok && access.reason === "unset";
    const noList = parsed.valid.length === 0 && parsed.invalid === 0;
    if (credentialsUnset && noList) {
      log("warn", "line_notify_skipped", { reason: "unset", applicationId: app.id });
      return;
    }
    if (!access.ok || parsed.valid.length === 0) {
      log("warn", "line_notify_skipped", {
        reason: "incomplete",
        hasStaticToken: Boolean(env.LINE_NOTIFY_CHANNEL_ACCESS_TOKEN?.trim()),
        hasChannelId: Boolean(env.LINE_NOTIFY_CHANNEL_ID?.trim()),
        hasChannelSecret: Boolean(env.LINE_NOTIFY_CHANNEL_SECRET?.trim()),
        recipientCount: parsed.valid.length,
        invalidCount: parsed.invalid,
        applicationId: app.id,
      });
      return;
    }
    if (parsed.invalid > 0 || parsed.dropped > 0) {
      log("warn", "line_notify_recipients_trimmed", {
        applicationId: app.id,
        invalidCount: parsed.invalid,
        dropped: parsed.dropped,
      });
    }
    const text = buildOrderNotice({
      app,
      user,
      submittedAt: now,
      adminBaseUrl: env.PUBLIC_BASE_URL,
    });
    for (const to of parsed.valid) {
      await pushOne(access.token, to, text, app.id);
    }
  } catch (error) {
    log("error", "line_notify_failed", {
      applicationId: app.id,
      name: error instanceof Error ? error.name : "Error",
    });
  }
}

/**
 * Push one plain Korean text to each ADMIN_NOTIFY_LINE_USER_IDS entry. Never throws.
 * Returns how many pushes LINE accepted.
 */
export async function pushAdminText(env: Env, text: string, tag: string, now: Date = new Date()): Promise<number> {
  try {
    const access = await resolveNotifyAccessToken(env, now.getTime());
    const parsed = parseLineUserIds(env.ADMIN_NOTIFY_LINE_USER_IDS);
    if (!access.ok || parsed.valid.length === 0) {
      log("warn", "line_admin_text_skipped", { tag, tokenOk: access.ok, recipientCount: parsed.valid.length });
      return 0;
    }
    const body = text.length <= MAX_TEXT ? text : `${text.slice(0, MAX_TEXT - 1)}…`;
    let sent = 0;
    for (const to of parsed.valid) {
      if ((await pushOne(access.token, to, body, tag)) === 200) sent += 1;
    }
    return sent;
  } catch (error) {
    log("error", "line_admin_text_failed", { tag, name: error instanceof Error ? error.name : "Error" });
    return 0;
  }
}
