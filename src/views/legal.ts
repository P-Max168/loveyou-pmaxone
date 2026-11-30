import type { UserRow } from "../db.ts";
import { formatBaht, t, type Lang } from "../i18n.ts";
import { MAX_PHOTOS, PERSON_MIN, PERSON_RECOMMENDED, PET_MIN } from "../photos.ts";
import {
  ANIMATED_ADDON,
  BASE_PRICE,
  CONTACT_EMAIL,
  EXTRA_LANGUAGE_BAHT,
  EXTRA_REVISION_BAHT,
  INCLUDED_REVISIONS,
  LINE_OA_ID,
  LINE_OA_URL,
} from "../pricing.ts";
import { esc, layout } from "./layout.ts";

/** Operating policy for how long photos are kept after an order is completed. */
export const PHOTO_RETENTION_DAYS = 90;

type PageOpts = {
  lang: Lang;
  path: string;
  user: UserRow | null;
  isAdmin: boolean;
  csrf: string | null;
};

function shell(opts: PageOpts & { title: string; body: string }): string {
  return layout({
    lang: opts.lang,
    title: `${opts.title} · LoveYou`,
    description: t(opts.lang, "meta_desc"),
    path: opts.path,
    user: opts.user ? { displayName: opts.user.display_name } : null,
    isAdmin: opts.isAdmin,
    csrf: opts.csrf,
    body: opts.body,
  });
}

function emailLink(): string {
  return `<a href="mailto:${esc(CONTACT_EMAIL)}">${esc(CONTACT_EMAIL)}</a>`;
}

function oaLink(): string {
  return `<a href="${esc(LINE_OA_URL)}" target="_blank" rel="noopener noreferrer">${esc("P_MaxLab")} ${esc(LINE_OA_ID)}</a>`;
}

function rich(text: string): string {
  return esc(text)
    .replaceAll("{email}", emailLink())
    .replaceAll("{oa}", oaLink());
}

function paragraphs(text: string): string {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `<p>${rich(line)}</p>`)
    .join("");
}

function section(title: string, body: string): string {
  return `<section class="legal-block"><h2>${esc(title)}</h2>${paragraphs(body)}</section>`;
}

const PRIVACY_SECTIONS = [
  ["privacy_operator_t", "privacy_operator_b"],
  ["privacy_data_t", "privacy_data_b"],
  ["privacy_purpose_t", "privacy_purpose_b"],
  ["privacy_photos_t", "privacy_photos_b"],
  ["privacy_retention_t", "privacy_retention_b"],
  ["privacy_deletion_t", "privacy_deletion_b"],
  ["privacy_selling_t", "privacy_selling_b"],
  ["privacy_cookies_t", "privacy_cookies_b"],
  ["privacy_processors_t", "privacy_processors_b"],
  ["privacy_contact_t", "privacy_contact_b"],
] as const;

const TERMS_SECTIONS = [
  ["terms_price_t", "terms_price_b"],
  ["terms_photos_t", "terms_photos_b"],
  ["terms_captions_t", "terms_captions_b"],
  ["terms_timeline_t", "terms_timeline_b"],
  ["terms_revisions_t", "terms_revisions_b"],
  ["terms_payment_t", "terms_payment_b"],
  ["terms_refund_t", "terms_refund_b"],
  ["terms_copy_t", "terms_copy_b"],
  ["terms_ban_t", "terms_ban_b"],
  ["terms_rights_t", "terms_rights_b"],
  ["terms_contact_t", "terms_contact_b"],
] as const;

function legalBody(opts: { title: string; lead: string; sections: string }): string {
  return `<article class="section"><div class="wrap narrow legal">
    <h1>${esc(opts.title)}</h1>
    <p class="lede">${esc(opts.lead)}</p>
    ${opts.sections}
  </div></article>`;
}

export function privacyPage(opts: PageOpts): string {
  const { lang } = opts;
  const title = t(lang, "privacy_title");
  const sections = PRIVACY_SECTIONS.map(([heading, body]) =>
    section(t(lang, heading), t(lang, body, { days: PHOTO_RETENTION_DAYS })),
  ).join("");
  return shell({
    ...opts,
    title,
    body: legalBody({ title, lead: t(lang, "privacy_lead"), sections }),
  });
}

export function termsPage(opts: PageOpts): string {
  const { lang } = opts;
  const title = t(lang, "terms_title");
  const vars = {
    p8: formatBaht(lang, BASE_PRICE[8]),
    p16: formatBaht(lang, BASE_PRICE[16]),
    p24: formatBaht(lang, BASE_PRICE[24]),
    p32: formatBaht(lang, BASE_PRICE[32]),
    anim8: formatBaht(lang, ANIMATED_ADDON[8]),
    animStep: formatBaht(lang, ANIMATED_ADDON[16] - ANIMATED_ADDON[8]),
    langFee: formatBaht(lang, EXTRA_LANGUAGE_BAHT),
    personMin: PERSON_MIN,
    personBest: PERSON_RECOMMENDED,
    petMin: PET_MIN,
    photoMax: MAX_PHOTOS,
    included: INCLUDED_REVISIONS,
    revFee: formatBaht(lang, EXTRA_REVISION_BAHT),
    copyPrice: formatBaht(lang, BASE_PRICE[8]),
  };
  const sections = TERMS_SECTIONS.map(([heading, body]) =>
    section(t(lang, heading), t(lang, body, vars)),
  ).join("");
  return shell({
    ...opts,
    title,
    body: legalBody({ title, lead: t(lang, "terms_lead"), sections }),
  });
}
