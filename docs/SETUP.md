# LoveYou 배포 설정

loveyou.pmaxone.com 을 Cloudflare Workers로 띄우는 순서입니다. 시크릿 **값**은 이 문서와 git에 적지 않습니다. 이름만 적습니다.

## 1. Cloudflare 리소스

1. [Cloudflare 대시보드](https://dash.cloudflare.com/)에서 이 사이트를 둘 계정으로 로그인합니다.
2. D1 데이터베이스를 만듭니다. 이름 예: `loveyou-db`.
3. 만들어진 데이터베이스의 ID(UUID)를 `wrangler.toml`의 `database_id`에 넣습니다. 지금 들어 있는 `00000000-0000-0000-0000-000000000000`은 자리표시자입니다.
4. R2 버킷을 만듭니다. 이름: `loveyou-photos`. 공개 도메인은 켜지 않습니다. 사진은 Worker가 서명한 주소로만 읽습니다.
5. 첫 스키마는 배포 워크플로가 `wrangler d1 migrations apply loveyou-db --remote`로 적용합니다. 수동으로 하려면 같은 명령을 로컬에서 실행합니다.

## 2. LINE Login 채널

공식 계정은 [@499ojibh](https://line.me/R/ti/p/@499ojibh) 입니다. `bot_prompt=aggressive`가 동작하려면 **이 계정의 Messaging API 채널과 같은 프로바이더**에 LINE Login 채널이 있고, 그 Login 채널에 이 공식 계정이 연결되어 있어야 합니다.

1. [LINE Developers Console](https://developers.line.biz/console/)에 로그인합니다.
2. @499ojibh 의 Messaging API 채널이 들어 있는 **같은 프로바이더**를 엽니다. 새 프로바이더에 만들지 않습니다.
3. 그 프로바이더 안에 LINE Login 채널을 만듭니다. 앱 유형은 Web app 입니다.
4. LINE Login 채널의 Basic settings에서 Channel ID와 Channel secret을 확인합니다. 값은 `LINE_LOGIN_CHANNEL_ID`, `LINE_LOGIN_CHANNEL_SECRET`으로만 넣습니다.
5. 같은 탭의 **Linked LINE Official Account**에서 Edit를 누르고 @499ojibh 를 선택한 뒤 Update 합니다. 연결할 수 있는 조건은 다음 두 가지입니다.
   - Messaging API 채널과 LINE Login 채널이 같은 프로바이더에 있을 것
   - 본인이 두 채널(Login 채널과 공식 계정)의 관리자일 것
6. LINE Login 탭에서 Callback URL을 추가합니다.
   - `https://loveyou.pmaxone.com/auth/line/callback`
   - 로컬 확인용: `http://127.0.0.1:8787/auth/line/callback` 와 `http://localhost:8787/auth/line/callback`
7. OpenID Connect의 이메일 권한을 신청합니다. 사이트는 scope `profile openid email`을 요청합니다. 이메일 권한이 승인되기 전에는 로그인은 되지만 이메일이 비어 있을 수 있습니다. 관리자 허용은 그때 `ADMIN_LINE_USER_IDS`에 LINE user id(`sub`)를 넣는 쪽이 확실합니다.
8. 인가 URL에는 `bot_prompt=aggressive`가 붙습니다. 동의 화면 다음에 공식 계정을 친구로 추가하는 화면이 열립니다. 코드는 이 값을 하드코드하지 않고 로그인 시작 시 항상 넣습니다.

참고: [Add a LINE Official Account as a friend when logged in](https://developers.line.biz/en/docs/line-login/link-a-bot/)

## 3. Google OAuth 클라이언트

1. [Google Cloud Console](https://console.cloud.google.com/)에서 OAuth 클라이언트 ID를 만듭니다. 유형은 웹 애플리케이션입니다.
2. 승인된 리디렉션 URI:
   - `https://loveyou.pmaxone.com/auth/google/callback`
   - 로컬: `http://127.0.0.1:8787/auth/google/callback`, `http://localhost:8787/auth/google/callback`
3. 승인된 JavaScript 원본: `https://loveyou.pmaxone.com`
4. 클라이언트 ID와 시크릿은 `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`입니다. scope는 `openid email profile`입니다.
5. 로그인 화면에서 Google을 고르면 바로 OAuth로 가지 않습니다. “스티커 제작은 LINE 아이디로 로그인하는 게 좋아요” 안내가 먼저 나오고, LINE으로 바꾸거나 Google로 계속할 수 있습니다.
6. 로그인을 시작한 브라우저에만 `loveyou_oauth` 쿠키가 생깁니다. 콜백은 그 쿠키가 시작 때 저장한 값과 같을 때만 세션을 만듭니다. 다른 사람에게 콜백 주소를 보내도 그 사람 계정으로 로그인되지 않습니다.

첫 관리자는 Google 이메일로 넣는 편이 수월합니다. 그 계정으로 `/admin`에 들어가면 LINE 사용자 ID가 신청 상세에 보이고, 그 값을 `ADMIN_LINE_USER_IDS`에 추가하면 됩니다.

## 4. Worker 시크릿

프로젝트 루트에서 이름만 지정해 넣습니다. 터미널에 값을 붙인 채로 명령을 남기지 말고, `wrangler secret put`의 입력 프롬프트나 GitHub Actions 시크릿을 사용합니다. GitHub 시크릿으로 넣고 Deploy 워크플로가 Worker에 복사하게 하는 방법은 5절을 보세요.

필수:

- `LINE_LOGIN_CHANNEL_ID`
- `LINE_LOGIN_CHANNEL_SECRET`
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `SESSION_SECRET` (세션 쿠키와 사진 URL HMAC. `openssl rand -base64 32` 정도로 길게)
- `ADMIN_EMAILS` (쉼표로 구분, 대소문자 무시)
- `ADMIN_LINE_USER_IDS` (쉼표로 구분한 LINE user id. 비어 있어도 시크릿 자체는 있는 편이 좋습니다)

선택:

- `PAYMENT_BANK_NAME`
- `PAYMENT_ACCOUNT_NAME`
- `PAYMENT_ACCOUNT_NUMBER`
- `PAYMENT_PROMPTPAY_ID`

계좌 정보가 비어 있으면 결제 섹션에 해당 환경 변수 이름만 안내하고, 번호는 표시하지 않습니다. 계좌 번호를 소스에 적지 않습니다.

- `WEBHOOK_URL` (https만)
- `WEBHOOK_SECRET`

둘 다 있을 때만 신규 신청 후 `application.created` JSON을 POST합니다. 헤더는 `X-Loveyou-Timestamp`(unix 초)와 `X-Loveyou-Signature: sha256=<hex>`입니다. 서명은 `HMAC-SHA256(WEBHOOK_SECRET, timestamp + "." + rawBody)`입니다. 받는 쪽은 시각 차이가 5분을 넘으면 거절하는 것을 권합니다. 본문에는 신청 내용과 계정 식별자가 들어 갑니다. 사진 파일은 포함하지 않습니다. 이 웹훅은 LINE 푸시와 따로 동작합니다. 둘 중 하나만 켜도 됩니다.

- `LINE_NOTIFY_CHANNEL_ACCESS_TOKEN`
- `LINE_NOTIFY_CHANNEL_SECRET`
- `ADMIN_NOTIFY_LINE_USER_IDS`

이 세 이름은 새 주문을 관리자 LINE으로 알릴 때 씁니다. **선택**입니다. 비어 있으면 알림만 건너뛰고 경고 로그만 남깁니다. 신청 저장은 실패하지 않습니다. `wrangler.toml`의 `[secrets] required`에 넣지 않습니다. 배포 필수 검사를 느슨하게 만들지도 않습니다. 넣는 방법과 수신 userId를 찾는 방법은 10절입니다.

로컬은 `.dev.vars.example`을 `.dev.vars`로 복사해 채웁니다. `.dev.vars`는 git에 올리지 않습니다.

`PUBLIC_BASE_URL`은 시크릿이 아니라 `wrangler.toml`의 `[vars]`입니다. 값 `https://loveyou.pmaxone.com`. 공개 호스트에서 OAuth redirect URI를 이 주소로 맞춥니다. `localhost`와 `127.0.0.1`은 요청의 origin을 그대로 씁니다.

## 5. GitHub Actions 시크릿

저장소 Settings → Secrets and variables → Actions에 넣거나, 같은 이름으로 명령으로 넣습니다. 값은 프롬프트나 표준 입력으로만 전달하고, 채팅이나 명령 줄에 붙이지 않습니다.

```bash
gh secret set NAME -R P-Max168/loveyou-pmaxone
```

배포에 쓰는 Cloudflare 자격 증명입니다. 이미 등록되어 있으면 다시 넣지 않습니다.

- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`

API 토큰 권한은 이 Worker를 배포하고 D1 마이그레이션을 적용할 수 있는 범위면 됩니다. Workers Scripts 편집, D1 편집, 계정 읽기, Workers Secrets 편집 정도가 필요합니다. 토큰 값은 채팅이나 코드에 붙이지 않습니다.

Worker로 넘길 시크릿도 같은 저장소 시크릿으로 넣을 수 있습니다. Deploy 워크플로가 `wrangler deploy` 직전에, 값이 비어 있지 않은 이름만 Worker `loveyou-pmaxone`에 `npx wrangler secret put NAME --name loveyou-pmaxone`으로 복사합니다. 빈 값은 건너뜁니다. 값은 로그에 출력하지 않습니다. `SESSION_SECRET`은 이 동기화 목록에 없습니다. Worker에 이미 있는 값을 유지합니다. 바꾸려면 대시보드나 `wrangler secret put`을 직접 쓰세요.

- `LINE_LOGIN_CHANNEL_ID`
- `LINE_LOGIN_CHANNEL_SECRET`
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `ADMIN_EMAILS`
- `ADMIN_LINE_USER_IDS`
- `PAYMENT_BANK_NAME`
- `PAYMENT_ACCOUNT_NAME`
- `PAYMENT_ACCOUNT_NUMBER`
- `PAYMENT_PROMPTPAY_ID`
- `WEBHOOK_URL`
- `WEBHOOK_SECRET`
- `LINE_NOTIFY_CHANNEL_ACCESS_TOKEN` (선택. 비어 있으면 건너뜀)
- `LINE_NOTIFY_CHANNEL_SECRET` (선택. 비어 있으면 건너뜀)
- `ADMIN_NOTIFY_LINE_USER_IDS` (선택. 비어 있으면 건너뜀)

LINE 알림 세 이름은 동기화 목록에만 있습니다. GitHub 시크릿이 비어 있으면 Worker에 넣지 않고 넘어갑니다. `[secrets] required`에는 없어서, 이 값이 없어도 `wrangler deploy`의 필수 시크릿 검사는 이 이름 때문에 실패하지 않습니다. `ADMIN_EMAILS`와 `ADMIN_LINE_USER_IDS`는 여전히 필수입니다.

시크릿을 넣은 뒤에는 `main`에 푸시하거나, 수동으로 Deploy를 실행합니다.

```bash
gh workflow run deploy.yml -R P-Max168/loveyou-pmaxone
```

`main`에 푸시되거나 `workflow_dispatch`로 실행되면 `.github/workflows/deploy.yml`이 테스트를 돌리고, 원격 D1 마이그레이션을 적용하고, 위 GitHub 시크릿을 Worker에 동기화한 다음 `wrangler deploy`를 실행합니다. `[secrets] required`에 있는 값이 Worker에 아직 없으면 이 마지막 단계에서 실패합니다. 검사를 우회하지 않습니다. pull request는 `.github/workflows/ci.yml`이 테스트와 타입체크만 합니다.

`database_id`를 실제 값으로 바꾸기 전에는 원격 마이그레이션이 실패합니다. 그게 정상입니다.

## 6. 커스텀 도메인

도메인은 `loveyou.pmaxone.com`입니다.

1. `pmaxone.com` 존이 이 Cloudflare 계정에 있어야 합니다.
2. `wrangler.toml`에서 아래 주석을 해제합니다.

```toml
[[routes]]
pattern = "loveyou.pmaxone.com"
custom_domain = true
```

3. `main`에 푸시하거나 `npx wrangler deploy`를 실행하면 Worker에 커스텀 도메인이 연결되고 DNS 레코드가 생깁니다.
4. LINE과 Google 콜백이 `https://loveyou.pmaxone.com/auth/line/callback`, `https://loveyou.pmaxone.com/auth/google/callback`인지 다시 확인합니다.

존을 연결하기 전에는 주석을 그대로 둡니다. 그래야 도메인이 없는 계정에서 배포가 막히지 않습니다.

## 7. 관리자와 상태

`/admin`은 `ADMIN_EMAILS`의 이메일 또는 `ADMIN_LINE_USER_IDS`의 LINE user id와 맞는 로그인만 엽니다. 이메일은 대소문자를 무시합니다. LINE id는 제공자가 `line`일 때만 비교합니다.

상태 전이는 다음만 허용합니다.

- 접수 → 입금확인, 취소
- 입금확인 → 시안작업, 취소
- 시안작업 → 수정중, 심사중, 취소
- 수정중 → 시안작업, 심사중, 취소
- 심사중 → 완료, 수정중, 취소
- 완료와 취소는 종료

CSV는 같은 필터로 `/admin/export.csv`에서 받습니다.

## 8. 사진

- 사람 최소 2장, 4장 권장. 반려동물 최소 6장. 최대 12장.
- JPEG, PNG, WEBP. 파일당 8MB. 이 8MB는 서비스 가격이 아니라 Worker 업로드 한계입니다.
- 매직 바이트로 종류를 확인하고, 선언된 타입과 다르면 거절합니다.
- 한 장씩 `/api/uploads`로 올리고, 제출 때 신청에 붙입니다. 자바스크립트가 꺼져 있으면 폼이 파일을 한 번에 보냅니다.

## 9. 로컬에서 화면 보기

```bash
npm ci
cp .dev.vars.example .dev.vars
# .dev.vars에 SESSION_SECRET과 ADMIN_EMAILS를 채웁니다.
npx wrangler d1 migrations apply loveyou-db --local
npx wrangler d1 execute loveyou-db --local --file=scripts/seed-local.sql
npx wrangler dev
```

시드 관리자 이메일은 `admin@preview.loveyou.test`입니다. 이 값을 로컬 `ADMIN_EMAILS`에 넣어야 `/admin`이 열립니다. 시드는 로컬 미리보기용이며 프로덕션에 실행하지 않습니다.

## 10. 새 주문 LINE 알림

신청이 D1에 저장된 뒤에, 공식 계정 [@499ojibh](https://line.me/R/ti/p/@499ojibh) (P_MaxLab)가 관리자 개인 LINE으로 한국어 메시지를 보냅니다. 주문 ID, 고객 표시 이름, 스티커 장수와 가격, 옵션, 방콕 시간(Asia/Bangkok), 그 주문의 관리 페이지 주소가 들어 있습니다. 사진 파일은 들어가지 않습니다.

보내는 주소는 Messaging API `POST https://api.line.me/v2/bot/message/push` 입니다. 수신자가 여러 명이면 한 명씩 보냅니다.

알림은 응답을 돌려준 뒤에 실행됩니다. LINE이 거절하거나 네트워크가 실패해도 고객은 접수 완료 화면으로 이동합니다. 시크릿이 없으면 경고 로그만 남기고 건너뜁니다. `WEBHOOK_URL` / `WEBHOOK_SECRET` 웹훅은 그대로 별도로 나갑니다.

### 시크릿

값은 git과 이 문서에 적지 않습니다. 이름만 적습니다.

- `LINE_NOTIFY_CHANNEL_ACCESS_TOKEN`: @499ojibh **Messaging API 채널**의 channel access token 입니다. LINE Login 채널의 시크릿이나 채널 ID가 아닙니다.
- `ADMIN_NOTIFY_LINE_USER_IDS`: 알림을 받을 LINE userId. 쉼표로 여러 명을 넣을 수 있습니다. 이 공식 계정이 보는 userId여야 합니다.
- `LINE_NOTIFY_CHANNEL_SECRET`: 같은 Messaging API 채널의 Channel secret. 수신 userId를 로그로 찾을 때만 필요합니다. 푸시 자체에는 토큰과 수신 목록만 있으면 됩니다.

토큰은 Developers Console에서 @499ojibh 채널을 열고 Messaging API 탭의 **Channel access token (long-lived)** 를 Issue 해서 넣습니다. 이 Worker는 토큰을 갱신하지 않습니다. 30일짜리 short-lived 토큰은 만료되면 알림이 멈춥니다. long-lived 토큰은 만료되지 않고, 다시 발급하면 이전 값은 즉시 무효가 됩니다. 콘솔에만 두고 Worker 시크릿으로만 복사합니다. 새어 나오면 콘솔에서 재발급하고 시크릿을 바꿉니다.

`ADMIN_LINE_USER_IDS`(로그인 허용 목록)는 알림 수신 목록으로 자동 사용하지 않습니다. 두 목록은 역할이 다릅니다.

### userId는 프로바이더마다 다릅니다

LINE userId는 `U` 로 시작하는 33자(`U` + 16진수 32자)이고, **프로바이더 단위**로 발급됩니다. 같은 사람이라도 LINE Login 채널과 Messaging API 채널의 프로바이더가 다르면 로그인 `sub`와 이 공식 계정이 보는 userId가 다릅니다. 같은 프로바이더 아래의 채널들이면 어느 채널에서 읽어도 같은 값입니다.

참고: [Get user IDs](https://developers.line.biz/en/docs/messaging-api/getting-user-ids/)

2절의 안내대로 Login 채널과 @499ojibh 가 같은 프로바이더에 있으면, 본인 LINE으로 로그인한 `sub`가 곧 푸시 수신 ID입니다. 그 값은 이미 넣어 둔 `ADMIN_LINE_USER_IDS`이거나, LINE으로 로그인한 신청 상세의 provider user id입니다. 그 문자열을 `ADMIN_NOTIFY_LINE_USER_IDS`에 복사한 뒤 아래 드라이런 `--send`로 확인합니다. 휴대폰에 테스트 메시지가 오면 그 ID가 맞습니다.

메시지가 오지 않으면 프로바이더가 다르거나, 그 계정이 @499ojibh 를 친구로 추가하지 않은 것입니다. 푸시는 이 공식 계정을 친구 추가한 사용자에게만 도착합니다. 아래 웹훅으로 공식 계정이 실제로 보는 userId를 읽습니다.

### 웹훅으로 수신 userId 읽기

1. @499ojibh Messaging API 채널의 Channel secret을 `LINE_NOTIFY_CHANNEL_SECRET`으로 Worker에 넣습니다. Login 채널 시크릿을 넣지 않습니다.
2. 배포되거나 `wrangler secret put`으로 반영된 뒤에, 그 채널의 Webhook URL을 `https://loveyou.pmaxone.com/line/webhook` 으로 둡니다. Use webhook을 켭니다. 채널의 웹훅 URL은 하나뿐입니다. 이미 다른 주소가 있으면 바꾸기 전에 적어 둡니다.
3. Verify를 누릅니다. 서명이 맞으면 200입니다. 시크릿이 아직 Worker에 없으면 404라서 Verify가 실패합니다.
4. 본인 LINE에서 @499ojibh 를 친구 추가하거나, 그 계정에 메시지를 하나 보냅니다.
5. Worker 로그에서 이벤트 `line_webhook_user`의 `userId`를 찾습니다. `npx wrangler tail loveyou-pmaxone` 또는 Cloudflare 로그에서 봅니다. 로그인 화면이 고객에게도 친구 추가를 권하므로, 본인이 추가한 시각의 이벤트만 고릅니다.
6. 그 `userId`를 `ADMIN_NOTIFY_LINE_USER_IDS`에 넣습니다. 채널 액세스 토큰과 함께 있으면 다음 주문부터 푸시가 나갑니다.

이 경로는 서명이 맞는 요청만 처리합니다. 로그에는 이벤트 종류와 userId만 남기고, 고객이 보낸 문장이나 사진 내용은 남기지 않습니다. userId를 응답 본문으로 돌려주지도 않습니다.

### 확인하는 방법

시크릿 없이 주문하면 신청은 저장되고 LINE은 오지 않습니다. 로그에 `line_notify_skipped`가 있습니다.

토큰과 수신 ID를 넣은 뒤에는 주문을 하나 넣어 확인합니다. 관리자 LINE에 한국어 알림이 오고, 그 안의 관리 페이지 주소가 `/admin/applications/{주문 ID}` 입니다. 알림이 거절되어도 고객 화면은 접수 완료입니다. Worker 로그의 `line_notify_rejected`에 HTTP 상태가 남습니다. 토큰 값은 로그에 남지 않습니다.

주문 없이 문구만 보려면 저장소 루트에서:

```bash
LINE_NOTIFY_CHANNEL_ACCESS_TOKEN=... ADMIN_NOTIFY_LINE_USER_IDS=U... \
  node scripts/line-notify-dry-run.mjs
```

기본은 드라이런입니다. LINE으로 보내지 않고 테스트 문구와 수신 ID만 출력합니다. 토큰은 출력하지 않습니다. 환경 변수로만 넣고, 명령 인자로 붙이지 않습니다.

실제로 한 통을 보내려면 같은 명령에 `--send`를 붙입니다. 주문은 만들어지지 않습니다. 휴대폰에 `[LoveYou] LINE 알림 테스트`가 오면 수신 ID와 토큰이 맞은 것입니다.
