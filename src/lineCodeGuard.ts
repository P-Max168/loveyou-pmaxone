import { addLineMessage, type CodeOrder } from "./lineChat.ts";
import { formatBangkok, LINE_PUSH_ENDPOINT, pushAdminText } from "./lineNotify.ts";
import { resolveNotifyAccessToken } from "./lineToken.ts";
import { log } from "./log.ts";

/** Why an order code in a chat did not link the sender to that order. */
export type CodeVerdict = "ok" | "not_line_login" | "different_sender" | "already_linked";

export type UnmatchedCode = {
  code: string;
  applicationId: string;
  reason: Exclude<CodeVerdict, "ok">;
};

/** One customer reply and one admin notice per sender in this window. */
export const CODE_NOTICE_WINDOW_MS = 10 * 60 * 1000;

/**
 * The order code alone is not proof of ownership: it can be forwarded or shown in a screenshot.
 * A code links only when the sender is the LINE Login account that placed the order. LoveYou's
 * LINE Login and @499ojibh share one provider, so that login's sub equals the OA userId.
 */
export function codeOwnerVerdict(order: CodeOrder, oaUserId: string): CodeVerdict {
  if (order.ownerProvider !== "line" || !order.ownerSub) return "not_line_login";
  if (order.ownerSub !== oaUserId) return "different_sender";
  if (order.oaLineUserId && order.oaLineUserId !== oaUserId) return "already_linked";
  return "ok";
}

export type ReplyLang = "ko" | "th" | "en";

/** Pick the reply language from the customer's own message. Thai is the site fallback. */
export function replyLangFor(text: string): ReplyLang {
  const plain = text.replace(/LY-[A-Z0-9]{8}/gi, " ");
  if (/[\u0E00-\u0E7F]/.test(plain)) return "th";
  if (/[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/.test(plain)) return "ko";
  if (/[A-Za-z]/.test(plain)) return "en";
  return "th";
}

/** Written for each audience, not translated line by line. No price wording here. */
export const CODE_UNMATCHED_REPLY: Record<ReplyLang, string> = {
  ko: "주문 코드 잘 받았어요! 다만 이 LINE 계정이 주문하실 때 로그인한 계정인지 바로 확인되지 않아서, 자동으로 연결하지는 않았어요. 담당자가 확인한 뒤 이 채팅으로 다시 연락드릴게요.",
  th: "ได้รับรหัสคำสั่งซื้อแล้วค่ะ แต่ระบบยังยืนยันไม่ได้ว่าบัญชี LINE นี้เป็นบัญชีเดียวกับที่ใช้เข้าสู่ระบบตอนสั่ง เลยยังไม่ได้ผูกคำสั่งซื้อให้อัตโนมัติ ทีมงานจะตรวจสอบแล้วติดต่อกลับในแชตนี้นะคะ",
  en: "Thanks, we've got your order code! We couldn't confirm that this LINE account is the one you signed in with when you ordered, so we haven't linked them automatically. Our team will check and get back to you in this chat.",
};

const REASON_KO: Record<UnmatchedCode["reason"], string> = {
  not_line_login: "주문이 LINE 로그인이 아닌 방법(Google 등)으로 접수됨",
  different_sender: "주문자의 LINE 로그인 계정과 보낸 사람이 다름",
  already_linked: "이 주문은 이미 다른 LINE 사용자와 연결됨",
};

export function buildCodeUnmatchedNotice(input: {
  oaUserId: string;
  unmatched: UnmatchedCode[];
  replied: boolean;
  now: Date;
}): string {
  const lines = ["[LoveYou] 주문 코드 연결 보류", ""];
  for (const item of input.unmatched.slice(0, 5)) {
    lines.push(`주문 코드: ${item.code}`);
    lines.push(`주문 ID: ${item.applicationId}`);
    lines.push(`이유: ${REASON_KO[item.reason]}`);
    lines.push("");
  }
  lines.push(`보낸 LINE userId: ${input.oaUserId}`);
  lines.push(input.replied ? "고객에게 '확인 후 연락' 안내를 보냈습니다." : "고객 안내 발송은 실패했습니다.");
  lines.push("주문 주인이 맞으면 비서가 POST /bot/orders/{주문 ID}/link 로 연결합니다(맥스님 확인 후).");
  lines.push(`시각: ${formatBangkok(input.now)}`);
  return lines.join("\n");
}

/**
 * The sender gets a short native-language note and the owner gets a LINE notice.
 * Never throws. At most once per sender per CODE_NOTICE_WINDOW_MS.
 */
export async function handleUnmatchedCode(
  env: Env,
  input: { oaUserId: string; text: string; unmatched: UnmatchedCode[] },
  now: Date = new Date(),
): Promise<void> {
  try {
    if (!env.DB || typeof env.DB.prepare !== "function") return;
    const since = new Date(now.getTime() - CODE_NOTICE_WINDOW_MS).toISOString();
    const recent = await env.DB.prepare(
      "SELECT 1 AS hit FROM line_messages WHERE oa_user_id = ? AND event_type = 'code_unmatched' AND created_at >= ? LIMIT 1",
    )
      .bind(input.oaUserId, since)
      .first<{ hit: number }>();
    if (recent) {
      log("info", "oa_code_unmatched_quiet", { oaUserId: input.oaUserId });
      return;
    }
    const lang = replyLangFor(input.text);
    const text = CODE_UNMATCHED_REPLY[lang];
    let replied = false;
    const access = await resolveNotifyAccessToken(env, now.getTime());
    if (access.ok) {
      try {
        const response = await fetch(LINE_PUSH_ENDPOINT, {
          method: "POST",
          headers: { authorization: `Bearer ${access.token}`, "content-type": "application/json" },
          body: JSON.stringify({ to: input.oaUserId, messages: [{ type: "text", text }] }),
          signal: AbortSignal.timeout(8000),
        });
        replied = response.ok;
        await response.body?.cancel().catch(() => undefined);
        if (!response.ok) log("error", "oa_code_unmatched_reply_rejected", { status: response.status });
      } catch (error) {
        log("error", "oa_code_unmatched_reply_failed", { name: error instanceof Error ? error.name : "Error" });
      }
    }
    // Recorded even when the push failed, so a retrying sender does not flood the owner.
    await addLineMessage(env.DB, {
      id: crypto.randomUUID(),
      oaUserId: input.oaUserId,
      direction: "out",
      eventType: "code_unmatched",
      messageType: "text",
      text: replied ? text : `(not sent) ${text}`,
      photoId: null,
      r2Key: null,
      contentType: null,
      sizeBytes: null,
      lineMessageId: null,
      applicationId: null,
      createdAt: now.toISOString(),
    });
    await pushAdminText(env, buildCodeUnmatchedNotice({ oaUserId: input.oaUserId, unmatched: input.unmatched, replied, now }), "code-unmatched");
  } catch (error) {
    log("error", "oa_code_unmatched_failed", { name: error instanceof Error ? error.name : "Error" });
  }
}
