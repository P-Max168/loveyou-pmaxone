/** Photo rules for reference images. Counts are service rules. The byte cap is a technical limit. */

export const PERSON_MIN = 2;
export const PERSON_RECOMMENDED = 4;
export const PET_MIN = 6;
export const MAX_PHOTOS = 12;
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type AllowedImageType = (typeof ALLOWED_IMAGE_TYPES)[number];

export type CharacterType = "person" | "pet";

export function isCharacterType(value: string): value is CharacterType {
  return value === "person" || value === "pet";
}

export function minPhotos(type: CharacterType): number {
  return type === "pet" ? PET_MIN : PERSON_MIN;
}

export type PhotoProblem = "too_few" | "too_many" | "bad_type" | "bad_size" | "empty";

export type PhotoCandidate = {
  byteLength: number;
  /** First bytes of the file, at least 12 when the file is non-empty. */
  header: Uint8Array;
  declaredType?: string;
};

export function sniffImage(header: Uint8Array): AllowedImageType | null {
  if (header.byteLength >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    header.byteLength >= 8 &&
    header[0] === 0x89 &&
    header[1] === 0x50 &&
    header[2] === 0x4e &&
    header[3] === 0x47 &&
    header[4] === 0x0d &&
    header[5] === 0x0a &&
    header[6] === 0x1a &&
    header[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    header.byteLength >= 12 &&
    header[0] === 0x52 &&
    header[1] === 0x49 &&
    header[2] === 0x46 &&
    header[3] === 0x46 &&
    header[8] === 0x57 &&
    header[9] === 0x45 &&
    header[10] === 0x42 &&
    header[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

function declaredAllowed(declared: string | undefined): AllowedImageType | "absent" | "other" {
  if (!declared || declared === "application/octet-stream") return "absent";
  const norm = declared === "image/jpg" ? "image/jpeg" : declared;
  if ((ALLOWED_IMAGE_TYPES as readonly string[]).includes(norm)) return norm as AllowedImageType;
  return "other";
}

export function inspectImage(
  photo: PhotoCandidate,
): { ok: true; contentType: AllowedImageType } | { ok: false; problem: PhotoProblem } {
  if (photo.byteLength <= 0) return { ok: false, problem: "empty" };
  if (photo.byteLength > MAX_PHOTO_BYTES) return { ok: false, problem: "bad_size" };
  const sniffed = sniffImage(photo.header);
  if (!sniffed) return { ok: false, problem: "bad_type" };
  const declared = declaredAllowed(photo.declaredType);
  if (declared === "other") return { ok: false, problem: "bad_type" };
  if (declared !== "absent" && declared !== sniffed) return { ok: false, problem: "bad_type" };
  return { ok: true, contentType: sniffed };
}

export function validateStoredPhotos(
  type: CharacterType,
  photos: { contentType: string; byteLength: number }[],
): { ok: true } | { ok: false; problem: PhotoProblem } {
  if (photos.length > MAX_PHOTOS) return { ok: false, problem: "too_many" };
  if (photos.length < minPhotos(type)) return { ok: false, problem: "too_few" };
  for (const photo of photos) {
    if (photo.byteLength <= 0) return { ok: false, problem: "empty" };
    if (photo.byteLength > MAX_PHOTO_BYTES) return { ok: false, problem: "bad_size" };
    if (!(ALLOWED_IMAGE_TYPES as readonly string[]).includes(photo.contentType)) {
      return { ok: false, problem: "bad_type" };
    }
  }
  return { ok: true };
}

export function validatePhotoSet(
  type: CharacterType,
  photos: PhotoCandidate[],
): { ok: true } | { ok: false; problem: PhotoProblem } {
  if (photos.length > MAX_PHOTOS) return { ok: false, problem: "too_many" };
  if (photos.length < minPhotos(type)) return { ok: false, problem: "too_few" };
  for (const photo of photos) {
    const inspected = inspectImage(photo);
    if (!inspected.ok) return inspected;
  }
  return { ok: true };
}
