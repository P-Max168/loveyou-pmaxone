import { describe, expect, it } from "vitest";
import { DEFAULT_LANG, t } from "../src/i18n.ts";
import { landingPage } from "../src/views/landing.ts";

describe("default language and landing promise", () => {
  it("shows Thai first, and the hero explains a custom set before any price", () => {
    expect(DEFAULT_LANG).toBe("th");
    expect(t("th", "hero_title").replaceAll("\n", " ")).toBe("รูปของคุณ กลายเป็นสติกเกอร์ LINE");
    expect(t("th", "hero_title")).not.toMatch(/100/);
    expect(t("th", "hero_sub")).toContain("ชุดนี้มีแค่คุณ");
    const html = landingPage({
      lang: "th",
      path: "/",
      user: null,
      isAdmin: false,
      csrf: null,
      payment: {},
    });
    const hero = html.slice(html.indexOf('class="hero"'), html.indexOf('id="examples"'));
    expect(hero).toContain('src="/examples/hero.mp4"');
    expect(hero).toContain('src="/examples/hero.webm"');
    expect(hero).toContain('poster="/examples/hero-poster.jpg"');
    expect(hero).toContain("autoplay");
    expect(hero).toContain("muted");
    expect(hero).toContain("playsinline");
    expect(hero).toContain('class="hero-sound"');
    expect(hero).toContain("เปิดเสียง");
    expect(hero).toMatch(/autoplay[^>]*muted|muted[^>]*autoplay/);
    expect(hero).toContain('class="hero-still"');
    expect(hero).toContain("/examples/self-photo.jpg");
    expect(hero).toContain("/examples/self-stickers.png");
    expect(hero).not.toMatch(/100/);
    expect(html).toContain("/examples/couple-photo.jpg");
    expect(html).toContain("/examples/couple-stickers.png");
    expect(html).toContain("/examples/pet-photo.jpg");
    expect(html).toContain("/examples/pet-stickers.png");
    expect(html.indexOf('id="examples"')).toBeLessThan(html.indexOf('id="pricing"'));
    expect(html.indexOf('id="value"')).toBeLessThan(html.indexOf('id="pricing"'));
  });

  it("keeps the Korean Google login notice", () => {
    expect(t("ko", "notice_body")).toBe(
      "스티커 제작은 LINE 아이디로 로그인하는 게 좋아요 (LINE 친구 추가로 시안·진행 상황 안내를 받을 수 있음)",
    );
  });
});
