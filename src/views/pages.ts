import type { ApplicationRow, PhotoRow, UserRow } from "../db.ts";
import {
  formatBaht,
  formatCount,
  formatWhen,
  statusText,
  t,
  type Key,
  type Lang,
} from "../i18n.ts";
import { ANIMATED_ADDON, BASE_PRICE, DEFAULT_STYLE, EXTRA_LANGUAGE_BAHT, MAX_EXTRA_LANGUAGES, STICKER_COUNTS } from "../pricing.ts";
import { MAX_PHOTO_BYTES, MAX_PHOTOS, PERSON_MIN, PERSON_RECOMMENDED, PET_MIN } from "../photos.ts";
import { STATUS_KO, nextStatuses, type Status } from "../status.ts";
import { lineConsultUrl } from "../orderCode.ts";
import { esc, layout } from "./layout.ts";

function shell(opts: {
  lang: Lang;
  title: string;
  path: string;
  user: UserRow | null;
  isAdmin: boolean;
  csrf: string | null;
  body: string;
}): string {
  return layout({
    lang: opts.lang,
    title: `${opts.title} · LoveYou`,
    description: t(opts.lang, "meta_desc"),
    path: opts.path,
    user: opts.user ? { displayName: opts.user.display_name } : null,
    isAdmin: opts.isAdmin,
    csrf: opts.csrf,
    body: opts.body,
  });
}

export function loginPage(opts: {
  lang: Lang;
  path: string;
  user: UserRow | null;
  isAdmin: boolean;
  csrf: string | null;
  error: string | null;
}): string {
  const { lang } = opts;
  const errorKey =
    opts.error === "config" ? "login_error_config" : opts.error === "state" ? "login_error_state" : opts.error === "oauth" ? "login_error_oauth" : null;
  const banner = errorKey ? `<p class="banner banner-bad" role="alert">${esc(t(lang, errorKey))}</p>` : "";
  const body = `<section class="section"><div class="wrap narrow">
    <h1>${esc(t(lang, "login_title"))}</h1>
    <p class="lede">${esc(t(lang, "login_lead"))}</p>
    ${banner}
    <div class="login-stack">
      <a class="btn btn-line" href="/auth/line/start?next=/apply">${esc(t(lang, "login_line"))}<small>${esc(t(lang, "login_reco"))}</small></a>
      <a class="btn btn-google" href="/login/google">${esc(t(lang, "login_google"))}</a>
    </div>
    <p class="login-legal">
      <a href="/privacy">${esc(t(lang, "footer_privacy"))}</a>
      <a href="/terms">${esc(t(lang, "footer_terms"))}</a>
    </p>
  </div></section>`;
  return shell({ ...opts, title: t(lang, "login_title"), body });
}

export function googleNoticePage(opts: {
  lang: Lang;
  path: string;
  user: UserRow | null;
  isAdmin: boolean;
  csrf: string | null;
}): string {
  const { lang } = opts;
  const body = `<section class="section"><div class="wrap narrow">
    <div class="card notice-card">
      <p class="kicker">Google</p>
      <h1>${esc(t(lang, "notice_title"))}</h1>
      <p class="notice-copy">${esc(t(lang, "notice_body"))}</p>
      <div class="login-stack">
        <a class="btn btn-line" href="/auth/line/start?next=/apply">${esc(t(lang, "notice_line"))}</a>
        <a class="btn btn-google" href="/auth/google/start?next=/apply">${esc(t(lang, "notice_google"))}</a>
      </div>
    </div>
  </div></section>`;
  return shell({ ...opts, title: t(lang, "notice_title"), body });
}

function bannerFor(lang: Lang, code: string | null, character: string | null): string {
  if (!code) return "";
  const mb = MAX_PHOTO_BYTES / (1024 * 1024);
  const min = character === "pet" ? PET_MIN : PERSON_MIN;
  const text =
    code === "too_few"
      ? t(lang, "photo_few", { min })
      : code === "too_many"
        ? t(lang, "photo_many", { max: MAX_PHOTOS })
        : code === "bad_type" || code === "empty"
          ? t(lang, "photo_type")
          : code === "bad_size"
            ? t(lang, "photo_size", { mb })
            : code === "submitted"
              ? t(lang, "submitted")
              : isErrorKey(code)
                ? t(lang, code)
                : "";
  if (!text) return "";
  const kind = code === "submitted" ? "banner-ok" : "banner-bad";
  return `<p id="form-error" class="banner ${kind}" role="status">${esc(text)}</p>`;
}

function consultHref(lang: Lang, code: string | null | undefined): string {
  if (!code) return "";
  return lineConsultUrl(t(lang, "consult_message", { code }));
}

function consultCard(lang: Lang, code: string | null | undefined): string {
  const href = consultHref(lang, code);
  if (!href || !code) return "";
  return `<div class="consult-card">
    <p>${esc(t(lang, "consult_hint"))}</p>
    <p class="consult-code"><code>${esc(code)}</code></p>
    <a class="btn btn-line btn-block" href="${esc(href)}">${esc(t(lang, "consult_line"))}</a>
  </div>`;
}

function consultLink(lang: Lang, code: string | null | undefined): string {
  const href = consultHref(lang, code);
  if (!href) return "";
  return `<a class="btn btn-line consult-link" href="${esc(href)}">${esc(t(lang, "consult_line"))}</a>`;
}

function isErrorKey(code: string): code is Key {
  return [
    "err_auth",
    "err_csrf",
    "err_character",
    "err_count",
    "err_langs",
    "err_contact",
    "err_consent",
    "err_style",
    "err_notes",
    "err_generic",
    "err_upload",
  ].includes(code);
}

/** Recipient name shown on the QR pay panel, masked (one letter hidden per word). Never render the full name. */
export const QR_PAY_RECIPIENT_MASKED = "*in*oo S*o";
export const QR_PAY_IMAGE = "/pay/qr-pay.webp";

function qrPaySection(lang: Lang, app: ApplicationRow | undefined): string {
  if (!app) return "";
  const code = app.public_code;
  return `<section class="card qrpay" id="qr-pay" aria-labelledby="qr-pay-title">
    <h2 id="qr-pay-title">${esc(t(lang, "qrpay_title"))}</h2>
    <div class="qrpay-methods">
      <details class="qrpay-option">
        <summary class="btn btn-primary btn-block qrpay-qr-btn">${esc(t(lang, "qrpay_qr"))}</summary>
        <div class="qrpay-detail" id="qr-pay-detail">
          <img class="qrpay-image" src="${QR_PAY_IMAGE}" alt="${esc(t(lang, "qrpay_alt"))}" width="1308" height="1460" loading="lazy" decoding="async">
          <dl class="pay-list qrpay-info">
            <div><dt>${esc(t(lang, "qrpay_recipient"))}</dt><dd class="qrpay-recipient">${esc(QR_PAY_RECIPIENT_MASKED)}</dd></div>
            <div><dt>${esc(t(lang, "qrpay_amount"))}</dt><dd class="qrpay-amount">${esc(formatBaht(lang, app.price_baht))}</dd></div>
            ${code ? `<div><dt>${esc(t(lang, "qrpay_code"))}</dt><dd><code>${esc(code)}</code></dd></div>` : ""}
          </dl>
          <p class="qrpay-instruction">${esc(t(lang, "qrpay_instruction"))}</p>
          ${consultLink(lang, code)}
        </div>
      </details>
      <button type="button" class="btn btn-block qrpay-disabled" disabled aria-disabled="true">${esc(t(lang, "qrpay_bank"))} <small class="qrpay-soon">${esc(t(lang, "qrpay_soon"))}</small></button>
    </div>
  </section>`;
}

export function applyPage(opts: {
  lang: Lang;
  path: string;
  user: UserRow;
  isAdmin: boolean;
  csrf: string;
  applications: ApplicationRow[];
  staged: { photo: PhotoRow; url: string }[];
  notice: string | null;
  character: string | null;
}): string {
  const { lang, user } = opts;
  const mb = MAX_PHOTO_BYTES / (1024 * 1024);
  const name = user.display_name || t(lang, "member");
  const provider = user.provider === "line" ? t(lang, "account_line") : t(lang, "account_google");
  const counts = STICKER_COUNTS.map(
    (count) =>
      `<label class="choice"><input type="radio" name="sticker_count" value="${count}" data-count ${count === 8 ? "checked" : ""}><span>${esc(formatCount(lang, count))}</span></label>`,
  ).join("");
  const thumbs = opts.staged
    .map(
      (item) => `<li>
        <img src="${esc(item.url)}" alt="">
        <input type="hidden" name="photo_ids" value="${esc(item.photo.id)}">
        <button type="submit" formaction="/apply/photos/remove" formnovalidate name="remove_photo_id" value="${esc(item.photo.id)}">${esc(t(lang, "remove_photo"))}</button>
      </li>`,
    )
    .join("");
  const apps = opts.applications.length
    ? `<ul class="app-list">${opts.applications
        .map(
          (app) => `<li class="app-card">
            <div class="app-top">${statusBadge(lang, app.status)}<time>${esc(formatWhen(lang, app.created_at))}</time></div>
            <p>${esc(app.character_type === "pet" ? t(lang, "apply_pet") : t(lang, "apply_person"))} · ${esc(formatCount(lang, app.sticker_count))} · ${esc(formatBaht(lang, app.price_baht))}</p>
            ${consultLink(lang, app.public_code)}
          </li>`,
        )
        .join("")}</ul>`
    : `<p class="note">${esc(t(lang, "your_empty"))}</p>`;
  const body = `<section class="section"><div class="wrap form-wrap">
    <p class="kicker">${esc(provider)}</p>
    <h1>${esc(t(lang, "apply_title"))}</h1>
    <p class="lede">${esc(t(lang, "hello", { name }))}</p>
    <p class="note">${esc(t(lang, "account_id"))}: <code>${esc(user.provider_user_id)}</code></p>
    <p>${esc(t(lang, "apply_lead"))}</p>
    ${bannerFor(lang, opts.notice, opts.character)}
    ${opts.notice === "submitted" ? consultCard(lang, opts.applications[0]?.public_code) : ""}
    ${opts.notice === "submitted" ? qrPaySection(lang, opts.applications[0]) : ""}
    <form id="apply-form" class="card form js-price" method="post" action="/apply" enctype="multipart/form-data">
      <input type="hidden" name="csrf" value="${esc(opts.csrf)}">
      <fieldset>
        <legend>${esc(t(lang, "apply_character"))}</legend>
        <div class="choices">
          <label class="choice"><input type="radio" name="character_type" value="person" checked><span>${esc(t(lang, "apply_person"))}</span></label>
          <label class="choice"><input type="radio" name="character_type" value="pet"><span>${esc(t(lang, "apply_pet"))}</span></label>
        </div>
      </fieldset>
      <fieldset class="js-uploader"
        data-csrf="${esc(opts.csrf)}"
        data-person-min="${PERSON_MIN}"
        data-person-best="${PERSON_RECOMMENDED}"
        data-pet-min="${PET_MIN}"
        data-max="${MAX_PHOTOS}"
        data-max-bytes="${MAX_PHOTO_BYTES}"
        data-msg-few="${esc(t(lang, "photo_few", { min: "{min}" }))}"
        data-msg-many="${esc(t(lang, "photo_many", { max: MAX_PHOTOS }))}"
        data-msg-type="${esc(t(lang, "photo_type"))}"
        data-msg-size="${esc(t(lang, "photo_size", { mb }))}"
        data-msg-ok="${esc(t(lang, "photo_ok", { count: "{count}" }))}"
        data-msg-uploading="${esc(t(lang, "photo_uploading", { done: "{done}", total: "{total}" }))}"
        data-msg-fail="${esc(t(lang, "photo_fail"))}"
        data-msg-best="${esc(t(lang, "photo_recommend", { best: PERSON_RECOMMENDED }))}"
        data-remove-label="${esc(t(lang, "remove_photo"))}">
        <legend>${esc(t(lang, "apply_photos"))}</legend>
        <ul class="rules">
          <li>${esc(t(lang, "photos_person", { min: PERSON_MIN, best: PERSON_RECOMMENDED }))}</li>
          <li>${esc(t(lang, "photos_pet", { min: PET_MIN }))}</li>
          <li>${esc(t(lang, "photos_max", { max: MAX_PHOTOS }))}</li>
          <li>${esc(t(lang, "photos_types", { mb }))}</li>
        </ul>
        ${opts.staged.length ? `<p class="field-label">${esc(t(lang, "staged_title"))}</p>` : ""}
        <ul class="thumbs js-thumbs">${thumbs}</ul>
        <label class="file-pick">${esc(t(lang, "photo_pick"))}
          <input class="js-files" type="file" name="photos" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" multiple>
        </label>
        <p class="js-photo-status note" role="status"></p>
      </fieldset>
      <fieldset>
        <legend>${esc(t(lang, "apply_count"))}</legend>
        <div class="choices">${counts}</div>
      </fieldset>
      <label class="switch"><input class="js-animated" type="checkbox" name="animated" value="1"><span>${esc(t(lang, "apply_animated"))}</span></label>
      <p class="note">${esc(t(lang, "apply_animated_hint", { a8: formatBaht(lang, ANIMATED_ADDON[8]), a16: formatBaht(lang, ANIMATED_ADDON[16]), a24: formatBaht(lang, ANIMATED_ADDON[24]), a32: formatBaht(lang, ANIMATED_ADDON[32]) }))}</p>
      <label class="field">${esc(t(lang, "apply_langs"))}
        <input class="js-langs" type="number" name="extra_caption_languages" min="0" max="${MAX_EXTRA_LANGUAGES}" value="0" inputmode="numeric">
      </label>
      <p class="note">${esc(t(lang, "apply_langs_hint", { price: formatBaht(lang, EXTRA_LANGUAGE_BAHT), max: MAX_EXTRA_LANGUAGES }))}</p>
      <label class="field">${esc(t(lang, "apply_style"))} <span class="optional">${esc(t(lang, "optional"))}</span>
        <input type="text" name="style_preference" maxlength="200" placeholder="${esc(DEFAULT_STYLE)}">
      </label>
      <label class="field">${esc(t(lang, "apply_notes"))} <span class="optional">${esc(t(lang, "optional"))}</span>
        <textarea name="notes" maxlength="2000" rows="4" placeholder="${esc(t(lang, "apply_notes_ph"))}"></textarea>
      </label>
      <fieldset>
        <legend>${esc(t(lang, "apply_contact"))}</legend>
        <p class="note">${esc(t(lang, "apply_contact_hint"))}</p>
        <label class="field">${esc(t(lang, "apply_line"))}<input type="text" name="contact_line_id" maxlength="80" autocomplete="username"></label>
        <label class="field">${esc(t(lang, "apply_phone"))}<input type="tel" name="contact_phone" maxlength="80" autocomplete="tel"></label>
      </fieldset>
      <div class="price-box">
        <p>${esc(t(lang, "apply_price"))}</p>
        <p class="js-break breakdown"></p>
        <p class="js-total total">${esc(formatBaht(lang, BASE_PRICE[8]))}</p>
      </div>
      <fieldset>
        <legend>${esc(t(lang, "consent_title"))}</legend>
        ${check("consent_portrait", t(lang, "consent_portrait"))}
        ${check("consent_rights", t(lang, "consent_rights"))}
        ${check("consent_copyright", t(lang, "consent_copyright"))}
        ${check("consent_no_refund", t(lang, "consent_refund"))}
        ${check("consent_ownership", t(lang, "consent_ownership"))}
      </fieldset>
      <button class="btn btn-primary btn-block" type="submit">${esc(t(lang, "apply_submit"))}</button>
    </form>
    <h2>${esc(t(lang, "your_title"))}</h2>
    ${apps}
  </div></section>`;
  return shell({ ...opts, title: t(lang, "apply_title"), body });
}

const NOTIFY_LINE = /^(unset|token|recipients|[0-9]{1,3}(,[0-9]{1,3})*)$/;

function notifyBanner(lang: Lang, notice: string | null, line: string | null): string {
  if (notice === "notify_csrf") return `<p class="banner banner-bad">${esc(t(lang, "admin_notify_csrf"))}</p>`;
  if (notice !== "notify") return "";
  const value = line && NOTIFY_LINE.test(line) ? line : "";
  if (value === "unset") return `<p class="banner banner-bad">${esc(t(lang, "admin_notify_unset"))}</p>`;
  if (value === "token") return `<p class="banner banner-bad">${esc(t(lang, "admin_notify_token"))}</p>`;
  if (value === "recipients" || !value) return `<p class="banner banner-bad">${esc(t(lang, "admin_notify_recipients"))}</p>`;
  const ok = value.split(",").every((status) => status === "200");
  const key = ok ? "admin_notify_ok" : "admin_notify_bad";
  const kind = ok ? "banner-ok" : "banner-bad";
  return `<p class="banner ${kind}">${esc(t(lang, key, { status: value }))}</p>`;
}

function check(name: string, label: string): string {
  return `<label class="check"><input type="checkbox" name="${name}" value="1"><span>${esc(label)}</span></label>`;
}

export function statusBadge(lang: Lang, status: string): string {
  const known = (Object.keys(STATUS_KO) as Status[]).find((item) => item === status);
  if (!known) return `<span class="badge">${esc(status)}</span>`;
  return `<span class="badge badge-${known}">${esc(statusText(lang, known))}</span>`;
}

export function adminListPage(opts: {
  lang: Lang;
  path: string;
  user: UserRow;
  isAdmin: boolean;
  csrf: string;
  rows: ApplicationRow[];
  filters: { status: string; characterType: string; q: string };
  notice: string | null;
  notifyLine?: string | null;
}): string {
  const { lang } = opts;
  const statusOptions = ["", ...Object.keys(STATUS_KO)]
    .map((status) => {
      const label = status === "" ? t(lang, "admin_all") : statusText(lang, status as Status);
      const selected = status === opts.filters.status ? " selected" : "";
      return `<option value="${esc(status)}"${selected}>${esc(label)}</option>`;
    })
    .join("");
  const typeOptions = ["", "person", "pet"]
    .map((type) => {
      const label = type === "" ? t(lang, "admin_all") : type === "pet" ? t(lang, "apply_pet") : t(lang, "apply_person");
      const selected = type === opts.filters.characterType ? " selected" : "";
      return `<option value="${esc(type)}"${selected}>${type === "" ? esc(label) : esc(label)}</option>`;
    })
    .join("");
  const exportUrl = `/admin/export.csv?status=${encodeURIComponent(opts.filters.status)}&type=${encodeURIComponent(opts.filters.characterType)}&q=${encodeURIComponent(opts.filters.q)}`;
  const cards = opts.rows.length
    ? `<ul class="app-list">${opts.rows
        .map((row) => {
          const who = row.display_name || row.email || t(lang, "member");
          const kind = row.character_type === "pet" ? t(lang, "apply_pet") : t(lang, "apply_person");
          return `<li class="app-card">
            <div class="app-top">${statusBadge(lang, row.status)}<time>${esc(formatWhen(lang, row.created_at))}</time></div>
            <p class="who">${esc(who)}</p>
            <p class="note">${esc(row.email ?? "")}</p>
            <p>${esc(kind)} · ${esc(formatCount(lang, row.sticker_count))} · ${row.animated ? esc(t(lang, "admin_animated_yes")) : esc(t(lang, "static_label"))} · ${esc(formatBaht(lang, row.price_baht))}</p>
            <a class="btn btn-ghost" href="/admin/applications/${esc(row.id)}">${esc(t(lang, "open_detail"))}</a>
          </li>`;
        })
        .join("")}</ul>`
    : `<p class="note">${esc(t(lang, "admin_empty"))}</p>`;
  const saved = opts.notice === "saved" ? `<p class="banner banner-ok">${esc(t(lang, "admin_saved"))}</p>` : "";
  const body = `<section class="section"><div class="wrap">
    <h1>${esc(t(lang, "admin_title"))}</h1>
    <p class="note">${esc(t(lang, "admin_lead"))}</p>
    ${saved}
    ${notifyBanner(lang, opts.notice, opts.notifyLine ?? null)}
    <form class="filters card" method="get" action="/admin">
      <label class="field">${esc(t(lang, "admin_search"))}<input type="search" name="q" value="${esc(opts.filters.q)}" placeholder="${esc(t(lang, "admin_search_ph"))}"></label>
      <label class="field">${esc(t(lang, "admin_status"))}<select name="status">${statusOptions}</select></label>
      <label class="field">${esc(t(lang, "admin_type"))}<select name="type">${typeOptions}</select></label>
      <button class="btn btn-primary" type="submit">${esc(t(lang, "admin_filter"))}</button>
      <a class="btn btn-ghost" href="${esc(exportUrl)}">${esc(t(lang, "admin_export"))}</a>
    </form>
    <form class="notify-test" method="post" action="/admin/notify-test">
      <input type="hidden" name="csrf" value="${esc(opts.csrf)}">
      <button class="btn btn-ghost" type="submit">${esc(t(lang, "admin_notify_test"))}</button>
    </form>
    ${cards}
  </div></section>`;
  return shell({ ...opts, title: t(lang, "admin_title"), body });
}

export function adminDetailPage(opts: {
  lang: Lang;
  path: string;
  user: UserRow;
  isAdmin: boolean;
  csrf: string;
  app: ApplicationRow;
  photos: { photo: PhotoRow; url: string }[];
  notice: string | null;
}): string {
  const { lang, app } = opts;
  const next = nextStatuses(app.status);
  const notice =
    opts.notice === "saved"
      ? `<p class="banner banner-ok">${esc(t(lang, "admin_saved"))}</p>`
      : opts.notice === "transition"
        ? `<p class="banner banner-bad">${esc(t(lang, "admin_bad_transition"))}</p>`
        : "";
  const statusForm = next.length
    ? `<form method="post" action="/admin/applications/${esc(app.id)}/status" class="card form">
        <input type="hidden" name="csrf" value="${esc(opts.csrf)}">
        <label class="field">${esc(t(lang, "admin_next"))}
          <select name="status">${next.map((status) => `<option value="${status}">${esc(statusText(lang, status))}</option>`).join("")}</select>
        </label>
        <button class="btn btn-primary" type="submit">${esc(t(lang, "admin_save_status"))}</button>
      </form>`
    : `<p class="note">${esc(t(lang, "admin_terminal"))}</p>`;
  const photos = opts.photos.length
    ? `<ul class="photo-grid">${opts.photos
        .map(
          (item) =>
            `<li><a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer"><img src="${esc(item.url)}" alt=""></a></li>`,
        )
        .join("")}</ul>`
    : `<p class="note">${esc(t(lang, "admin_none_photos"))}</p>`;
  const kind = app.character_type === "pet" ? t(lang, "apply_pet") : t(lang, "apply_person");
  const body = `<section class="section"><div class="wrap form-wrap">
    <p><a href="/admin">${esc(t(lang, "admin_back"))}</a></p>
    <h1>${esc(t(lang, "admin_detail"))}</h1>
    ${notice}
    <div class="card detail">
      <p>${statusBadge(lang, app.status)}</p>
      <dl class="pay-list">
        <div><dt>${esc(t(lang, "admin_applicant"))}</dt><dd>${esc(app.display_name || t(lang, "member"))}</dd></div>
        <div><dt>${esc(t(lang, "admin_email"))}</dt><dd>${esc(app.email || "—")}</dd></div>
        <div><dt>${esc(t(lang, "account_id"))}</dt><dd><code>${esc(app.provider || "")} ${esc(app.provider_user_id || "")}</code></dd></div>
        <div><dt>${esc(t(lang, "apply_character"))}</dt><dd>${esc(kind)} · ${esc(formatCount(lang, app.sticker_count))} · ${app.animated ? esc(t(lang, "admin_animated_yes")) : esc(t(lang, "admin_animated_no"))}</dd></div>
        <div><dt>${esc(t(lang, "apply_langs"))}</dt><dd>${esc(t(lang, "admin_langs", { n: app.extra_caption_languages }))}</dd></div>
        <div><dt>${esc(t(lang, "admin_price"))}</dt><dd>${esc(formatBaht(lang, app.price_baht))}</dd></div>
        <div><dt>${esc(t(lang, "admin_style"))}</dt><dd>${esc(app.style_preference)}</dd></div>
        <div><dt>${esc(t(lang, "admin_notes"))}</dt><dd>${esc(app.notes || "—")}</dd></div>
        <div><dt>${esc(t(lang, "admin_contact"))}</dt><dd>${esc([app.contact_line_id, app.contact_phone].filter(Boolean).join(" · ") || "—")}</dd></div>
        <div><dt>${esc(t(lang, "admin_created"))}</dt><dd>${esc(formatWhen(lang, app.created_at))}</dd></div>
      </dl>
    </div>
    ${statusForm}
    <form method="post" action="/admin/applications/${esc(app.id)}/memo" class="card form">
      <input type="hidden" name="csrf" value="${esc(opts.csrf)}">
      <label class="field">${esc(t(lang, "admin_memo"))}
        <textarea name="admin_memo" maxlength="2000" rows="4" placeholder="${esc(t(lang, "admin_memo_ph"))}">${esc(app.admin_memo || "")}</textarea>
      </label>
      <button class="btn btn-ghost" type="submit">${esc(t(lang, "admin_save_memo"))}</button>
    </form>
    <h2>${esc(t(lang, "admin_photos"))}</h2>
    ${photos}
  </div></section>`;
  return shell({ ...opts, title: t(lang, "admin_detail"), body });
}

export function forbiddenPage(opts: {
  lang: Lang;
  path: string;
  user: UserRow | null;
  isAdmin: boolean;
  csrf: string | null;
}): string {
  const body = `<section class="section"><div class="wrap narrow"><h1>${esc(t(opts.lang, "admin_forbidden"))}</h1></div></section>`;
  return shell({ ...opts, title: t(opts.lang, "admin_forbidden"), body });
}

export function messagePage(opts: {
  lang: Lang;
  path: string;
  user: UserRow | null;
  isAdmin: boolean;
  csrf: string | null;
  text: string;
  title?: string;
}): string {
  const body = `<section class="section"><div class="wrap narrow"><h1>${esc(opts.title || t(opts.lang, "err_generic"))}</h1><p>${esc(opts.text)}</p></div></section>`;
  return shell({ ...opts, title: opts.title || t(opts.lang, "err_generic"), body });
}
