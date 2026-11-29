import { hmacHex, webhookSigningPayload } from "./crypto.ts";
import { log } from "./log.ts";
import type { NewApplication } from "./db.ts";
import type { UserRow } from "./db.ts";

export async function notifyNewApplication(env: Env, app: NewApplication, user: UserRow): Promise<void> {
  const urlRaw = env.WEBHOOK_URL?.trim();
  const secret = env.WEBHOOK_SECRET?.trim();
  if (!urlRaw && !secret) return;
  if (!urlRaw || !secret) {
    log("error", "webhook_misconfigured", { hasUrl: Boolean(urlRaw), hasSecret: Boolean(secret) });
    return;
  }
  let url: URL;
  try {
    url = new URL(urlRaw);
  } catch {
    log("error", "webhook_bad_url", {});
    return;
  }
  if (url.protocol !== "https:") {
    log("error", "webhook_not_https", {});
    return;
  }
  const body = JSON.stringify({
    event: "application.created",
    application: {
      id: app.id,
      createdAt: new Date().toISOString(),
      characterType: app.characterType,
      stickerCount: app.stickerCount,
      animated: app.animated,
      extraCaptionLanguages: app.extraCaptionLanguages,
      priceBaht: app.priceBaht,
      stylePreference: app.stylePreference,
      notes: app.notes,
      contactLineId: app.contactLineId,
      contactPhone: app.contactPhone,
      user: {
        id: user.id,
        provider: user.provider,
        providerUserId: user.provider_user_id,
        email: user.email,
        displayName: user.display_name,
      },
    },
  });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = await hmacHex(secret, webhookSigningPayload(timestamp, body));
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-loveyou-timestamp": timestamp,
        "x-loveyou-signature": `sha256=${signature}`,
      },
      body,
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      log("error", "webhook_rejected", { status: response.status, applicationId: app.id });
    }
  } catch (error) {
    log("error", "webhook_failed", {
      applicationId: app.id,
      name: error instanceof Error ? error.name : "Error",
    });
  }
}
