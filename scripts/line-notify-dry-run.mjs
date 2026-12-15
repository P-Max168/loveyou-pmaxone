#!/usr/bin/env node
/**
 * LoveYou 관리자 LINE 알림 확인.
 *
 * 주문을 만들지 않습니다. 기본은 드라이런이라 LINE에 보내지 않고
 * 테스트 문구와 수신자만 출력합니다.
 *
 *   LINE_NOTIFY_CHANNEL_ACCESS_TOKEN=... \
 *   ADMIN_NOTIFY_LINE_USER_IDS=U... \
 *   node scripts/line-notify-dry-run.mjs
 *
 * 실제로 한 통을 보내려면 --send 를 붙입니다.
 * 토큰은 환경 변수로만 넣습니다. 명령 인자에 붙이지 않습니다.
 *
 * userId 정규식은 src/lineNotify.ts 의 LINE_USER_ID 와 같습니다.
 */

const ENDPOINT = "https://api.line.me/v2/bot/message/push";
const USER_ID = /^U[0-9a-f]{32}$/i;

function bangkokNow(date = new Date()) {
  const shifted = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const pad = (value) => String(value).padStart(2, "0");
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())} ${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())} (Asia/Bangkok)`;
}

function parseIds(raw) {
  const valid = [];
  const seen = new Set();
  let invalid = 0;
  for (const part of (raw ?? "").split(",")) {
    const id = part.trim();
    if (!id) continue;
    if (!USER_ID.test(id)) {
      invalid += 1;
      console.error(
        `거절: 길이 ${id.length}. LINE userId는 U로 시작하는 33자입니다. 값은 출력하지 않습니다.`,
      );
      continue;
    }
    const key = id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    valid.push(id);
  }
  return { valid, invalid };
}

const extra = process.argv.slice(2).filter((arg) => arg !== "--send");
if (extra.length > 0) {
  console.error("인자는 --send 만 받습니다. 토큰은 환경 변수로 넣으세요.");
  process.exit(1);
}

const token = (process.env.LINE_NOTIFY_CHANNEL_ACCESS_TOKEN ?? "").trim();
const parsed = parseIds(process.env.ADMIN_NOTIFY_LINE_USER_IDS);
if (!token || parsed.valid.length === 0) {
  console.error("LINE_NOTIFY_CHANNEL_ACCESS_TOKEN 과 ADMIN_NOTIFY_LINE_USER_IDS 가 필요합니다.");
  console.error("수신 userId는 공식 계정 @499ojibh 기준입니다. docs/SETUP.md 를 보세요.");
  process.exit(1);
}

const text = [
  "[LoveYou] LINE 알림 테스트",
  "",
  "이 메시지는 주문 알림이 이 계정으로 오는지 확인하는 테스트입니다.",
  "주문을 만들지 않았습니다.",
  `시각: ${bangkokNow()}`,
].join("\n");

const send = process.argv.includes("--send");
console.log(send ? "전송합니다." : "드라이런입니다. LINE으로 보내지 않습니다. 실제로 보내려면 --send");
console.log(`수신 ${parsed.valid.length}명`);
for (const id of parsed.valid) console.log(`to: ${id}`);
console.log("---");
console.log(text);

if (!send) process.exit(0);

function redact(value) {
  return token ? value.split(token).join("(hidden)") : value;
}

let failed = 0;
for (const to of parsed.valid) {
  try {
    const response = await fetch(ENDPOINT, {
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
    if (!response.ok) {
      const detail = redact((await response.text()).slice(0, 200));
      console.error(`실패 ${response.status} to=${to} ${detail}`);
      failed += 1;
    } else {
      await response.body?.cancel();
      console.log(`보냄 to=${to}`);
    }
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    console.error(`실패 to=${to} ${name}`);
    failed += 1;
  }
}
process.exit(failed === 0 ? 0 : 2);
