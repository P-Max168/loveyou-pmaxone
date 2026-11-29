import { describe, expect, it } from "vitest";
import { t } from "../src/i18n.ts";

describe("verbatim Korean copy", () => {
  it("keeps the hero and the Google login notice", () => {
    expect(t("ko", "hero_title")).toBe("단돈 100바트에 나만의 LINE 스티커");
    expect(t("ko", "notice_body")).toBe(
      "스티커 제작은 LINE 아이디로 로그인하는 게 좋아요 (LINE 친구 추가로 시안·진행 상황 안내를 받을 수 있음)",
    );
  });
});
