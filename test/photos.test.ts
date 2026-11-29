import { describe, expect, it } from "vitest";
import {
  MAX_PHOTO_BYTES,
  MAX_PHOTOS,
  PERSON_MIN,
  PERSON_RECOMMENDED,
  PET_MIN,
  inspectImage,
  validatePhotoSet,
  type PhotoCandidate,
} from "../src/photos.ts";

const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const webp = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);
const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);

function photo(header: Uint8Array, byteLength = 1200, declaredType?: string): PhotoCandidate {
  return { header, byteLength, declaredType };
}

function many(count: number, header = jpeg): PhotoCandidate[] {
  return Array.from({ length: count }, () => photo(header, 1000, "image/jpeg"));
}

describe("validatePhotoSet", () => {
  it("requires 2 photos for a person and recommends 4", () => {
    expect(PERSON_MIN).toBe(2);
    expect(PERSON_RECOMMENDED).toBe(4);
    expect(validatePhotoSet("person", many(1))).toEqual({ ok: false, problem: "too_few" });
    expect(validatePhotoSet("person", many(2))).toEqual({ ok: true });
    expect(validatePhotoSet("person", many(4))).toEqual({ ok: true });
  });

  it("requires 6 photos for a pet", () => {
    expect(PET_MIN).toBe(6);
    expect(validatePhotoSet("pet", many(5))).toEqual({ ok: false, problem: "too_few" });
    expect(validatePhotoSet("pet", many(6))).toEqual({ ok: true });
  });

  it("allows at most 12 photos", () => {
    expect(MAX_PHOTOS).toBe(12);
    expect(validatePhotoSet("person", many(12))).toEqual({ ok: true });
    expect(validatePhotoSet("pet", many(12))).toEqual({ ok: true });
    expect(validatePhotoSet("person", many(13))).toEqual({ ok: false, problem: "too_many" });
  });

  it("accepts jpeg, png, and webp by magic bytes and rejects other types", () => {
    expect(inspectImage(photo(jpeg, 100, "image/jpeg"))).toEqual({ ok: true, contentType: "image/jpeg" });
    expect(inspectImage(photo(png, 100, "image/png"))).toEqual({ ok: true, contentType: "image/png" });
    expect(inspectImage(photo(webp, 100, "image/webp"))).toEqual({ ok: true, contentType: "image/webp" });
    expect(inspectImage(photo(jpeg, 100, "image/jpg"))).toEqual({ ok: true, contentType: "image/jpeg" });
    expect(inspectImage(photo(jpeg, 100, "application/octet-stream"))).toEqual({
      ok: true,
      contentType: "image/jpeg",
    });
    expect(inspectImage(photo(gif, 100, "image/gif")).ok).toBe(false);
    expect(inspectImage(photo(png, 100, "image/jpeg"))).toEqual({ ok: false, problem: "bad_type" });
  });

  it("rejects empty files and files over the size limit", () => {
    expect(inspectImage(photo(jpeg, 0, "image/jpeg"))).toEqual({ ok: false, problem: "empty" });
    expect(inspectImage(photo(jpeg, MAX_PHOTO_BYTES, "image/jpeg")).ok).toBe(true);
    expect(inspectImage(photo(jpeg, MAX_PHOTO_BYTES + 1, "image/jpeg"))).toEqual({
      ok: false,
      problem: "bad_size",
    });
    const set = many(2);
    set[1] = photo(jpeg, MAX_PHOTO_BYTES + 5, "image/jpeg");
    expect(validatePhotoSet("person", set)).toEqual({ ok: false, problem: "bad_size" });
  });
});
