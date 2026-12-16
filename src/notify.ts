import { postBotWake } from "./botWake.ts";
import type { NewApplication, UserRow } from "./db.ts";
import { attachLooseImages, findContactByUserId, markOrderLineUser, saveLineContact } from "./lineChat.ts";
import { pushLineOrderNotice } from "./lineNotify.ts";
import { log } from "./log.ts";
import { notifyNewApplication } from "./webhook.ts";

/** Tell the owner's assistant a new order exists. Never throws. */
export async function wakeForNewOrder(env: Env, app: NewApplication, user: UserRow): Promise<void> {
  let lineUserId: string | null = null;
  try {
    if (env.DB && typeof env.DB.prepare === "function") {
      const contact = await findContactByUserId(env.DB, user.id);
      if (contact) {
        lineUserId = contact.oaUserId;
        await saveLineContact(env.DB, { ...contact, userId: user.id, applicationId: app.id });
        await markOrderLineUser(env.DB, app.id, contact.oaUserId);
        await attachLooseImages(env.DB, contact.oaUserId, app.id, user.id);
      }
    }
  } catch (error) {
    log("error", "bot_wake_link_failed", {
      applicationId: app.id,
      name: error instanceof Error ? error.name : "Error",
    });
  }
  const message = [app.publicCode, app.characterType, String(app.stickerCount), String(app.priceBaht)]
    .filter((part) => part)
    .join(" ");
  await postBotWake(env, {
    type: "order.created",
    order_id: app.id,
    line_user_id: lineUserId,
    message,
    ts: new Date().toISOString(),
    event_id: "order.created:" + app.id,
  });
}

/**
 * Fire the signed webhook and the LINE push after the order is saved.
 * Both are best-effort. The returned promise does not reject, and waitUntil
 * itself is guarded so a missing execution context cannot fail the submission.
 */
export function scheduleOrderNotifications(
  ctx: { waitUntil(promise: Promise<unknown>): void },
  env: Env,
  app: NewApplication,
  user: UserRow,
): void {
  const task = Promise.all([
    notifyNewApplication(env, app, user),
    pushLineOrderNotice(env, app, user),
    wakeForNewOrder(env, app, user),
  ]).then(
    () => undefined,
    (error: unknown) => {
      log("error", "notify_uncaught", {
        applicationId: app.id,
        name: error instanceof Error ? error.name : "Error",
      });
    },
  );
  try {
    ctx.waitUntil(task);
  } catch (error) {
    log("error", "notify_schedule_failed", {
      applicationId: app.id,
      name: error instanceof Error ? error.name : "Error",
    });
  }
}
