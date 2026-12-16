# LoveYou · loveyou.pmaxone.com

PMax Lab의 커스텀 LINE 스티커 신청 사이트입니다. 저장된 언어 선택이 없으면 브라우저 `Accept-Language`의 주 언어(ko, th, en)를 따르고, 맞지 않으면 태국어입니다. 헤더의 언어 링크(`?lang=`)는 쿠키로 기억되며 자동 감지보다 우선합니다.

8개 100바트! 16개 200바트, 24개 300바트, 32개 400바트. 40개 옵션은 없습니다.

## 스택

- Cloudflare Workers
- D1: 사용자, 세션, 신청, 사진 메타데이터
- R2: 올린 사진 (비공개, 짧은 서명 URL로만 조회)
- GitHub Actions에서 `wrangler deploy`

설정 절차는 [docs/SETUP.md](docs/SETUP.md)에 있습니다. 시크릿 값은 저장소에 넣지 않습니다.

새 주문이 저장되면, 시크릿이 있을 때 공식 계정 @499ojibh 가 관리자 LINE으로 알립니다. 시크릿이 없으면 알림만 건너뛰고 접수는 그대로입니다. 수신 userId를 찾는 방법은 설정 문서의 LINE 주문 알림을 보세요.

## 로컬

```bash
npm ci
cp .dev.vars.example .dev.vars
npm test
npx wrangler d1 migrations apply loveyou-db --local
npx wrangler dev
```

`wrangler.toml`의 `database_id`는 자리표시자입니다. 원격 배포 전에 실제 D1 ID로 바꿉니다. 커스텀 도메인 `loveyou.pmaxone.com` 라우트는 설정 파일에 주석으로 적어 두었고, 존이 이 계정에 있으면 주석을 풉니다.

## 신청 전 안내(/policy)와 동의

`/policy`는 스티커 예시 그림으로 5가지 규칙(사진 권리, 저작권, 환불, 수정, 요금)을 보여 주는 페이지입니다. 요금 숫자는 `src/pricing.ts`에서 가져오므로 신청서와 어긋나지 않습니다. 예시 그림은 `public/examples/policy/`에 있습니다(기존 `public/examples` 샘플을 잘라 webp로 줄인 것).

신청서에는 필수 체크칸 `consent_policy`가 있고, 서버도 같은 칸이 없으면 접수를 막습니다. 접수하면 `applications.policy_version`(`src/policy.ts`의 `POLICY_VERSION`)과 `policy_agreed_at`이 함께 저장됩니다. 안내 문구나 규칙을 바꾸면 `POLICY_VERSION` 날짜를 올립니다. 컬럼은 `migrations/0004_policy_consent.sql`이 추가하며, 배포 워크플로가 `wrangler d1 migrations apply --remote`로 먼저 적용합니다.

## 예시 이미지

`public/examples/`는 샘플이 들어갈 자립니다. 파일 이름은 [public/examples/README.md](public/examples/README.md)를 유지합니다.
