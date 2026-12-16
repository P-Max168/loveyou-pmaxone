import { describe, expect, it } from "vitest";
import worker from "../src/index.ts";
import { insertApplication, type UserRow } from "../src/db.ts";
import { t, type Lang } from "../src/i18n.ts";
import { CONSENT_FIELDS, POLICY_VERSION, hasAllConsents } from "../src/policy.ts";
import { ANIMATED_ADDON, BASE_PRICE, EXTRA_LANGUAGE_BAHT, EXTRA_REVISION_BAHT, INCLUDED_REVISIONS } from "../src/pricing.ts";
import { applyPage } from "../src/views/pages.ts";
import { policyPage } from "../src/views/policy.ts";

const langs: Lang[] = ["ko", "th", "en"];
const pageOpts = { user: null, isAdmin: false, csrf: null };

function filled(skip?: string): FormData {
  const form = new FormData();
  for (const name of CONSENT_FIELDS) if (name !== skip) form.set(name, "1");
  return form;
}

describe("policy page", () => {
  it("shows the five rules with a sticker example each, in every language", () => {
    for (const lang of langs) {
      const html = policyPage({ ...pageOpts, lang, path: "/policy" });
      expect(html).toContain(`<html lang="${lang}">`);
      expect(html).toContain(`<h1>${t(lang, "policy_title")}</h1>`);
      for (let n = 1; n <= 5; n += 1) expect(html).toContain(`id="rule-${n}"`);
      expect((html.match(/class="policy-img/g) ?? []).length).toBe(6);
      expect(html).toContain(lang === "th" ? "ฉบับวันที่ 16 ธันวาคม 2026" : `${POLICY_VERSION}`);
      expect(html).toContain('href="/apply"');
    }
  });

  it("writes the price as firm 8 for 100 baht and never as a 'from' price", () => {
    const ko = policyPage({ ...pageOpts, lang: "ko", path: "/policy" });
    expect(ko).toContain("8개 100바트!");
    expect(policyPage({ ...pageOpts, lang: "th", path: "/policy" })).toContain("สติกเกอร์ 8 แบบ เพียง 100 บาท!");
    expect(policyPage({ ...pageOpts, lang: "en", path: "/policy" })).toContain("8 stickers for 100 baht!");
    for (const lang of langs) {
      const html = policyPage({ ...pageOpts, lang, path: "/policy" });
      const rule5 = html.slice(html.indexOf('id="rule-5"'), html.indexOf('class="policy-cta'));
      const text = rule5.replace(/<[^>]+>/g, " ");
      expect(text.length).toBeGreaterThan(50);
      expect(text).not.toMatch(/부터|\bfrom\b|เริ่มที่|ตั้งแต่/i);
    }
  });

  it("never writes a 'from' price anywhere in the price copy of any language", () => {
    const keys = ["hero_chip", "price_frame", "terms_price_b", "price_row_base", "calc_base", "policy_r4_t", "policy_r4_b", "policy_r5_t", "policy_r5_b"] as const;
    const vars = { price: "100 baht", p8: "100", p16: "200", p24: "300", p32: "400", anim8: "500", animStep: "200", langFee: "50", revFee: "100", fee: 100, included: 2 };
    for (const lang of langs) {
      for (const key of keys) {
        expect(t(lang, key, vars), lang + "." + key).not.toMatch(/부터|\bfrom\b|starting|starts at|เริ่มที่|ตั้งต้น|ตั้งแต่|เริ่ม 8/i);
      }
    }
    expect(t("th", "hero_chip", vars)).toBe("8 แบบ 100 baht!");
    expect(t("en", "hero_chip", vars)).toBe("8 stickers for 100 baht!");
  });

  it("takes every number from pricing.ts so it matches the order form", () => {
    const html = policyPage({ ...pageOpts, lang: "en", path: "/policy" });
    for (const count of [8, 16, 24, 32] as const) {
      expect(html).toContain(`+${ANIMATED_ADDON[count].toLocaleString("en-US")} baht`);
      if (count !== 8) expect(html).toContain(`${BASE_PRICE[count]} baht`);
    }
    expect(html).toContain(`+${EXTRA_LANGUAGE_BAHT} baht`);
    expect(html).toContain(`${EXTRA_REVISION_BAHT} baht`);
    expect(html).toContain(`${INCLUDED_REVISIONS} free revisions`);
  });

  it("is served at /policy, follows the language rules, and is linked from the footer", async () => {
    const res = await worker.fetch(
      new Request("https://loveyou.pmaxone.com/policy", { headers: { "accept-language": "ko-KR" } }),
      {} as Env,
      {} as ExecutionContext,
    );
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<html lang="ko">');
    expect(html).toContain('<a href="/policy">');
    const th = await worker.fetch(new Request("https://loveyou.pmaxone.com/policy"), {} as Env, {} as ExecutionContext);
    expect(await th.text()).toContain('<html lang="th">');
  });

  it("switches language on /policy: device language, Thai fallback, and a remembered manual choice", async () => {
    const get = (path: string, headers: Record<string, string> = {}) =>
      worker.fetch(new Request("https://loveyou.pmaxone.com" + path, { headers }), {} as Env, {} as ExecutionContext);
    const htmlLang = async (res: Response) => ((await res.text()).match(/<html lang="(\w+)"/) ?? [])[1];
    expect(await htmlLang(await get("/policy", { "accept-language": "en-US,en;q=0.9" }))).toBe("en");
    expect(await htmlLang(await get("/policy", { "accept-language": "ko-KR" }))).toBe("ko");
    expect(await htmlLang(await get("/policy", { "accept-language": "th-TH" }))).toBe("th");
    expect(await htmlLang(await get("/policy", { "accept-language": "ja-JP" }))).toBe("th");
    expect(await htmlLang(await get("/policy"))).toBe("th");
    const picked = await get("/policy?lang=en", { "accept-language": "ko-KR" });
    expect(picked.headers.getSetCookie().some((cookie) => cookie.startsWith("lang=en"))).toBe(true);
    const text = await picked.text();
    expect(text).toContain('<html lang="en">');
    expect(text).toContain("8 stickers for 100 baht!");
    expect(await htmlLang(await get("/policy", { "accept-language": "ko-KR", cookie: "lang=th" }))).toBe("th");
  });
});

describe("consent checkbox on the order form", () => {
  const user = { id: "u1", provider: "line", display_name: "Test" } as unknown as UserRow;

  it("is required, links to /policy, and sits with the other consent boxes", () => {
    for (const lang of langs) {
      const html = applyPage({
        lang,
        path: "/apply",
        user,
        isAdmin: false,
        csrf: "csrf",
        applications: [],
        staged: [],
        notice: null,
        character: "person",
      });
      const box = html.match(/<label class="check check-policy">[\s\S]*?<\/label>/)?.[0] ?? "";
      expect(box).toContain('name="consent_policy"');
      expect(box).toContain(" required");
      expect(box).toContain('href="/policy"');
      expect(box).not.toContain("{link}");
    }
  });
});

describe("server-side consent", () => {
  it("accepts only when every box including the policy box is ticked", () => {
    expect(hasAllConsents(filled())).toBe(true);
    expect(hasAllConsents(filled("consent_policy"))).toBe(false);
    expect(hasAllConsents(filled("consent_no_refund"))).toBe(false);
    const form = filled();
    form.set("consent_policy", "0");
    expect(hasAllConsents(form)).toBe(false);
    expect(hasAllConsents(new FormData())).toBe(false);
  });

  it("stores the policy version and the agreement time with the order", async () => {
    const calls: { sql: string; args: unknown[] }[] = [];
    const db = {
      prepare(sql: string) {
        return { bind: (...args: unknown[]) => ({ sql, args }) };
      },
      async batch(statements: { sql: string; args: unknown[] }[]) {
        calls.push(...statements);
        return statements.map(() => ({ meta: { changes: 1 } }));
      },
    } as unknown as D1Database;
    const ok = await insertApplication(
      db,
      {
        id: "11111111-1111-4111-8111-111111111111",
        userId: "u1",
        characterType: "person",
        stickerCount: 8,
        animated: false,
        extraCaptionLanguages: 0,
        stylePreference: "x",
        notes: null,
        contactLineId: "line",
        contactPhone: null,
        priceBaht: 100,
        publicCode: "AB12",
        policyVersion: POLICY_VERSION,
      },
      [],
    );
    expect(ok).toBe(false);
    const insert = calls[0];
    expect(insert?.sql).toContain("policy_version, policy_agreed_at");
    const args = insert?.args ?? [];
    expect(args.at(-2)).toBe(POLICY_VERSION);
    expect(String(args.at(-1))).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});
