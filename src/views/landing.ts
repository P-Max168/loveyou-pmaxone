import {
  formatBaht,
  formatCount,
  t,
  type Lang,
} from "../i18n.ts";
import {
  ANIMATED_ADDON,
  BASE_PRICE,
  EXTRA_LANGUAGE_BAHT,
  EXTRA_REVISION_BAHT,
  INCLUDED_REVISIONS,
  LINE_OA_URL,
  MAX_EXTRA_LANGUAGES,
  STICKER_COUNTS,
  quote,
} from "../pricing.ts";
import { MAX_PHOTO_BYTES, MAX_PHOTOS, PERSON_MIN, PERSON_RECOMMENDED, PET_MIN } from "../photos.ts";
import { esc, layout } from "./layout.ts";

export type PaymentInfo = {
  bank?: string;
  name?: string;
  number?: string;
  prompt?: string;
};

function payValue(lang: Lang, value: string | undefined, envName: string): string {
  const shown = value?.trim();
  if (shown) return esc(shown);
  return `<span class="unset">${esc(t(lang, "pay_unset", { name: envName }))}</span>`;
}

export function landingPage(opts: {
  lang: Lang;
  path: string;
  user: { displayName: string | null } | null;
  isAdmin: boolean;
  csrf: string | null;
  payment: PaymentInfo;
}): string {
  const { lang } = opts;
  const mb = MAX_PHOTO_BYTES / (1024 * 1024);
  const step = ANIMATED_ADDON[16] - ANIMATED_ADDON[8];
  const lines = STICKER_COUNTS.map((count) => `${formatCount(lang, count)} ${formatBaht(lang, BASE_PRICE[count])}`).join(", ");
  const example = quote({ stickerCount: 16, animated: true, extraCaptionLanguages: 1 });
  const exampleTotal = example.ok ? formatBaht(lang, example.total) : "";
  const countsHead = STICKER_COUNTS.map((count) => `<th scope="col">${esc(formatCount(lang, count))}</th>`).join("");
  const baseCells = STICKER_COUNTS.map((count) => `<td>${esc(formatBaht(lang, BASE_PRICE[count]))}</td>`).join("");
  const animCells = STICKER_COUNTS.map((count) => `<td>+${esc(formatBaht(lang, ANIMATED_ADDON[count]))}</td>`).join("");
  const countChoices = STICKER_COUNTS.map(
    (count) =>
      `<label class="choice"><input type="radio" name="preview_count" value="${count}" data-count ${count === 8 ? "checked" : ""}><span>${esc(formatCount(lang, count))}</span></label>`,
  ).join("");

  const body = `
  <section class="hero">
    <div class="wrap hero-grid">
      <div>
        <p class="kicker">${esc(t(lang, "hero_kicker"))}</p>
        <h1>${esc(t(lang, "hero_title"))}</h1>
        <p class="lede">${esc(t(lang, "hero_sub"))}</p>
        <div class="hero-actions">
          <a class="btn btn-primary" href="/apply">${esc(t(lang, "hero_cta"))}</a>
          <a class="btn btn-ghost" href="#pricing">${esc(t(lang, "hero_secondary"))}</a>
        </div>
        <p class="chip">${esc(t(lang, "hero_chip", { price: formatBaht(lang, BASE_PRICE[8]) }))}</p>
      </div>
      <figure class="hero-figure">
        <img src="/examples/person-set.svg" alt="${esc(t(lang, "examples_person"))}" width="640" height="640">
      </figure>
    </div>
  </section>
  <section class="section" id="how">
    <div class="wrap">
      <h2>${esc(t(lang, "how_title"))}</h2>
      <ol class="steps">
        <li><span>1</span><h3>${esc(t(lang, "how_1_t"))}</h3><p>${esc(t(lang, "how_1_b"))}</p></li>
        <li><span>2</span><h3>${esc(t(lang, "how_2_t"))}</h3><p>${esc(t(lang, "how_2_b"))}</p></li>
        <li><span>3</span><h3>${esc(t(lang, "how_3_t"))}</h3><p>${esc(t(lang, "how_3_b"))}</p></li>
        <li><span>4</span><h3>${esc(t(lang, "how_4_t"))}</h3><p>${esc(t(lang, "how_4_b"))}</p></li>
      </ol>
    </div>
  </section>
  <section class="section section-alt" id="examples">
    <div class="wrap">
      <h2>${esc(t(lang, "examples_title"))}</h2>
      <p class="note">${esc(t(lang, "examples_note"))}</p>
      <div class="examples">
        <figure class="example">
          <img src="/examples/person-set.svg" alt="${esc(t(lang, "examples_person"))}" width="640" height="640">
          <figcaption>${esc(t(lang, "examples_person"))}</figcaption>
        </figure>
        <figure class="example">
          <img src="/examples/pet-set.svg" alt="${esc(t(lang, "examples_pet"))}" width="640" height="640">
          <figcaption>${esc(t(lang, "examples_pet"))}</figcaption>
        </figure>
        <figure class="example">
          <video controls playsinline preload="metadata" poster="/examples/animated-poster.svg">
            <source src="/examples/animated-preview.mp4" type="video/mp4">
          </video>
          <figcaption>${esc(t(lang, "examples_video"))}</figcaption>
        </figure>
      </div>
    </div>
  </section>
  <section class="section" id="pricing">
    <div class="wrap">
      <h2>${esc(t(lang, "price_title"))}</h2>
      <p class="note">${esc(t(lang, "price_lead"))}</p>
      <div class="table-scroll">
        <table class="price">
          <caption class="sr">${esc(t(lang, "price_title"))}</caption>
          <thead><tr><th scope="col">${esc(t(lang, "price_col_item"))}</th>${countsHead}</tr></thead>
          <tbody>
            <tr><th scope="row">${esc(t(lang, "price_row_base"))}</th>${baseCells}</tr>
            <tr><th scope="row">${esc(t(lang, "price_row_animated"))}</th>${animCells}</tr>
            <tr><th scope="row">${esc(t(lang, "price_row_lang"))}</th><td colspan="4">${esc(t(lang, "price_per_lang", { price: formatBaht(lang, EXTRA_LANGUAGE_BAHT) }))}</td></tr>
          </tbody>
        </table>
      </div>
      <p class="note">${esc(t(lang, "price_no40"))}</p>
      <p class="note">${esc(t(lang, "price_included", { price: formatBaht(lang, BASE_PRICE[8]) }))}</p>
      <div class="calc js-price card">
        <h3>${esc(t(lang, "calc_title"))}</h3>
        <p class="field-label">${esc(t(lang, "calc_count"))}</p>
        <div class="choices">${countChoices}</div>
        <label class="switch"><input class="js-animated" type="checkbox"><span>${esc(t(lang, "calc_animated"))}</span></label>
        <label class="field">${esc(t(lang, "calc_langs"))}
          <input class="js-langs" type="number" min="0" max="${MAX_EXTRA_LANGUAGES}" value="0" inputmode="numeric">
        </label>
        <p class="js-break breakdown"></p>
        <p class="js-total total">${esc(formatBaht(lang, BASE_PRICE[8]))}</p>
      </div>
      <p class="note">${esc(t(lang, "price_example"))}: ${esc(formatCount(lang, 16))} + ${esc(t(lang, "calc_animated"))} + ${esc(t(lang, "calc_lang_part"))} 1 = <strong>${esc(exampleTotal)}</strong></p>
    </div>
  </section>
  <section class="section section-alt" id="timeline">
    <div class="wrap">
      <h2>${esc(t(lang, "time_title"))}</h2>
      <ul class="timeline">
        <li><strong>${esc(t(lang, "time_draft"))}</strong><span>${esc(t(lang, "time_draft_v"))}</span></li>
        <li><strong>${esc(t(lang, "time_rev"))}</strong><span>${esc(t(lang, "time_rev_v"))}</span></li>
        <li><strong>${esc(t(lang, "time_review"))}</strong><span>${esc(t(lang, "time_review_v"))}</span></li>
      </ul>
    </div>
  </section>
  <section class="section" id="photos">
    <div class="wrap">
      <h2>${esc(t(lang, "photos_title"))}</h2>
      <ul class="rules">
        <li>${esc(t(lang, "photos_person", { min: PERSON_MIN, best: PERSON_RECOMMENDED }))}</li>
        <li>${esc(t(lang, "photos_pet", { min: PET_MIN }))}</li>
        <li>${esc(t(lang, "photos_max", { max: MAX_PHOTOS }))}</li>
        <li>${esc(t(lang, "photos_types", { mb }))}</li>
      </ul>
      <p class="note">${esc(t(lang, "photos_tip"))}</p>
      <p class="note">${esc(t(lang, "photos_phone"))}</p>
    </div>
  </section>
  <section class="section section-alt" id="captions">
    <div class="wrap split">
      <div>
        <h2>${esc(t(lang, "captions_title"))}</h2>
        <p>${esc(t(lang, "captions_body"))}</p>
      </div>
      <figure class="example">
        <img src="/examples/caption-sample.svg" alt="${esc(t(lang, "examples_caption"))}" width="640" height="640">
        <figcaption>${esc(t(lang, "examples_caption"))}</figcaption>
      </figure>
    </div>
  </section>
  <section class="section" id="revision">
    <div class="wrap">
      <h2>${esc(t(lang, "rev_title"))}</h2>
      <p>${esc(t(lang, "rev_body", { included: INCLUDED_REVISIONS, fee: EXTRA_REVISION_BAHT }))}</p>
      <p>${esc(t(lang, "rev_keep"))}</p>
    </div>
  </section>
  <section class="section section-alt" id="payment">
    <div class="wrap">
      <h2>${esc(t(lang, "pay_title"))}</h2>
      <p>${esc(t(lang, "pay_body"))}</p>
      <dl class="pay-list">
        <div><dt>${esc(t(lang, "pay_bank"))}</dt><dd>${payValue(lang, opts.payment.bank, "PAYMENT_BANK_NAME")}</dd></div>
        <div><dt>${esc(t(lang, "pay_name"))}</dt><dd>${payValue(lang, opts.payment.name, "PAYMENT_ACCOUNT_NAME")}</dd></div>
        <div><dt>${esc(t(lang, "pay_number"))}</dt><dd>${payValue(lang, opts.payment.number, "PAYMENT_ACCOUNT_NUMBER")}</dd></div>
        <div><dt>${esc(t(lang, "pay_prompt"))}</dt><dd>${payValue(lang, opts.payment.prompt, "PAYMENT_PROMPTPAY_ID")}</dd></div>
      </dl>
    </div>
  </section>
  <section class="section" id="rights">
    <div class="wrap">
      <h2>${esc(t(lang, "rights_title"))}</h2>
      <ul class="rules">
        <li>${esc(t(lang, "rights_portrait"))}</li>
        <li>${esc(t(lang, "rights_grant"))}</li>
        <li>${esc(t(lang, "rights_copy"))}</li>
        <li>${esc(t(lang, "rights_ban"))}</li>
        <li>${esc(t(lang, "rights_refund"))}</li>
        <li>${esc(t(lang, "price_included", { price: formatBaht(lang, BASE_PRICE[8]) }))}</li>
      </ul>
      <p><a href="${esc(LINE_OA_URL)}" target="_blank" rel="noopener noreferrer">LINE @499ojibh</a></p>
    </div>
  </section>
  <section class="section section-alt" id="faq">
    <div class="wrap">
      <h2>${esc(t(lang, "faq_title"))}</h2>
      <div class="faq">
        ${faq(lang, "faq_q1", t(lang, "faq_a1", { lines, anim8: formatBaht(lang, ANIMATED_ADDON[8]), step: formatBaht(lang, step), langFee: formatBaht(lang, EXTRA_LANGUAGE_BAHT) }))}
        ${faq(lang, "faq_q2", t(lang, "faq_a2"))}
        ${faq(lang, "faq_q3", t(lang, "faq_a3", { included: INCLUDED_REVISIONS, fee: EXTRA_REVISION_BAHT }))}
        ${faq(lang, "faq_q4", t(lang, "faq_a4"))}
        ${faq(lang, "faq_q5", t(lang, "faq_a5"))}
        ${faq(lang, "faq_q6", t(lang, "faq_a6"))}
        ${faq(lang, "faq_q7", t(lang, "faq_a7"))}
      </div>
    </div>
  </section>
  <section class="section cta-band">
    <div class="wrap">
      <h2>${esc(t(lang, "cta_title"))}</h2>
      <p>${esc(t(lang, "cta_body"))}</p>
      <a class="btn btn-primary" href="/apply">${esc(t(lang, "cta_button"))}</a>
    </div>
  </section>`;

  return layout({
    lang,
    title: `${t(lang, "hero_title")} · LoveYou`,
    description: t(lang, "meta_desc"),
    path: opts.path,
    user: opts.user,
    isAdmin: opts.isAdmin,
    csrf: opts.csrf,
    body,
    sticky: true,
  });
}

function faq(lang: Lang, question: "faq_q1" | "faq_q2" | "faq_q3" | "faq_q4" | "faq_q5" | "faq_q6" | "faq_q7", answer: string): string {
  return `<details><summary>${esc(t(lang, question))}</summary><p>${esc(answer)}</p></details>`;
}
