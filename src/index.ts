import { Hono, type Context } from "hono";
import { isAdminUser } from "./allowlist.ts";
import { constantTimeEqual, oauthBrowserMatches, readSessionId, sha256Hex, signSessionId, randomToken } from "./crypto.ts";
import {
  consumeOauthState,
  countOpenPhotos,
  createSession,
  deleteOpenPhoto,
  deleteSession,
  getApplication,
  getPhoto,
  listApplicationPhotos,
  listOpenPhotos,
  listUserApplications,
  loadSession,
  ownedOpenPhotoIds,
  queryApplications,
  saveOauthState,
  updateApplicationMemo,
  updateApplicationStatus,
  upsertUser,
  insertApplication,
  type ApplicationRow,
  type UserRow,
} from "./db.ts";
import { cookiePair, isAssetPath, LANG_COOKIE, OAUTH_COOKIE, OAUTH_SECONDS, publicBase, readCookie, safeNext, SESSION_COOKIE, SESSION_SECONDS } from "./http.ts";
import { DEFAULT_LANG, isLang, resolveLang, t, type Lang } from "./i18n.ts";
import { botApp, serveBotAsset } from "./botRoutes.ts";
import { handleLineWebhook } from "./lineWebhook.ts";
import { handleOaEvents } from "./lineOa.ts";
import { log } from "./log.ts";
import { signedPhotoPath, photoSignatureOk } from "./media.ts";
import { notifyLineQuery, pushLineTestNotice } from "./lineNotify.ts";
import { scheduleOrderNotifications } from "./notify.ts";
import { newOrderCode } from "./orderCode.ts";
import { googleAuthorizeUrl, googleProfile, lineAuthorizeUrl, lineProfile } from "./oauth.ts";
import { isCharacterType, MAX_PHOTOS, validateStoredPhotos } from "./photos.ts";
import { DEFAULT_STYLE, isStickerCount, quote } from "./pricing.ts";
import { fetchAssetWithRange, rangedR2Response } from "./range.ts";
import { isStatus, canTransition, STATUS_KO } from "./status.ts";
import { storeUserPhoto } from "./store.ts";
import { landingPage, type PaymentInfo } from "./views/landing.ts";
import { privacyPage, termsPage } from "./views/legal.ts";
import { policyPage } from "./views/policy.ts";
import { POLICY_VERSION, hasAllConsents } from "./policy.ts";
import { adminDetailPage, adminListPage, applyPage, forbiddenPage, googleNoticePage, loginPage, messagePage } from "./views/pages.ts";

type AppEnv = {
  Bindings: Env;
  Variables: {
    lang: Lang;
    user: UserRow | null;
    session: { id: string; csrf_token: string } | null;
    isAdmin: boolean;
  };
};

const app = new Hono<AppEnv>();

app.use("*", async (c, next) => {
  if (isAssetPath(c.req.path)) return fetchAssetWithRange(c.req.raw, c.env.ASSETS);
  c.set("user", null);
  c.set("session", null);
  c.set("isAdmin", false);
  const queryLang = c.req.query("lang");
  const cookieLang = readCookie(c.req.header("cookie"), LANG_COOKIE);
  const lang = resolveLang({
    query: queryLang,
    cookie: cookieLang,
    acceptLanguage: c.req.header("accept-language"),
  });
  c.set("lang", lang);
  const token = readCookie(c.req.header("cookie"), SESSION_COOKIE);
  if (token && c.env.SESSION_SECRET) {
    const sessionId = await readSessionId(token, c.env.SESSION_SECRET);
    if (sessionId) {
      const loaded = await loadSession(c.env.DB, sessionId);
      if (loaded) {
        c.set("user", loaded.user);
        c.set("session", { id: loaded.session.id, csrf_token: loaded.session.csrf_token });
        c.set(
          "isAdmin",
          isAdminUser(
            {
              email: loaded.user.email,
              provider: loaded.user.provider,
              providerUserId: loaded.user.provider_user_id,
            },
            { emails: c.env.ADMIN_EMAILS, lineUserIds: c.env.ADMIN_LINE_USER_IDS },
          ),
        );
      }
    }
  }
  await next();
  if (isLang(queryLang)) {
    c.header(
      "Set-Cookie",
      cookiePair(LANG_COOKIE, queryLang, { maxAge: 60 * 60 * 24 * 365, secure: isHttps(c.req.url), httpOnly: true }),
      { append: true },
    );
  }
  const headers: Record<string, string> = {
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "x-frame-options": "DENY",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
    "content-security-policy":
      "default-src 'self'; img-src 'self' data: blob:; media-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'; object-src 'none'",
  };
  if ((c.res.headers.get("content-type") ?? "").includes("text/html")) {
    c.header("Content-Language", lang);
    c.header("Vary", "Accept-Language, Cookie");
  }
  for (const [key, value] of Object.entries(headers)) c.header(key, value);
});

app.get("/health", (c) => c.json({ ok: true }));

app.post("/line/webhook", (c) => handleLineWebhook(c.req.raw, c.env));
app.post("/line/oa-events", (c) => handleOaEvents(c.req.raw, c.env, c.executionCtx));
app.route("/bot", botApp);
app.get("/media/bot-assets/:id", (c) => serveBotAsset(c));

app.get("/", (c) => {
  const user = c.get("user");
  return c.html(
    landingPage({
      lang: c.get("lang"),
      path: here(c),
      user: user ? { displayName: user.display_name } : null,
      isAdmin: c.get("isAdmin"),
      csrf: c.get("session")?.csrf_token ?? null,
      payment: paymentOf(c.env),
    }),
  );
});

app.get("/login", (c) => {
  return c.html(
    loginPage({
      lang: c.get("lang"),
      path: here(c),
      user: c.get("user"),
      isAdmin: c.get("isAdmin"),
      csrf: c.get("session")?.csrf_token ?? null,
      error: c.req.query("error") ?? null,
    }),
  );
});

app.get("/login/google", (c) => {
  return c.html(
    googleNoticePage({
      lang: c.get("lang"),
      path: here(c),
      user: c.get("user"),
      isAdmin: c.get("isAdmin"),
      csrf: c.get("session")?.csrf_token ?? null,
    }),
  );
});

app.get("/privacy", (c) => {
  return c.html(
    privacyPage({
      lang: c.get("lang"),
      path: here(c),
      user: c.get("user"),
      isAdmin: c.get("isAdmin"),
      csrf: c.get("session")?.csrf_token ?? null,
    }),
  );
});

app.get("/policy", (c) => {
  return c.html(
    policyPage({
      lang: c.get("lang"),
      path: here(c),
      user: c.get("user"),
      isAdmin: c.get("isAdmin"),
      csrf: c.get("session")?.csrf_token ?? null,
    }),
  );
});

app.get("/terms", (c) => {
  return c.html(
    termsPage({
      lang: c.get("lang"),
      path: here(c),
      user: c.get("user"),
      isAdmin: c.get("isAdmin"),
      csrf: c.get("session")?.csrf_token ?? null,
    }),
  );
});

app.get("/auth/line/start", (c) => startOauth(c, "line"));
app.get("/auth/google/start", (c) => startOauth(c, "google"));
app.get("/auth/line/callback", (c) => finishOauth(c, "line"));
app.get("/auth/google/callback", (c) => finishOauth(c, "google"));

app.post("/auth/logout", async (c) => {
  const session = c.get("session");
  const form = await c.req.formData();
  if (session && (await csrfOk(session.csrf_token, form, c.req.header("x-csrf-token")))) {
    await deleteSession(c.env.DB, session.id);
  }
  c.header(
    "Set-Cookie",
    cookiePair(SESSION_COOKIE, "", { maxAge: 0, secure: isHttps(c.req.url) }),
    { append: true },
  );
  return c.redirect("/", 303);
});

app.get("/apply", async (c) => {
  const user = c.get("user");
  const session = c.get("session");
  if (!user || !session) return c.redirect(`/login?next=/apply`, 303);
  const [applications, staged] = await Promise.all([
    listUserApplications(c.env.DB, user.id),
    listOpenPhotos(c.env.DB, user.id),
  ]);
  const stagedWithUrls = [];
  for (const photo of staged) stagedWithUrls.push({ photo, url: await signedPhotoPath(c.env.SESSION_SECRET, photo.id) });
  return c.html(
    applyPage({
      lang: c.get("lang"),
      path: here(c),
      user,
      isAdmin: c.get("isAdmin"),
      csrf: session.csrf_token,
      applications,
      staged: stagedWithUrls,
      notice: c.req.query("submitted") === "1" ? "submitted" : (c.req.query("error") ?? null),
      character: c.req.query("for") ?? null,
    }),
  );
});

app.post("/apply/photos/remove", async (c) => {
  const auth = requireUser(c);
  if (auth instanceof Response) return auth;
  const form = await c.req.formData();
  if (!(await csrfOk(auth.session.csrf_token, form, null))) return c.redirect("/apply?error=err_csrf", 303);
  const id = String(form.get("remove_photo_id") ?? "");
  const row = await deleteOpenPhoto(c.env.DB, auth.user.id, id);
  if (row) await c.env.PHOTOS.delete(row.r2_key);
  return c.redirect("/apply", 303);
});

app.post("/api/uploads", async (c) => {
  const auth = requireUser(c);
  if (auth instanceof Response) return c.json({ ok: false, error: "auth" }, 401);
  if (!originOk(c)) return c.json({ ok: false, error: "csrf" }, 403);
  const length = Number(c.req.header("content-length") ?? 0);
  if (length > 12 * 1024 * 1024) return c.json({ ok: false, error: "bad_size" }, 413);
  const form = await c.req.formData();
  if (!(await csrfOk(auth.session.csrf_token, form, c.req.header("x-csrf-token")))) {
    return c.json({ ok: false, error: "csrf" }, 403);
  }
  if ((await countOpenPhotos(c.env.DB, auth.user.id)) >= MAX_PHOTOS) {
    return c.json({ ok: false, error: "too_many" }, 400);
  }
  const file = form.get("photo");
  if (!(file instanceof File)) return c.json({ ok: false, error: "empty" }, 400);
  const saved = await storeUserPhoto(c.env, auth.user.id, file);
  if (!saved.ok) return c.json({ ok: false, error: saved.problem }, 400);
  return c.json({ ok: true, id: saved.id });
});

app.post("/apply", async (c) => {
  const auth = requireUser(c);
  if (auth instanceof Response) return auth;
  const length = Number(c.req.header("content-length") ?? 0);
  if (length > 60 * 1024 * 1024) return c.redirect("/apply?error=bad_size", 303);
  const form = await c.req.formData();
  if (!(await csrfOk(auth.session.csrf_token, form, null))) return c.redirect("/apply?error=err_csrf", 303);
  const character = String(form.get("character_type") ?? "");
  if (!isCharacterType(character)) return c.redirect("/apply?error=err_character", 303);
  const stickerCount = Number(form.get("sticker_count"));
  const langs = Number(form.get("extra_caption_languages") ?? 0);
  const animated = form.get("animated") === "1";
  const priced = quote({ stickerCount, animated, extraCaptionLanguages: langs });
  if (!priced.ok || !isStickerCount(stickerCount)) {
    const code = !isStickerCount(stickerCount) ? "err_count" : "err_langs";
    return c.redirect(`/apply?error=${code}&for=${character}`, 303);
  }
  const styleRaw = textField(form, "style_preference");
  const notesRaw = textField(form, "notes");
  if (styleRaw.length > 200) return c.redirect("/apply?error=err_style", 303);
  if (notesRaw.length > 2000) return c.redirect("/apply?error=err_notes", 303);
  const lineId = textField(form, "contact_line_id");
  const phone = textField(form, "contact_phone");
  if (lineId.length > 80 || phone.length > 80) return c.redirect("/apply?error=err_contact", 303);
  if (!lineId && !phone) return c.redirect(`/apply?error=err_contact&for=${character}`, 303);
  if (!hasAllConsents(form)) return c.redirect(`/apply?error=err_consent&for=${character}`, 303);

  const requestedIds = uniqueIds(form.getAll("photo_ids").map((value) => String(value)));
  if (requestedIds === null) return c.redirect(`/apply?error=err_upload&for=${character}`, 303);
  const files = form.getAll("photos").filter((item): item is File => item instanceof File && item.size > 0);
  const uploaded: string[] = [];
  for (const file of files) {
    const saved = await storeUserPhoto(c.env, auth.user.id, file);
    if (!saved.ok) return c.redirect(`/apply?error=${saved.problem}&for=${character}`, 303);
    uploaded.push(saved.id);
  }
  const ids = [...requestedIds, ...uploaded];
  const owned = await ownedOpenPhotoIds(c.env.DB, auth.user.id, ids);
  if (owned.length !== ids.length) return c.redirect(`/apply?error=err_upload&for=${character}`, 303);
  const photos = await listOpenPhotos(c.env.DB, auth.user.id);
  const chosen = photos.filter((photo) => ids.includes(photo.id));
  const checked = validateStoredPhotos(
    character,
    chosen.map((photo) => ({ contentType: photo.content_type, byteLength: photo.size_bytes })),
  );
  if (!checked.ok) return c.redirect(`/apply?error=${checked.problem}&for=${character}`, 303);

  const applicationId = crypto.randomUUID();
  const application = {
    id: applicationId,
    userId: auth.user.id,
    characterType: character,
    stickerCount,
    animated,
    extraCaptionLanguages: langs,
    stylePreference: styleRaw || DEFAULT_STYLE,
    notes: notesRaw || null,
    contactLineId: lineId || null,
    contactPhone: phone || null,
    priceBaht: priced.total,
    publicCode: "",
    policyVersion: POLICY_VERSION,
  };
  let publicCode = "";
  let claimed = false;
  for (let attempt = 0; attempt < 3 && !claimed; attempt += 1) {
    publicCode = newOrderCode();
    try {
      const ok = await insertApplication(c.env.DB, { ...application, publicCode }, ids);
      if (!ok) return c.redirect(`/apply?error=err_upload&for=${character}`, 303);
      claimed = true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/public_code/i.test(message) || attempt === 2) {
        log("error", "application_insert_failed", {
          applicationId,
          name: error instanceof Error ? error.name : "Error",
        });
        return c.redirect(`/apply?error=err_upload&for=${character}`, 303);
      }
    }
  }
  if (!claimed) return c.redirect(`/apply?error=err_upload&for=${character}`, 303);
  application.publicCode = publicCode;
  log("info", "application_created", { applicationId, userId: auth.user.id, priceBaht: priced.total, publicCode });
  // Does not block or fail this redirect. LINE and webhook errors stay off the response.
  scheduleOrderNotifications(c.executionCtx, c.env, application, auth.user);
  return c.redirect("/apply?submitted=1", 303);
});

app.get("/admin", async (c) => {
  const gate = requireAdmin(c);
  if (gate instanceof Response) return gate;
  const filters = readFilters(c);
  const rows = await queryApplications(
    c.env.DB,
    { status: filters.status, characterType: filters.characterType, q: filters.q },
    100,
  );
  return c.html(
    adminListPage({
      lang: c.get("lang"),
      path: here(c),
      user: gate.user,
      isAdmin: true,
      csrf: gate.session.csrf_token,
      rows,
      filters,
      notice: c.req.query("notice") ?? null,
      notifyLine: c.req.query("line") ?? null,
    }),
  );
});

app.post("/admin/notify-test", async (c) => {
  const gate = requireAdmin(c);
  if (gate instanceof Response) return gate;
  const form = await c.req.formData();
  if (!(await csrfOk(gate.session.csrf_token, form, null))) return c.redirect("/admin?notice=notify_csrf", 303);
  const result = await pushLineTestNotice(c.env);
  const line = notifyLineQuery(result);
  log("info", "line_notify_test", { ok: result.ok, error: result.error, statuses: line });
  return c.redirect(`/admin?notice=notify&line=${encodeURIComponent(line)}`, 303);
});

app.get("/admin/export.csv", async (c) => {
  const gate = requireAdmin(c);
  if (gate instanceof Response) return gate;
  const filters = readFilters(c);
  const rows = await queryApplications(
    c.env.DB,
    { status: filters.status, characterType: filters.characterType, q: filters.q },
    5000,
  );
  return new Response(toCsv(rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": "attachment; filename=\"loveyou-applications.csv\"",
    },
  });
});

app.get("/admin/applications/:id", async (c) => {
  const gate = requireAdmin(c);
  if (gate instanceof Response) return gate;
  const row = await getApplication(c.env.DB, c.req.param("id"));
  if (!row) {
    return c.html(
      messagePage({
        lang: c.get("lang"),
        path: here(c),
        user: gate.user,
        isAdmin: true,
        csrf: gate.session.csrf_token,
        text: t(c.get("lang"), "admin_empty"),
      }),
      404,
    );
  }
  const photos = await listApplicationPhotos(c.env.DB, row.id);
  const withUrls = [];
  for (const photo of photos) withUrls.push({ photo, url: await signedPhotoPath(c.env.SESSION_SECRET, photo.id) });
  return c.html(
    adminDetailPage({
      lang: c.get("lang"),
      path: here(c),
      user: gate.user,
      isAdmin: true,
      csrf: gate.session.csrf_token,
      app: row,
      photos: withUrls,
      notice: c.req.query("notice") ?? null,
    }),
  );
});

app.post("/admin/applications/:id/status", async (c) => {
  const gate = requireAdmin(c);
  if (gate instanceof Response) return gate;
  const id = c.req.param("id");
  const form = await c.req.formData();
  if (!(await csrfOk(gate.session.csrf_token, form, null))) return c.redirect(`/admin/applications/${id}?notice=transition`, 303);
  const row = await getApplication(c.env.DB, id);
  if (!row) return c.redirect("/admin", 303);
  const next = String(form.get("status") ?? "");
  if (!isStatus(next) || !canTransition(row.status, next)) {
    return c.redirect(`/admin/applications/${id}?notice=transition`, 303);
  }
  await updateApplicationStatus(c.env.DB, id, next);
  log("info", "status_changed", { applicationId: id, from: row.status, to: next });
  return c.redirect(`/admin/applications/${id}?notice=saved`, 303);
});

app.post("/admin/applications/:id/memo", async (c) => {
  const gate = requireAdmin(c);
  if (gate instanceof Response) return gate;
  const id = c.req.param("id");
  const form = await c.req.formData();
  if (!(await csrfOk(gate.session.csrf_token, form, null))) return c.redirect(`/admin/applications/${id}?notice=transition`, 303);
  const memo = textField(form, "admin_memo");
  if (memo.length > 2000) return c.redirect(`/admin/applications/${id}?notice=transition`, 303);
  await updateApplicationMemo(c.env.DB, id, memo || null);
  return c.redirect(`/admin/applications/${id}?notice=saved`, 303);
});

app.get("/media/photos/:id", async (c) => {
  const id = c.req.param("id");
  const ok = await photoSignatureOk(c.env.SESSION_SECRET, id, c.req.query("exp") ?? "", c.req.query("sig") ?? "");
  if (!ok) return c.notFound();
  const photo = await getPhoto(c.env.DB, id);
  if (!photo || !["image/jpeg", "image/png", "image/webp"].includes(photo.content_type)) return c.notFound();
  const ext = photo.content_type === "image/png" ? "png" : photo.content_type === "image/webp" ? "webp" : "jpg";
  const ranged = await rangedR2Response(c.env.PHOTOS, photo.r2_key, c.req.raw, {
    contentType: photo.content_type,
    disposition: `inline; filename="photo.${ext}"`,
    cacheControl: "private, max-age=60",
  });
  if (!ranged) return c.notFound();
  return ranged;
});

app.notFound((c) => {
  if (isAssetPath(c.req.path)) return new Response("Not found", { status: 404 });
  const lang = safeLang(c);
  return c.html(
    messagePage({
      lang,
      path: here(c),
      user: c.get("user"),
      isAdmin: c.get("isAdmin"),
      csrf: c.get("session")?.csrf_token ?? null,
      text: t(lang, "err_generic"),
    }),
    404,
  );
});

app.onError((error, c) => {
  log("error", "unhandled", { name: error.name, message: error.message });
  const lang = safeLang(c);
  return c.html(
    messagePage({
      lang,
      path: "/",
      user: null,
      isAdmin: false,
      csrf: null,
      text: t(lang, "err_generic"),
    }),
    500,
  );
});

function safeLang(c: { get: (key: "lang") => Lang }): Lang {
  try {
    return c.get("lang");
  } catch {
    return DEFAULT_LANG;
  }
}

function here(c: { req: { url: string } }): string {
  const url = new URL(c.req.url);
  return `${url.pathname}${url.search}`;
}

function isHttps(requestUrl: string): boolean {
  return new URL(requestUrl).protocol === "https:";
}

function paymentOf(env: Env): PaymentInfo {
  return {
    bank: env.PAYMENT_BANK_NAME,
    name: env.PAYMENT_ACCOUNT_NAME,
    number: env.PAYMENT_ACCOUNT_NUMBER,
    prompt: env.PAYMENT_PROMPTPAY_ID,
  };
}

function requireUser(c: Context<AppEnv>): { user: UserRow; session: { id: string; csrf_token: string } } | Response {
  const user = c.get("user");
  const session = c.get("session");
  if (!user || !session) return c.redirect("/login?next=/apply", 303);
  return { user, session };
}

function requireAdmin(c: Context<AppEnv>): { user: UserRow; session: { id: string; csrf_token: string } } | Response {
  const user = c.get("user");
  const session = c.get("session");
  if (!user || !session) return c.redirect("/login?next=/admin", 303);
  if (!c.get("isAdmin")) {
    return c.html(
      forbiddenPage({
        lang: c.get("lang"),
        path: here(c),
        user,
        isAdmin: false,
        csrf: session.csrf_token,
      }),
      403,
    );
  }
  return { user, session };
}

async function csrfOk(expected: string, form: FormData, header: string | undefined | null): Promise<boolean> {
  const fromForm = form.get("csrf");
  const token = header || (typeof fromForm === "string" ? fromForm : "");
  if (!token) return false;
  return constantTimeEqual(token, expected);
}

function originOk(c: { req: { url: string; header: (name: string) => string | undefined } }): boolean {
  const origin = c.req.header("origin");
  if (!origin) return true;
  return origin === new URL(c.req.url).origin;
}

function textField(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
}

function uniqueIds(values: string[]): string[] | null {
  const ids = [...new Set(values.map((value) => value.trim()).filter(Boolean))];
  if (ids.length > MAX_PHOTOS) return null;
  if (ids.some((id) => !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))) return null;
  return ids;
}

function readFilters(c: { req: { query: (name: string) => string | undefined } }): {
  status: string;
  characterType: string;
  q: string;
} {
  const status = c.req.query("status") ?? "";
  const type = c.req.query("type") ?? "";
  return {
    status: isStatus(status) ? status : "",
    characterType: type === "person" || type === "pet" ? type : "",
    q: (c.req.query("q") ?? "").trim().slice(0, 80),
  };
}

async function startOauth(c: Context<AppEnv>, provider: "line" | "google"): Promise<Response> {
  const ready =
    provider === "line"
      ? Boolean(c.env.LINE_LOGIN_CHANNEL_ID && c.env.LINE_LOGIN_CHANNEL_SECRET)
      : Boolean(c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET);
  if (!ready) return c.redirect("/login?error=config", 303);
  const state = randomToken();
  const nonce = randomToken();
  const browserToken = randomToken();
  const redirectTo = safeNext(c.req.query("next"));
  await saveOauthState(c.env.DB, {
    state,
    provider,
    nonce,
    redirectTo,
    browserTokenHash: await sha256Hex(browserToken),
  });
  c.header(
    "Set-Cookie",
    cookiePair(OAUTH_COOKIE, browserToken, { maxAge: OAUTH_SECONDS, secure: isHttps(c.req.url) }),
    { append: true },
  );
  const redirectUri = `${publicBase(c.env.PUBLIC_BASE_URL, c.req.url)}/auth/${provider}/callback`;
  const url =
    provider === "line"
      ? lineAuthorizeUrl({ channelId: c.env.LINE_LOGIN_CHANNEL_ID, redirectUri, state, nonce })
      : googleAuthorizeUrl({ clientId: c.env.GOOGLE_CLIENT_ID, redirectUri, state, nonce });
  return c.redirect(url, 302);
}

async function finishOauth(c: Context<AppEnv>, provider: "line" | "google"): Promise<Response> {
  if (c.req.query("error")) return c.redirect("/login?error=oauth", 303);
  const code = c.req.query("code") ?? "";
  const state = c.req.query("state") ?? "";
  const saved = await consumeOauthState(c.env.DB, state, provider);
  const browserOk = saved ? await oauthBrowserMatches(readCookie(c.req.header("cookie"), OAUTH_COOKIE), saved.browserTokenHash) : false;
  c.header(
    "Set-Cookie",
    cookiePair(OAUTH_COOKIE, "", { maxAge: 0, secure: isHttps(c.req.url) }),
    { append: true },
  );
  if (!saved || !code || !browserOk) return c.redirect("/login?error=state", 303);
  const redirectUri = `${publicBase(c.env.PUBLIC_BASE_URL, c.req.url)}/auth/${provider}/callback`;
  const profile =
    provider === "line"
      ? await lineProfile({
          code,
          channelId: c.env.LINE_LOGIN_CHANNEL_ID,
          channelSecret: c.env.LINE_LOGIN_CHANNEL_SECRET,
          redirectUri,
          nonce: saved.nonce,
        })
      : await googleProfile({
          code,
          clientId: c.env.GOOGLE_CLIENT_ID,
          clientSecret: c.env.GOOGLE_CLIENT_SECRET,
          redirectUri,
          nonce: saved.nonce,
        });
  if (!profile) return c.redirect("/login?error=oauth", 303);
  const userId = await upsertUser(c.env.DB, {
    id: crypto.randomUUID(),
    provider: profile.provider,
    providerUserId: profile.providerUserId,
    email: profile.email,
    displayName: profile.displayName,
    pictureUrl: profile.pictureUrl,
  });
  const sessionId = crypto.randomUUID();
  const csrf = randomToken();
  await createSession(c.env.DB, userId, sessionId, csrf);
  const token = await signSessionId(sessionId, c.env.SESSION_SECRET);
  c.header(
    "Set-Cookie",
    cookiePair(SESSION_COOKIE, token, { maxAge: SESSION_SECONDS, secure: isHttps(c.req.url) }),
    { append: true },
  );
  if (provider === "line") {
    const changed = c.req.query("friendship_status_changed");
    if (changed === "true" || changed === "false") {
      log("info", "line_friendship", { changed: changed === "true", userId });
    }
  }
  log("info", "login", { provider, userId });
  return c.redirect(safeNext(saved.redirectTo), 303);
}

function toCsv(rows: ApplicationRow[]): string {
  const header = [
    "id",
    "created_at",
    "updated_at",
    "status",
    "status_label",
    "character_type",
    "sticker_count",
    "animated",
    "extra_caption_languages",
    "price_baht",
    "style_preference",
    "notes",
    "contact_line_id",
    "contact_phone",
    "user_display_name",
    "user_email",
    "user_provider",
    "user_provider_id",
    "admin_memo",
  ];
  const lines = rows.map((row) =>
    [
      row.id,
      row.created_at,
      row.updated_at,
      row.status,
      isStatus(row.status) ? STATUS_KO[row.status] : row.status,
      row.character_type,
      String(row.sticker_count),
      row.animated ? "1" : "0",
      String(row.extra_caption_languages),
      String(row.price_baht),
      row.style_preference,
      row.notes ?? "",
      row.contact_line_id ?? "",
      row.contact_phone ?? "",
      row.display_name ?? "",
      row.email ?? "",
      row.provider ?? "",
      row.provider_user_id ?? "",
      row.admin_memo ?? "",
    ]
      .map((value) => csvCell(value))
      .join(","),
  );
  return `\uFEFF${header.join(",")}\n${lines.join("\n")}\n`;
}

function csvCell(value: string): string {
  let cell = value.replaceAll('"', '""');
  if (/^[=+\-@\t\r]/.test(cell)) cell = `'${cell}`;
  return `"${cell}"`;
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Response | Promise<Response> {
    return app.fetch(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
