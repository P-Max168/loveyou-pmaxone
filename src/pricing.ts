/** Service prices in baht. These are the only sticker prices. */

export const STICKER_COUNTS = [8, 16, 24, 32] as const;
export type StickerCount = (typeof STICKER_COUNTS)[number];

export const BASE_PRICE: Record<StickerCount, number> = {
  8: 100,
  16: 200,
  24: 300,
  32: 400,
};

/** Animated add-on: +500 for 8, then +200 per step. */
export const ANIMATED_ADDON: Record<StickerCount, number> = {
  8: 500,
  16: 700,
  24: 900,
  32: 1100,
};

export const EXTRA_LANGUAGE_BAHT = 50;

/** Technical input cap so a single order cannot request an unbounded language list. */
export const MAX_EXTRA_LANGUAGES = 10;

export const INCLUDED_REVISIONS = 2;
export const EXTRA_REVISION_BAHT = 100;

export const DEFAULT_STYLE = "PMax Lab에 맡김";

export const LINE_OA_URL = "https://line.me/R/ti/p/@499ojibh";
export const LINE_OA_ID = "@499ojibh";
export const CONTACT_EMAIL = "mgisgood2929@gmail.com";

export function isStickerCount(value: number): value is StickerCount {
  return (STICKER_COUNTS as readonly number[]).includes(value);
}

export type Quote =
  | {
      ok: true;
      base: number;
      animated: number;
      languages: number;
      total: number;
    }
  | { ok: false; error: "invalid_count" | "invalid_languages" };

export function quote(input: {
  stickerCount: number;
  animated: boolean;
  extraCaptionLanguages: number;
}): Quote {
  if (!isStickerCount(input.stickerCount)) {
    return { ok: false, error: "invalid_count" };
  }
  const langs = input.extraCaptionLanguages;
  if (!Number.isInteger(langs) || langs < 0 || langs > MAX_EXTRA_LANGUAGES) {
    return { ok: false, error: "invalid_languages" };
  }
  const base = BASE_PRICE[input.stickerCount];
  const animated = input.animated ? ANIMATED_ADDON[input.stickerCount] : 0;
  const languages = langs * EXTRA_LANGUAGE_BAHT;
  return { ok: true, base, animated, languages, total: base + animated + languages };
}

export function pricingPayload(): {
  base: Record<StickerCount, number>;
  animated: Record<StickerCount, number>;
  extraLang: number;
  maxLang: number;
} {
  return {
    base: BASE_PRICE,
    animated: ANIMATED_ADDON,
    extraLang: EXTRA_LANGUAGE_BAHT,
    maxLang: MAX_EXTRA_LANGUAGES,
  };
}
