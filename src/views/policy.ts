import type { UserRow } from "../db.ts";
import { formatBaht, t, type Key, type Lang } from "../i18n.ts";
import { POLICY_VERSION } from "../policy.ts";
import {
  ANIMATED_ADDON,
  BASE_PRICE,
  EXTRA_LANGUAGE_BAHT,
  EXTRA_REVISION_BAHT,
  INCLUDED_REVISIONS,
} from "../pricing.ts";
import { esc, layout } from "./layout.ts";

type PageOpts = {
  lang: Lang;
  path: string;
  user: UserRow | null;
  isAdmin: boolean;
  csrf: string | null;
};

type Rule = {
  n: number;
  title: Key;
  body: Key;
  images: { file: string; alt: Key; wide?: boolean }[];
};

const RULES: Rule[] = [
  {
    n: 1,
    title: "policy_r1_t",
    body: "policy_r1_b",
    images: [
      { file: "self-wave.webp", alt: "policy_img_self" },
      { file: "couple-hug.webp", alt: "policy_img_couple" },
    ],
  },
  { n: 2, title: "policy_r2_t", body: "policy_r2_b", images: [{ file: "pet-heart.webp", alt: "policy_img_pet_heart" }] },
  { n: 3, title: "policy_r3_t", body: "policy_r3_b", images: [{ file: "pet-please.webp", alt: "policy_img_pet_please" }] },
  { n: 4, title: "policy_r4_t", body: "policy_r4_b", images: [{ file: "self-thanks.webp", alt: "policy_img_self_thanks" }] },
  { n: 5, title: "policy_r5_t", body: "policy_r5_b", images: [{ file: "set-of-8.webp", alt: "policy_img_set8", wide: true }] },
];

/** Prices come from pricing.ts so this page cannot drift from the order form. */
export function policyVars(lang: Lang): Record<string, string | number> {
  return {
    p8: formatBaht(lang, BASE_PRICE[8]),
    p16: formatBaht(lang, BASE_PRICE[16]),
    p24: formatBaht(lang, BASE_PRICE[24]),
    p32: formatBaht(lang, BASE_PRICE[32]),
    a8: formatBaht(lang, ANIMATED_ADDON[8]),
    a16: formatBaht(lang, ANIMATED_ADDON[16]),
    a24: formatBaht(lang, ANIMATED_ADDON[24]),
    a32: formatBaht(lang, ANIMATED_ADDON[32]),
    langFee: formatBaht(lang, EXTRA_LANGUAGE_BAHT),
    revFee: formatBaht(lang, EXTRA_REVISION_BAHT),
    included: INCLUDED_REVISIONS,
    version:
      lang === "th"
        ? new Intl.DateTimeFormat("th-TH-u-ca-gregory", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
            new Date(POLICY_VERSION + "T00:00:00Z"),
          )
        : POLICY_VERSION,
  };
}

function paragraphs(text: string): string {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `<p>${esc(line)}</p>`)
    .join("");
}

function rule(lang: Lang, item: Rule, vars: Record<string, string | number>): string {
  const images = item.images
    .map(
      (image) =>
        `<img class="policy-img${image.wide ? " policy-img-wide" : ""}" src="/examples/policy/${esc(image.file)}" alt="${esc(t(lang, image.alt))}" width="${image.wide ? 600 : 180}" height="${image.wide ? 300 : 180}" loading="lazy" decoding="async">`,
    )
    .join("");
  return `<article class="policy-rule" id="rule-${item.n}">
    <div class="policy-pics">${images}</div>
    <div class="policy-text">
      <span class="policy-num" aria-hidden="true">${item.n}</span>
      <h2>${esc(t(lang, item.title, vars))}</h2>
      ${paragraphs(t(lang, item.body, vars))}
    </div>
  </article>`;
}

export function policyPage(opts: PageOpts): string {
  const { lang } = opts;
  const vars = policyVars(lang);
  const body = `<article class="section"><div class="wrap narrow policy">
    <h1>${esc(t(lang, "policy_title"))}</h1>
    <p class="lede">${esc(t(lang, "policy_lead"))}</p>
    ${RULES.map((item) => rule(lang, item, vars)).join("")}
    <div class="policy-cta card">
      <a class="btn btn-primary btn-block" href="/apply">${esc(t(lang, "policy_cta"))}</a>
      <p class="note">${esc(t(lang, "policy_cta_note"))}</p>
      <p class="note"><a href="/terms">${esc(t(lang, "policy_more"))}</a></p>
      <p class="note policy-version">${esc(t(lang, "policy_version", vars))}</p>
    </div>
  </div></article>`;
  return layout({
    lang,
    title: `${t(lang, "policy_title")} · LoveYou`,
    description: t(lang, "meta_desc"),
    path: opts.path,
    user: opts.user ? { displayName: opts.user.display_name } : null,
    isAdmin: opts.isAdmin,
    csrf: opts.csrf,
    body,
  });
}
