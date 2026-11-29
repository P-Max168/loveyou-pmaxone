-- Local preview data only. Do not run this against production.
INSERT OR REPLACE INTO users (id, provider, provider_user_id, email, display_name, picture_url, created_at, updated_at)
VALUES
  ('11111111-1111-4111-8111-111111111111', 'google', 'google-demo', 'admin@preview.loveyou.test', '프리뷰', NULL, '2026-11-28T02:00:00.000Z', '2026-11-28T02:00:00.000Z'),
  ('22222222-2222-4222-8222-222222222222', 'line', 'UdemoLineUser', NULL, '데모 신청자', NULL, '2026-11-27T02:00:00.000Z', '2026-11-27T02:00:00.000Z');

INSERT OR REPLACE INTO sessions (id, user_id, csrf_token, expires_at, created_at)
VALUES ('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', 'local-preview-csrf', '2027-12-31T00:00:00.000Z', '2026-11-28T02:00:00.000Z');

INSERT OR REPLACE INTO applications (
  id, user_id, character_type, sticker_count, animated, extra_caption_languages,
  style_preference, notes, contact_line_id, contact_phone, price_baht,
  consent_portrait, consent_rights, consent_copyright, consent_no_refund, consent_ownership,
  status, admin_memo, created_at, updated_at
) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11111111-1111-4111-8111-111111111111', 'person', 8, 0, 0,
   'PMax Lab에 맡김', '밝은 표정이 여러 장입니다.', 'preview_line', NULL, 100,
   1, 1, 1, 1, 1, 'received', NULL, '2026-11-28T03:00:00.000Z', '2026-11-28T03:00:00.000Z'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', '11111111-1111-4111-8111-111111111111', 'pet', 16, 1, 1,
   'PMax Lab에 맡김', '고양이와 강아지가 같이 나옵니다.', NULL, '0800000000', 950,
   1, 1, 1, 1, 1, 'drafting', '시안 1차', '2026-11-27T03:00:00.000Z', '2026-11-28T04:00:00.000Z'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', '22222222-2222-4222-8222-222222222222', 'person', 24, 0, 2,
   '선이 단순한 그림', NULL, 'demo_user', '0810000000', 400,
   1, 1, 1, 1, 1, 'paid', NULL, '2026-11-26T03:00:00.000Z', '2026-11-26T08:00:00.000Z'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4', '22222222-2222-4222-8222-222222222222', 'person', 32, 1, 0,
   'PMax Lab에 맡김', '가족 사진입니다.', 'family_line', NULL, 1500,
   1, 1, 1, 1, 1, 'review', 'LINE 심사 제출', '2026-11-20T03:00:00.000Z', '2026-11-25T03:00:00.000Z');
