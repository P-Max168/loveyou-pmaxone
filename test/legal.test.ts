import { describe, expect, it } from "vitest";
import { DEFAULT_LANG, t, type Lang } from "../src/i18n.ts";
import { CONTACT_EMAIL, LINE_OA_ID } from "../src/pricing.ts";
import { PHOTO_RETENTION_DAYS, privacyPage, termsPage } from "../src/views/legal.ts";
import { loginPage } from "../src/views/pages.ts";
import { landingPage } from "../src/views/landing.ts";

const langs: Lang[] = ["th", "ko", "en"];

const pageOpts = {
  user: null,
  isAdmin: false,
  csrf: null,
};

describe("privacy and terms pages", () => {
  it("defaults to Thai titles and html lang", () => {
    expect(DEFAULT_LANG).toBe("th");
    const privacy = privacyPage({ ...pageOpts, lang: "th", path: "/privacy" });
    const terms = termsPage({ ...pageOpts, lang: "th", path: "/terms" });
    expect(privacy).toContain('<html lang="th">');
    expect(terms).toContain('<html lang="th">');
    expect(privacy).toContain(`<h1>${t("th", "privacy_title")}</h1>`);
    expect(terms).toContain(`<h1>${t("th", "terms_title")}</h1>`);
    expect(privacy).toContain("/privacy?lang=ko");
    expect(terms).toContain("/terms?lang=en");
  });

  it("states the real operator, contact, and privacy operating policy in every language", () => {
    for (const lang of langs) {
      const html = privacyPage({ ...pageOpts, lang, path: "/privacy" });
      expect(html).toContain(`lang="${lang}"`);
      expect(html).toContain("PMax Lab");
      expect(html.toUpperCase()).not.toContain(["MINGOO", "SEO"].join(" "));
      expect(html).toContain(CONTACT_EMAIL);
      expect(html).toContain(`mailto:${CONTACT_EMAIL}`);
      expect(html).toContain("P_MaxLab");
      expect(html).toContain(LINE_OA_ID);
      expect(html).toContain("https://line.me/R/ti/p/@499ojibh");
      expect(html).toContain(String(PHOTO_RETENTION_DAYS));
      expect(html).toMatch(/Cloudflare R2/);
      expect(html).toMatch(/Cloudflare/);
      expect(html).toMatch(/LINE/);
      expect(html).toMatch(/Google/);
      expect(html).not.toMatch(/GDPR|PDPA|개인정보보호법|พ\.ร\.บ/i);
    }
    expect(t("th", "privacy_selling_b")).toContain("ไม่ขายข้อมูลส่วนบุคคล");
    expect(t("ko", "privacy_selling_b")).toContain("판매하지 않습니다");
    expect(t("en", "privacy_selling_b")).toContain("do not sell personal data");
    expect(t("th", "privacy_cookies_b")).toContain("คุกกี้เซสชัน");
    expect(t("ko", "privacy_cookies_b")).toContain("세션 쿠키만");
    expect(t("en", "privacy_cookies_b")).toContain("session cookie only");
    expect(t("en", "privacy_photos_b")).toContain("only to make that sticker set");
    expect(t("en", "privacy_retention_b")).toContain("operating policy");
    expect(t("en", "privacy_purpose_b")).toContain("LINE Creators Market");
  });

  it("states the published service terms in every language", () => {
    for (const lang of langs) {
      const html = termsPage({ ...pageOpts, lang, path: "/terms" });
      expect(html).toContain("100");
      expect(html).toContain("200");
      expect(html).toContain("300");
      expect(html).toContain("400");
      expect(html).toContain("500");
      expect(html).toContain("50");
      expect(html).toMatch(/40/);
      expect(html).toContain("PromptPay");
      expect(html).toContain("PMax Lab");
      expect(html).toContain(CONTACT_EMAIL);
      expect(html).toContain(LINE_OA_ID);
    }
    const en = termsPage({ ...pageOpts, lang: "en", path: "/terms" });
    expect(en).toContain("no 40-sticker option");
    expect(en).toContain("minimum is 2");
    expect(en).toContain("4 is best");
    expect(en).toContain("minimum is 6");
    expect(en).toContain("maximum is 12");
    expect(en).toContain("after the drawings are done");
    expect(en).toContain("24 hours to 2 days");
    expect(en).toContain("6 hours to 1 day");
    expect(en).toContain("at least 3–5 days");
    expect(en).toContain("2 revisions are included");
    expect(en).toContain("named in advance");
    expect(en).toContain("no refund after submission");
    expect(en).toContain("one copy of the finished sticker set");
    expect(en).toContain("celebrities");
    expect(en).toContain("this sticker set only");
    expect(en).toContain("Copyright and sales revenue belong to PMax Lab");
    expect(termsPage({ ...pageOpts, lang: "th", path: "/terms" })).toContain("ไม่มีตัวเลือก 40 ชิ้น");
    expect(termsPage({ ...pageOpts, lang: "ko", path: "/terms" })).toContain("40장 옵션은 없습니다");
  });

  it("links both pages from the footer and the login page", () => {
    const landing = landingPage({
      lang: "th",
      path: "/",
      user: null,
      isAdmin: false,
      csrf: null,
      payment: {},
    });
    const login = loginPage({ ...pageOpts, lang: "th", path: "/login", error: null });
    const privacy = privacyPage({ ...pageOpts, lang: "th", path: "/privacy" });
    const terms = termsPage({ ...pageOpts, lang: "th", path: "/terms" });
    for (const html of [landing, login, privacy, terms]) {
      expect(html).toContain('href="/privacy"');
      expect(html).toContain('href="/terms"');
    }
    const loginBody = login.slice(login.indexOf("<main>"), login.indexOf("</main>"));
    expect(loginBody).toContain('href="/privacy"');
    expect(loginBody).toContain('href="/terms"');
  });
});
