import { describe, expect, it } from "vitest";
import worker from "../src/index.ts";
import { matchAcceptLanguage, resolveLang, t, type Lang } from "../src/i18n.ts";

const env = {} as Env;

function get(path: string, headers?: HeadersInit): Promise<Response> {
  return Promise.resolve(
    worker.fetch(new Request(`https://loveyou.pmaxone.com${path}`, { headers }), env, {} as ExecutionContext),
  );
}

function langCookies(res: Response): string[] {
  return res.headers.getSetCookie().filter((cookie) => cookie.startsWith("lang="));
}

describe("Accept-Language matching", () => {
  it("uses the primary subtag of the highest-quality supported language", () => {
    expect(matchAcceptLanguage("ko-KR,ko;q=0.9,en-US;q=0.8")).toBe("ko");
    expect(matchAcceptLanguage("th-TH,th;q=0.9,en;q=0.8")).toBe("th");
    expect(matchAcceptLanguage("en-US,en;q=0.9")).toBe("en");
    expect(matchAcceptLanguage("EN-us")).toBe("en");
    expect(matchAcceptLanguage("ko_KR")).toBe("ko");
    expect(matchAcceptLanguage("ja-JP,ja;q=0.9,en-US;q=0.8")).toBe("en");
    expect(matchAcceptLanguage("en;q=0.8,ko;q=0.8")).toBe("en");
    expect(matchAcceptLanguage("ko;q=0,en;q=0.1")).toBe("en");
    expect(matchAcceptLanguage("fr;q=1.0, ko;q=0.4")).toBe("ko");
  });

  it("falls back to Thai when nothing we ship is listed", () => {
    for (const header of [undefined, null, "", "*", "ja", "ja-JP", "zh-TW,zh-CN;q=0.9,zh;q=0.8", "zh-Hans", "fr,de;q=0.8", "ko;q=0"]) {
      expect(matchAcceptLanguage(header)).toBe("th");
    }
  });

  it("lets a manual choice override the browser language", () => {
    expect(resolveLang({ query: "en", cookie: "ko", acceptLanguage: "th-TH" })).toBe("en");
    expect(resolveLang({ query: "nope", cookie: "ko", acceptLanguage: "en-US" })).toBe("ko");
    expect(resolveLang({ cookie: "th", acceptLanguage: "ko-KR" })).toBe("th");
    expect(resolveLang({ cookie: "ja", acceptLanguage: "en-GB" })).toBe("en");
    expect(resolveLang({ query: "ko-KR", acceptLanguage: "en" })).toBe("en");
    expect(resolveLang({})).toBe("th");
  });
});

describe("pages follow the request language", () => {
  it("renders the browser language on first visit and does not save it", async () => {
    const cases: { header: string; lang: Lang; path: string; key: "hero_kicker" | "privacy_title" | "terms_title" }[] = [
      { header: "ko-KR,ko;q=0.9,en-US;q=0.8", lang: "ko", path: "/", key: "hero_kicker" },
      { header: "th-TH", lang: "th", path: "/", key: "hero_kicker" },
      { header: "en-US,en;q=0.8", lang: "en", path: "/", key: "hero_kicker" },
      { header: "ja,en;q=0.5", lang: "en", path: "/privacy", key: "privacy_title" },
      { header: "zh-CN,zh;q=0.9", lang: "th", path: "/terms", key: "terms_title" },
    ];
    for (const item of cases) {
      const res = await get(item.path, { "accept-language": item.header });
      const html = await res.text();
      expect(res.status).toBe(200);
      expect(html).toContain(`<html lang="${item.lang}">`);
      expect(html).toContain(t(item.lang, item.key));
      expect(res.headers.get("content-language")).toBe(item.lang);
      expect(res.headers.get("vary")).toBe("Accept-Language, Cookie");
      expect(langCookies(res)).toEqual([]);
    }
  });

  it("keeps the same URLs and remembers a manual switch", async () => {
    const picked = await get("/privacy?lang=ko", { "accept-language": "en-US", cookie: "lang=th" });
    const html = await picked.text();
    expect(html).toContain('<html lang="ko">');
    expect(html).toContain(`<h1>${t("ko", "privacy_title")}</h1>`);
    expect(html).toContain("/privacy?lang=en");
    expect(html).toContain('href="/terms"');
    const [cookie] = langCookies(picked);
    expect(cookie).toContain("lang=ko");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Path=/");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Secure");

    const remembered = await get("/terms", { "accept-language": "en-US", cookie: "lang=ko" });
    const terms = await remembered.text();
    expect(terms).toContain('<html lang="ko">');
    expect(terms).toContain(`<h1>${t("ko", "terms_title")}</h1>`);
    expect(langCookies(remembered)).toEqual([]);

    const ignored = await get("/?lang=ja", { "accept-language": "en-GB" });
    expect(await ignored.text()).toContain('<html lang="en">');
    expect(langCookies(ignored)).toEqual([]);
  });

  it("still serves Thai when the browser sends no language", async () => {
    const res = await get("/");
    expect(await res.text()).toContain('<html lang="th">');
    expect(res.headers.get("content-language")).toBe("th");
  });
});
