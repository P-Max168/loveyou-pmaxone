/** Crockford-like alphabet: no 0/O/1/I, so a code read from a chat is unambiguous. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const CODE_RE = /LY-[A-HJ-NP-Z2-9]{8}/g;

/** Official account @499ojibh. The path matches LINE's oaMessage deep link. */
export const LINE_OA_CONSULT_PREFIX = "https://line.me/R/oaMessage/@499ojibh/";

export function newOrderCode(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let code = "LY-";
  for (const byte of bytes) code += ALPHABET[byte % ALPHABET.length];
  return code;
}

/** Pull order codes out of a customer message. Case-insensitive. Drops duplicates. */
export function orderCodesInText(text: string): string[] {
  const upper = text.toUpperCase();
  const found: string[] = [];
  const seen = new Set<string>();
  for (const match of upper.matchAll(CODE_RE)) {
    const code = match[0];
    const index = match.index ?? 0;
    const before = index > 0 ? upper[index - 1] : "";
    const after = upper[index + code.length] ?? "";
    if (before && /[A-Z0-9]/.test(before)) continue;
    if (after && /[A-Z0-9]/.test(after)) continue;
    if (seen.has(code)) continue;
    seen.add(code);
    found.push(code);
  }
  return found;
}

/** Prefilled chat. The message is the only encoded part, and it contains the code. */
export function lineConsultUrl(message: string): string {
  return `${LINE_OA_CONSULT_PREFIX}?${encodeURIComponent(message)}`;
}
