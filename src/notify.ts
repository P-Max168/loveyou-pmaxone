import type { NewApplication, UserRow } from "./db.ts";
import { pushLineOrderNotice } from "./lineNotify.ts";
import { log } from "./log.ts";
import { notifyNewApplication } from "./webhook.ts";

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
