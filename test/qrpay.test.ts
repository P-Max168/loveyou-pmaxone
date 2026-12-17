import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ApplicationRow, UserRow } from "../src/db.ts";
import { t, type Lang } from "../src/i18n.ts";
import { applyPage, QR_PAY_IMAGE, QR_PAY_RECIPIENT_MASKED } from "../src/views/pages.ts";

const CODE = "LY-ABCDEFGH";
const FULL_NAME = ["MINGOO", "SEO"].join(" ");

const user: UserRow = {
  id: "user-1",
  provider: "line",
  provider_user_id: "U" + "1".repeat(32),
  email: null,
  display_name: "테스트",
  picture_url: null,
  created_at: "2026-12-15T00:00:00.000Z",
  updated_at: "2026-12-15T00:00:00.000Z",
};

function app(price = 100): ApplicationRow {
  return {
    id: "app-1",
    user_id: "user-1",
    character_type: "person",
    sticker_count: 8,
    animated: 0,
    extra_caption_languages: 0,
    style_preference: "PMax Lab에 맡김",
    notes: null,
    contact_line_id: "max",
    contact_phone: null,
    price_baht: price,
    status: "received",
    admin_memo: null,
    public_code: CODE,
    oa_line_user_id: null,
  } as ApplicationRow;
}

function page(lang: Lang, notice: string | null, price = 100): string {
  return applyPage({
    lang,
    path: notice ? `/apply?submitted=1` : "/apply",
    user,
    isAdmin: false,
    csrf: "csrf",
    applications: [app(price)],
    staged: [],
    notice,
    character: null,
  });
}

const labels: Record<Lang, { qr: string; bank: string; soon: string; amount: string }> = {
  ko: { qr: "QR페이로 결제", bank: "계좌 이체", soon: "준비 중", amount: "100바트" },
  th: { qr: "ชำระด้วย QR พร้อมเพย์", bank: "โอนผ่านธนาคาร", soon: "เร็วๆ นี้", amount: "100 บาท" },
  en: { qr: "Pay with QR (PromptPay)", bank: "Bank transfer", soon: "Coming soon", amount: "100 baht" },
};

describe("QR pay step after the application form is submitted", () => {
  it("is not shown before submission", () => {
    for (const lang of ["ko", "th", "en"] as Lang[]) {
      expect(page(lang, null)).not.toContain('id="qr-pay"');
    }
  });

  for (const lang of ["ko", "th", "en"] as Lang[]) {
    it(`shows QR pay enabled and other options disabled (${lang})`, () => {
      const html = page(lang, "submitted");
      const section = html.slice(html.indexOf('<section class="card qrpay"'), html.indexOf("</section>", html.indexOf('<section class="card qrpay"')));
      expect(section).toContain(`<summary class="btn btn-primary btn-block qrpay-qr-btn">${labels[lang].qr}</summary>`);
      expect(section).toMatch(new RegExp(`<button type="button" class="btn btn-block qrpay-disabled" disabled aria-disabled="true">${labels[lang].bank} <small class="qrpay-soon">${labels[lang].soon}</small></button>`));
      // QR details are collapsed until the customer selects QR pay.
      expect(section).toContain('<details class="qrpay-option">');
      expect(section).not.toContain("<details open");
      expect(section).toContain(`src="${QR_PAY_IMAGE}"`);
      expect(section).toContain(labels[lang].amount);
      expect(section).toContain(CODE);
      expect(section).not.toMatch(/부터|เริ่มที่|ราคาตั้งต้น|\bfrom\b/i);
      // Existing post-payment flow: LINE consult button with the order code.
      expect(section).toContain(t(lang, "consult_line"));
    });

    it(`shows the recipient masked and never the full name (${lang})`, () => {
      const html = page(lang, "submitted");
      expect(QR_PAY_RECIPIENT_MASKED).toBe("*in*oo S*o");
      expect(html).toContain(`<dd class="qrpay-recipient">*in*oo S*o</dd>`);
      expect(html.toUpperCase()).not.toContain(FULL_NAME);
      expect(html.toUpperCase()).not.toContain("MINGOO");
    });
  }

  it("shows the order total as the amount to pay", () => {
    expect(page("ko", "submitted", 250)).toContain('<dd class="qrpay-amount">250바트</dd>');
  });

  it("ships the cleaned QR image and no full name in src or public", () => {
    const img = readFileSync(new URL("../public/pay/qr-pay.webp", import.meta.url));
    expect(img.subarray(0, 4).toString("latin1")).toBe("RIFF");
    expect(img.includes(Buffer.from(FULL_NAME))).toBe(false);
    const roots = ["../src", "../public"].map((p) => new URL(p, import.meta.url).pathname);
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else files.push(p);
      }
    };
    roots.forEach(walk);
    const hits = files.filter((f) => readFileSync(f).toString("latin1").toUpperCase().includes(FULL_NAME));
    // Known exception: the privacy policy names the operator (left unchanged on purpose).
    expect(hits.map((f) => f.replace(/^.*\/(src|public)\//, "$1/"))).toEqual(["src/i18n.ts"]);
  });
});
