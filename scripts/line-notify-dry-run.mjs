#!/usr/bin/env node
/**
 * LoveYou 관리자 LINE 알림 확인.
 *
 * 주문을 만들지 않습니다. 기본은 드라이런이라 LINE에 보내지 않습니다.
 * 권장 자격 증명은 채널 ID와 채널 시크릿입니다. --send 때 15분짜리
 * stateless 토큰을 발급합니다. long-lived 토큰을 다시 발급하지 않습니다.
 *
 *   LINE_NOTIFY_CHANNEL_ID=... \
 *   LINE_NOTIFY_CHANNEL_SECRET=... \
 *   ADMIN_NOTIFY_LINE_USER_IDS=U... \
 *   node scripts/line-notify-dry-run.mjs
 *
 * 고정 토큰 LINE_NOTIFY_CHANNEL_ACCESS_TOKEN 이 있으면 그걸 쓰고 발급하지 않습니다.
 * 실제로 한 통을 보내려면 --send 를 붙입니다.
 * 시크릿은 환경 변수로만 넣습니다. 명령 인자에 붙이지 않습니다.
 *
 * 토큰 주소는 src/lineToken.ts 의 LINE_TOKEN_ENDPOINT 와 같습니다.
 * userId 정규식은 src/lineNotify.ts 의 LINE_USER_ID 와 같습니다.
 */

const PUSH_ENDPOINT = "https://api.line.me/v2/bot/message/push";
const TOKEN_ENDPOINT = "https://api.line.me/oauth2/v3/token";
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

console.error(
  "주의: @499ojibh 의 long-lived 채널 액세스 토큰을 다시 발급하지 마세요. pmaxlab-oa-translator 가 그 토큰을 쓰고 있으며, 다시 발급하면 그 봇이 멈춥니다.",
);
console.error(
  "주의: 이 채널의 웹훅 URL을 loveyou 로 바꾸지 마세요. pmaxlab-oa-translator 가 그 주소를 씁니다.",
);

const extra = process.argv.slice(2).filter((arg) => arg !== "--send");
if (extra.length > 0) {
  console.error("인자는 --send 만 받습니다. 시크릿은 환경 변수로 넣으세요.");
  process.exit(1);
}

const staticToken = (process.env.LINE_NOTIFY_CHANNEL_ACCESS_TOKEN ?? "").trim();
const channelId = (process.env.LINE_NOTIFY_CHANNEL_ID ?? "").trim();
const channelSecret = (process.env.LINE_NOTIFY_CHANNEL_SECRET ?? "").trim();
const parsed = parseIds(process.env.ADMIN_NOTIFY_LINE_USER_IDS);
const canMint = Boolean(channelId && channelSecret);
if ((!staticToken && !canMint) || parsed.valid.length === 0) {
  console.error("ADMIN_NOTIFY_LINE_USER_IDS 와 채널 자격 증명이 필요합니다.");
  console.error(
    "권장: LINE_NOTIFY_CHANNEL_ID 와 LINE_NOTIFY_CHANNEL_SECRET. 고정 토큰 LINE_NOTIFY_CHANNEL_ACCESS_TOKEN 이 있으면 그 값을 씁니다.",
  );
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
if (staticToken) {
  console.log("고정 채널 액세스 토큰을 사용합니다. 채널 ID와 시크릿이 있어도 이 토큰이 우선합니다.");
} else {
  console.log("채널 ID와 시크릿으로 15분짜리 stateless 토큰을 발급합니다. long-lived 토큰은 만들지 않습니다.");
}
console.log(`수신 ${parsed.valid.length}명`);
for (const id of parsed.valid) console.log(`to: ${id}`);
console.log("---");
console.log(text);

if (!send) process.exit(0);

function redact(value) {
  let out = value;
  for (const secret of [staticToken, channelSecret]) {
    if (secret) out = out.split(secret).join("(hidden)");
  }
  return out;
}

let bearer = staticToken;
if (!bearer) {
  try {
    const response = await fetch(TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: channelId,
        client_secret: channelSecret,
      }).toString(),
      signal: AbortSignal.timeout(5000),
    });
    const raw = await response.text();
    if (!response.ok) {
      console.error(`토큰 발급 실패 ${response.status}`);
      process.exit(2);
    }
    const parsedBody = JSON.parse(raw);
    bearer = typeof parsedBody.access_token === "string" ? parsedBody.access_token.trim() : "";
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    console.error(`토큰 발급 실패 ${name}`);
    process.exit(2);
  }
  if (!bearer) {
    console.error("토큰 발급 응답에 access_token 이 없습니다.");
    process.exit(2);
  }
  console.log("stateless 토큰을 발급했습니다. 값은 출력하지 않습니다.");
}

let failed = 0;
for (const to of parsed.valid) {
  try {
    const response = await fetch(PUSH_ENDPOINT, {
      method: "POST",
      headers: {
        authorization: `Bearer ${bearer}`,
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
