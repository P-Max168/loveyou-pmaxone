import { describe, expect, it } from "vitest";
import {
  ANIMATED_ADDON,
  BASE_PRICE,
  DEFAULT_STYLE,
  EXTRA_LANGUAGE_BAHT,
  EXTRA_REVISION_BAHT,
  INCLUDED_REVISIONS,
  quote,
} from "../src/pricing.ts";

describe("quote", () => {
  it("prices still sets at 100, 200, 300, and 400 baht", () => {
    expect(quote({ stickerCount: 8, animated: false, extraCaptionLanguages: 0 })).toEqual({
      ok: true,
      base: 100,
      animated: 0,
      languages: 0,
      total: 100,
    });
    expect(quote({ stickerCount: 16, animated: false, extraCaptionLanguages: 0 })).toMatchObject({ total: 200 });
    expect(quote({ stickerCount: 24, animated: false, extraCaptionLanguages: 0 })).toMatchObject({ total: 300 });
    expect(quote({ stickerCount: 32, animated: false, extraCaptionLanguages: 0 })).toMatchObject({ total: 400 });
  });

  it("adds 500 for 8 animated stickers, then 200 per step", () => {
    expect(ANIMATED_ADDON[8]).toBe(500);
    expect(ANIMATED_ADDON[16]).toBe(700);
    expect(ANIMATED_ADDON[24]).toBe(900);
    expect(ANIMATED_ADDON[32]).toBe(1100);
    expect(ANIMATED_ADDON[16] - ANIMATED_ADDON[8]).toBe(200);
    expect(ANIMATED_ADDON[24] - ANIMATED_ADDON[16]).toBe(200);
    expect(ANIMATED_ADDON[32] - ANIMATED_ADDON[24]).toBe(200);
    expect(quote({ stickerCount: 8, animated: true, extraCaptionLanguages: 0 })).toMatchObject({ total: 600 });
    expect(quote({ stickerCount: 16, animated: true, extraCaptionLanguages: 0 })).toMatchObject({ total: 900 });
    expect(quote({ stickerCount: 24, animated: true, extraCaptionLanguages: 0 })).toMatchObject({ total: 1200 });
    expect(quote({ stickerCount: 32, animated: true, extraCaptionLanguages: 0 })).toMatchObject({ total: 1500 });
  });

  it("charges 50 baht per extra caption language", () => {
    expect(EXTRA_LANGUAGE_BAHT).toBe(50);
    expect(quote({ stickerCount: 8, animated: false, extraCaptionLanguages: 1 })).toMatchObject({
      languages: 50,
      total: 150,
    });
    expect(quote({ stickerCount: 32, animated: true, extraCaptionLanguages: 3 })).toMatchObject({
      base: 400,
      animated: 1100,
      languages: 150,
      total: 1650,
    });
  });

  it("rejects a 40-sticker order and other counts", () => {
    expect(quote({ stickerCount: 40, animated: false, extraCaptionLanguages: 0 })).toEqual({
      ok: false,
      error: "invalid_count",
    });
    expect(quote({ stickerCount: 0, animated: false, extraCaptionLanguages: 0 }).ok).toBe(false);
    expect(quote({ stickerCount: 12, animated: true, extraCaptionLanguages: 0 }).ok).toBe(false);
  });

  it("rejects language counts that are not a whole number in range", () => {
    expect(quote({ stickerCount: 8, animated: false, extraCaptionLanguages: -1 }).ok).toBe(false);
    expect(quote({ stickerCount: 8, animated: false, extraCaptionLanguages: 1.5 }).ok).toBe(false);
    expect(quote({ stickerCount: 8, animated: false, extraCaptionLanguages: 11 }).ok).toBe(false);
  });

  it("keeps the published base prices and revision terms", () => {
    expect(BASE_PRICE).toEqual({ 8: 100, 16: 200, 24: 300, 32: 400 });
    expect(INCLUDED_REVISIONS).toBe(2);
    expect(EXTRA_REVISION_BAHT).toBe(100);
    expect(DEFAULT_STYLE).toBe("PMax Lab에 맡김");
  });
});
