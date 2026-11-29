import { insertPhoto } from "./db.ts";
import { log } from "./log.ts";
import { inspectImage, MAX_PHOTO_BYTES, type PhotoProblem } from "./photos.ts";

export async function storeUserPhoto(
  env: Env,
  userId: string,
  file: File,
): Promise<{ ok: true; id: string } | { ok: false; problem: PhotoProblem }> {
  if (file.size <= 0) return { ok: false, problem: "empty" };
  if (file.size > MAX_PHOTO_BYTES) return { ok: false, problem: "bad_size" };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const inspected = inspectImage({
    byteLength: bytes.byteLength,
    header: bytes.subarray(0, 16),
    declaredType: file.type,
  });
  if (!inspected.ok) return inspected;
  const id = crypto.randomUUID();
  const key = `photos/${userId}/${id}`;
  try {
    await env.PHOTOS.put(key, bytes, { httpMetadata: { contentType: inspected.contentType } });
    await insertPhoto(env.DB, {
      id,
      userId,
      r2Key: key,
      contentType: inspected.contentType,
      sizeBytes: bytes.byteLength,
      originalName: file.name ? file.name.slice(0, 120) : null,
    });
  } catch (error) {
    await env.PHOTOS.delete(key).catch(() => undefined);
    log("error", "photo_store_failed", { name: error instanceof Error ? error.name : "Error" });
    return { ok: false, problem: "empty" };
  }
  return { ok: true, id };
}
