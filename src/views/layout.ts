import { bahtPattern, t, type Lang } from "../i18n.ts";
import { pricingPayload, LINE_OA_ID, LINE_OA_URL } from "../pricing.ts";

export function esc(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function withLang(pathAndQuery: string, lang: Lang): string {
  const url = new URL(pathAndQuery || "/", "https://loveyou.pmaxone.com");
  url.searchParams.set("lang", lang);
  return `${url.pathname}${url.search}`;
}

export function layout(opts: {
  lang: Lang;
  title: string;
  description: string;
  path: string;
  user: { displayName: string | null } | null;
  isAdmin: boolean;
  csrf: string | null;
  body: string;
  sticky?: boolean;
}): string {
  const { lang } = opts;
  const home = opts.path === "/" || opts.path.startsWith("/?");
  const langs: Lang[] = ["th", "ko", "en"];
  const langLinks = langs
    .map((code) => {
      const on = code === lang ? " on" : "";
      return `<a class="lang-link${on}" href="${esc(withLang(opts.path, code))}" lang="${code}" hreflang="${code}">${code.toUpperCase()}</a>`;
    })
    .join("");
  const account = opts.user
    ? `<a class="nav-link" href="/apply">${esc(t(lang, "nav_apply"))}</a>
       ${opts.isAdmin ? `<a class="nav-link" href="/admin">${esc(t(lang, "nav_admin"))}</a>` : ""}
       <form method="post" action="/auth/logout" class="inline-form">
         <input type="hidden" name="csrf" value="${esc(opts.csrf)}">
         <button class="nav-link nav-button" type="submit">${esc(t(lang, "nav_logout"))}</button>
       </form>`
    : `<a class="nav-link" href="/login">${esc(t(lang, "nav_login"))}</a>
       <a class="btn btn-primary nav-cta" href="/apply">${esc(t(lang, "nav_apply"))}</a>`;
  const sticky = opts.sticky
    ? `<a class="sticky-cta" href="/apply">${esc(t(lang, "sticky_cta"))}</a>`
    : "";
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(opts.title)}</title>
  <meta name="description" content="${esc(opts.description)}">
  <meta name="theme-color" content="#fff1e8">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;600;700;800&family=Noto+Sans+Thai:wght@400;600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/css/app.css">
</head>
<body class="${opts.sticky ? "has-sticky" : ""}">
  <header class="site-header">
    <div class="wrap header-inner">
      <a class="logo" href="/">
        <span class="logo-mark" aria-hidden="true">L</span>
        <span class="logo-words"><strong>${esc(t(lang, "brand"))}</strong><small>${esc(t(lang, "brand_by"))}</small></span>
      </a>
      <nav class="lang" aria-label="${esc(t(lang, "lang_label"))}">${langLinks}</nav>
      <nav class="nav" aria-label="main">
        <a class="nav-link${home ? " on" : ""}" href="/">${esc(t(lang, "nav_home"))}</a>
        ${account}
      </nav>
    </div>
  </header>
  <main>${opts.body}</main>
  <footer class="site-footer">
    <div class="wrap footer-inner">
      <p>${esc(t(lang, "footer_blurb"))}</p>
      <a href="${esc(LINE_OA_URL)}" target="_blank" rel="noopener noreferrer">${esc(t(lang, "footer_oa"))} ${esc(LINE_OA_ID)}</a>
      <nav class="footer-links" aria-label="${esc(t(lang, "footer_legal"))}">
        <a href="/policy">${esc(t(lang, "footer_policy"))}</a>
        <a href="/privacy">${esc(t(lang, "footer_privacy"))}</a>
        <a href="/terms">${esc(t(lang, "footer_terms"))}</a>
      </nav>
    </div>
  </footer>
  ${sticky}
  <div id="boot" hidden data-pricing="${esc(JSON.stringify(pricingPayload()))}" data-baht="${esc(bahtPattern(lang))}" data-base="${esc(t(lang, "calc_base"))}" data-anim="${esc(t(lang, "calc_anim_part"))}" data-lang="${esc(t(lang, "calc_lang_part"))}" data-total="${esc(t(lang, "calc_total"))}"></div>
  <script src="/js/app.js"></script>
</body>
</html>`;
}
