/**
 * Version of the pre-order notice (/policy) and its consent checkbox.
 * Bump this date whenever the wording or the five rules change.
 * It is stored with every order next to the time the customer agreed.
 */
export const POLICY_VERSION = "2026-12-16";

/** Every box on the order form. consent_policy is the box that links to /policy. */
export const CONSENT_FIELDS = [
  "consent_policy",
  "consent_portrait",
  "consent_rights",
  "consent_copyright",
  "consent_no_refund",
  "consent_ownership",
] as const;

/** Server-side check: an order without every box ticked is rejected, whatever the browser did. */
export function hasAllConsents(form: FormData): boolean {
  for (const name of CONSENT_FIELDS) {
    const value = form.get(name);
    if (value !== "1" && value !== "on") return false;
  }
  return true;
}
