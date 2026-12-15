import { signHmac, verifyHmac } from "./crypto.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TTL_SECONDS = 15 * 60;

/** Time-limited HMAC URL. The Worker checks it, then reads the private R2 object. */
export async function signedPhotoPath(secret: string, photoId: string, nowSeconds = Math.floor(Date.now() / 1000)): Promise<string> {
  const exp = nowSeconds + TTL_SECONDS;
  const sig = await signHmac(secret, `${photoId}.${exp}`);
  return `/media/photos/${photoId}?exp=${exp}&sig=${encodeURIComponent(sig)}`;
}

export async function photoSignatureOk(secret: string, photoId: string, expRaw: string, signature: string): Promise<boolean> {
  if (!UUID.test(photoId) || !/^\d+$/.test(expRaw)) return false;
  const exp = Number(expRaw);
  const now = Math.floor(Date.now() / 1000);
  if (exp < now - 30 || exp > now + 20 * 60) return false;
  return verifyHmac(secret, `${photoId}.${exp}`, signature);
}

/** Long enough for the bot to hand the URL to LINE, which fetches it once at send time. */
const ASSET_TTL_SECONDS = 24 * 60 * 60;

export async function signedAssetPath(
  secret: string,
  assetId: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<string> {
  const exp = nowSeconds + ASSET_TTL_SECONDS;
  const sig = await signHmac(secret, `asset.${assetId}.${exp}`);
  return `/media/bot-assets/${assetId}?exp=${exp}&sig=${encodeURIComponent(sig)}`;
}

export async function assetSignatureOk(
  secret: string,
  assetId: string,
  expRaw: string,
  signature: string,
): Promise<boolean> {
  if (!secret || !UUID.test(assetId) || !/^\d+$/.test(expRaw)) return false;
  const exp = Number(expRaw);
  const now = Math.floor(Date.now() / 1000);
  if (exp < now - 30 || exp > now + ASSET_TTL_SECONDS + 60) return false;
  return verifyHmac(secret, `asset.${assetId}.${exp}`, signature);
}
