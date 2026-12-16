# 주문 비서 봇 API

loveyou.pmaxone.com 이 소유자의 외부 비서에게 새 주문과 @499ojibh 1:1 상담을 넘기는 방법입니다. 시크릿 값은 이 문서에 적지 않습니다. 예시는 환경 변수만 사용합니다.

채널 웹훅 URL은 `pmaxlab-oa-translator` 가 그대로 씁니다. 이 Worker로 옮기지 않습니다. 번역 Worker가 원본을 `POST /line/oa-events` 로 넘깁니다. 계약은 [SETUP.md](SETUP.md) 11절과 같습니다.

- 본문: LINE이 보낸 원본 바이트. 다시 JSON으로 만들지 않습니다.
- 헤더: `x-line-signature` 원본.
- 호출은 fire-and-forget 입니다. 서명 검증은 `LINE_NOTIFY_CHANNEL_SECRET` 입니다.

아래 시크릿은 모두 선택입니다. `wrangler.toml` 의 `[secrets] required` 에 없습니다.

| 이름 | 하는 일 |
| --- | --- |
| `BOT_WAKE_URL` | https 주소. 새 주문과 고객 LINE 이벤트를 POST합니다. |
| `BOT_WAKE_SECRET` | 그 POST의 `Authorization: Bearer` 값. URL과 둘 다 있어야 보냅니다. |
| `BOT_API_KEY` | `/bot/*` 인증. 비어 있으면 그 경로는 404입니다. |

깨우기와 발송이 실패해도 고객의 신청·로그인 응답은 바꾸지 않습니다.

## 깨우기

`BOT_WAKE_URL` 로 `Content-Type: application/json`, `Authorization: Bearer $BOT_WAKE_SECRET` 를 보냅니다.

```json
{
  "type": "order.created",
  "order_id": "11111111-1111-4111-8111-111111111111",
  "line_user_id": null,
  "message": "LY-ABCDEFGH person 8 100",
  "ts": "2026-12-15T06:53:00.000Z"
}
```

```json
{
  "type": "line.message",
  "order_id": "11111111-1111-4111-8111-111111111111",
  "line_user_id": "U0123456789abcdef0123456789abcdef",
  "message": "주문 LY-ABCDEFGH 상담 시작",
  "ts": "2026-12-15T07:01:00.000Z"
}
```

- `type`: `order.created` 또는 `line.message`.
- `order_id`: 연결된 주문. 아직 모르면 `null`.
- `line_user_id`: 공식 계정(@499ojibh)이 보는 userId. 주문만 있고 아직 연결 전이면 `null`.
- `message`: 텍스트 요약, `follow`, `unfollow`, 또는 사진. 사진 한 장은 `image:<photo id>` 입니다. 저장에 실패하면 `image` 만 갑니다. 같은 사용자의 사진이 약 20초 안에 여러 장 오면 한 번만 깨우고, `message` 에 `image:<id>,image:<id>` 처럼 붙입니다.
- `ts`: ISO-8601 UTC.
- `event_id`: 깨우기마다 붙는 고정 id입니다. `order.created:<주문 id>`, `line:<webhookEventId>`, 사진 묶음은 `line-images:<첫 webhookEventId>` 입니다. 같은 `event_id` 가 다시 오면 비서는 한 번만 처리합니다.

`line_user_id` 는 LINE Login의 `sub` 와 다를 수 있습니다. 프로바이더가 다를 때 둘은 다른 값입니다.

## 주문과 고객 연결

주문 코드만으로는 주문 주인이라고 보지 않습니다. 코드는 전달되거나 캡처로 보일 수 있습니다. LoveYou의 LINE Login과 @499ojibh 는 같은 프로바이더라서, 주문한 LINE Login 계정의 `sub` 가 공식 계정 userId와 같습니다.

1. 들어온 userId가 LINE Login 사용자(`provider = line`)의 `sub` 와 같으면 그 계정의 가장 최근 주문에 연결합니다.
2. 신청 직후 화면의 **LINE으로 상담 시작** 은 `https://line.me/R/oaMessage/@499ojibh/?` 뒤에 주문 코드가 들어 있는 메시지를 붙입니다. 코드가 그 주문을 낸 LINE Login 계정(`sub` == 보낸 userId)에서 왔고 주문이 다른 사람과 연결돼 있지 않을 때만 그 주문에 연결합니다. 그때는 1번보다 우선합니다.
3. 그 밖의 경우(Google 로그인 주문, 다른 사람이 보낸 코드, 이미 다른 사람과 연결된 주문)는 연결하지 않습니다. 보낸 사람에게 그 사람 메시지 언어(한국어·태국어·영어, 기본 태국어)로 "확인 후 연락" 안내를 한 번 보내고, `ADMIN_NOTIFY_LINE_USER_IDS` 로 `[LoveYou] 주문 코드 연결 보류` 알림을 보냅니다. 같은 사람에게는 10분에 한 번만 보냅니다. 이 안내는 대화 기록에 `event_type = code_unmatched` 발신으로 남습니다.
4. 소유자가 주문 주인을 확인한 뒤에만 `POST /bot/orders/:id/link` 로 연결합니다.
5. 연결되지 않은 메시지도 저장하고 깨웁니다. 그때 `order_id` 는 `null` 입니다.

그룹·룸 이벤트는 저장하지 않고 깨우지 않습니다.

## 인증

```bash
export BASE=https://loveyou.pmaxone.com
export BOT_API_KEY=...
curl -sS -H "Authorization: Bearer $BOT_API_KEY" "$BASE/bot/orders?status=received"
```

키가 없으면 404 `{ "ok": false, "error": "not_found" }` 입니다. 키가 있는데 Bearer가 다르면 401 `{ "ok": false, "error": "unauthorized" }` 입니다. 비교는 상수 시간입니다. 너무 많은 요청은 429 `{ "ok": false, "error": "rate_limited" }` 이고 `Retry-After: 60` 입니다. 조회는 분당 120, 발송·상태 변경은 분당 30, 시안 업로드는 분당 20입니다. 잘못된 키는 IP당 분당 30에서 막습니다.

## GET /bot/orders/:id

주문 필드, 패키지(장수·가격·움직이는 스티커·추가 언어), 스타일, 메모, 연락처, 로그인 제공자와 `sub`, 연결된 공식 계정 userId, 사진 목록입니다. 사진 `url` 은 15분짜리 서명 주소이고 쿠키 없이 열립니다.

```bash
curl -sS -H "Authorization: Bearer $BOT_API_KEY" \
  "$BASE/bot/orders/11111111-1111-4111-8111-111111111111"
```

없는 주문은 404 `{ "ok": false, "error": "order_not_found" }` 입니다.

## GET /bot/orders

`status` 는 `received`, `paid`, `drafting`, `revising`, `review`, `done`, `cancelled` 중 하나입니다. 비우면 전체입니다. `since` 는 ISO-8601이고 `updated_at` 이 그 시각 이후인 주문만 반환합니다. 최대 50건, 최근 수정순입니다.

```bash
curl -sS -G -H "Authorization: Bearer $BOT_API_KEY" \
  --data-urlencode "status=paid" \
  --data-urlencode "since=2026-12-15T00:00:00.000Z" \
  "$BASE/bot/orders"
```

## GET /bot/conversations/:lineUserId

최근 메시지 50건(오래된 순), 양방향, 연결된 주문, `can_push` 입니다. `:lineUserId` 는 `U` 와 16진수 32자입니다. 사진이 있으면 `url` 은 15분짜리 서명 주소입니다. 주문이 아직 연결되지 않아도 그 주소로 이미지를 엽니다.

```bash
curl -sS -H "Authorization: Bearer $BOT_API_KEY" \
  "$BASE/bot/conversations/U0123456789abcdef0123456789abcdef"
```

## POST /bot/notify-test

주문을 만들지 않고, 관리자 알림과 같은 토큰으로 `ADMIN_NOTIFY_LINE_USER_IDS`에 `[LoveYou] 테스트` 메시지를 한 통씩 보냅니다. 본문에는 주문이 아니라고 적혀 있습니다. `results[].status`가 LINE API 상태 코드입니다. 모두 200이면 `ok`는 true입니다.

```bash
curl -sS -X POST -H "Authorization: Bearer $BOT_API_KEY" "$BASE/bot/notify-test"
```

```json
{ "ok": true, "error": null, "token_status": null, "results": [{ "line_user_id": "U0123456789abcdef0123456789abcdef", "status": 200 }] }
```

## POST /bot/line/send

공식 계정을 친구 추가했거나 1:1 메시지를 보낸 userId에게만 보냅니다. 그 전에는 403 `{ "ok": false, "error": "not_a_friend" }` 이고 LINE으로 나가지 않습니다. 한 번에 1~5개. 텍스트는 5000자 이하. 이미지 URL은 이 사이트 주소의 `/examples/...` 또는 `/media/bot-assets/...` 만 허용합니다. 다른 도메인은 403 `foreign_image` 입니다. 시안(`bot-assets`)은 받는 사람에게 연결된 주문의 시안이어야 하고, 아니면 403 `asset_not_for_recipient` 입니다. 발송에 성공하면 D1에 발신 기록으로 남습니다.

토큰은 관리자 알림과 같습니다. `LINE_NOTIFY_CHANNEL_ACCESS_TOKEN` 이 있으면 그 값을 쓰고, 없으면 `LINE_NOTIFY_CHANNEL_ID` 와 `LINE_NOTIFY_CHANNEL_SECRET` 으로 15분짜리 stateless 토큰을 발급합니다. long-lived 토큰은 다시 발급하지 않습니다.

```bash
curl -sS -X POST -H "Authorization: Bearer $BOT_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"line_user_id":"U0123456789abcdef0123456789abcdef","messages":[{"type":"text","text":"시안을 보냅니다."},{"type":"image","url":"https://loveyou.pmaxone.com/media/bot-assets/....png?exp=1&sig=abc"}]}' \
  "$BASE/bot/line/send"
```

이미지 메시지는 LINE에 `originalContentUrl` 과 `previewImageUrl` 둘 다 이 URL로 나갑니다. LINE 미리보기는 1MB 이하 JPEG/PNG여야 합니다.

## POST /bot/orders/:id/status

관리 화면과 같은 전이만 허용합니다. 잘못된 전이는 409 `{ "ok": false, "error": "transition", "allowed": [...] }` 입니다. `note` 가 있으면 관리 메모 끝에 시각과 함께 붙입니다. `note` 한 건은 1000자까지이고, 넘으면 400 `bad_note` 입니다. 메모 전체는 2000자까지이며 넘으면 오래된 앞부분부터 잘립니다. 동시에 두 요청이 같은 주문을 바꾸면 하나만 성공하고 나머지는 409 입니다.

```bash
curl -sS -X POST -H "Authorization: Bearer $BOT_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"status":"paid","note":"입금 확인"}' \
  "$BASE/bot/orders/11111111-1111-4111-8111-111111111111/status"
```

## POST /bot/orders/:id/link

소유자가 주문 주인을 확인한 뒤 공식 계정 userId를 주문에 연결합니다. 본문은 `{ "line_user_id": "U..." }` 입니다. 그 userId가 공식 계정에 한 번도 말을 건 적이 없으면 403 `not_a_friend`, 주문이 이미 다른 userId와 연결돼 있으면 409 `already_linked` 입니다. 연결된 주문은 옮기지 않습니다. 연결하면 그 사람이 전에 보낸 미연결 사진도 이 주문에 붙습니다. 제한은 상태 변경과 같은 분당 30입니다.

## POST /bot/orders/:id/assets

시안 PNG를 R2에 저장하고, LINE이 쿠키 없이 가져갈 수 있는 https 주소를 돌려줍니다. 본문은 `image/png` 원본이거나 `multipart/form-data` 의 `file` 입니다. PNG 매직 바이트, 첫 IHDR, 마지막 IEND 를 확인합니다(완전한 디코딩은 아님). 최대 1MB입니다. 더 크면 413 `{ "ok": false, "error": "too_large" }` 입니다. 이 한도는 LINE 이미지의 미리보기 제한과 같습니다. 이 API는 원본과 미리보기에 같은 파일을 씁니다.

```bash
curl -sS -X POST -H "Authorization: Bearer $BOT_API_KEY" \
  -H "Content-Type: image/png" \
  --data-binary @draft.png \
  "$BASE/bot/orders/11111111-1111-4111-8111-111111111111/assets"
```

응답:

```json
{
  "ok": true,
  "asset_id": "22222222-2222-4222-8222-222222222222",
  "url": "https://loveyou.pmaxone.com/media/bot-assets/22222222-2222-4222-8222-222222222222?exp=...&sig=...",
  "preview_url": "https://loveyou.pmaxone.com/media/bot-assets/22222222-2222-4222-8222-222222222222?exp=...&sig=...&preview=1",
  "content_type": "image/png",
  "size_bytes": 12000
}
```

`url` 과 `preview_url` 은 24시간 동안 유효합니다. `POST /bot/line/send` 의 이미지 `url` 에 `url` 또는 `preview_url` 을 넣으면 됩니다.

## 고객 사진

고객이 공식 계정으로 보낸 이미지는 `https://api-data.line.me/v2/bot/message/{messageId}/content` 에서 받아 R2에 넣고, 주문이 연결되면 그 주문의 사진 목록에 포함합니다. 깨우기의 `image:<photo id>` 가 그 행의 id입니다. 주문 조회의 서명 URL로 엽니다.
