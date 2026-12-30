/**
 * Is this string shaped like an email address?
 *
 * ---------------------------------------------------------------------------
 * What this is for, and the one thing it must not be mistaken for
 * ---------------------------------------------------------------------------
 * The registration form pre-fills the Google Play field with the address on
 * the Eraya account, because for most people the two are the same and typing
 * it again is a chance to typo it. Some Eraya accounts have no address at all
 * -- a phone sign-up leaves `user.email` null -- so the pre-fill needs to ask
 * whether there is anything worth putting in the box.
 *
 * ❗ That is the entire question. This does not say the address exists, that
 * it receives mail, or -- the one that would actually matter here -- that it
 * is a Google account that can reach the Play Store. Eraya has no way to
 * check any of those and the form says so in words next to the field. A
 * pre-filled box is a convenience and must never read as a confirmation.
 *
 * ---------------------------------------------------------------------------
 * Why this is a loose test, deliberately
 * ---------------------------------------------------------------------------
 * The thorough regex for an address is famous for being both enormous and
 * wrong, and a strict one here fails in the worse direction: it would leave
 * the box empty for somebody whose perfectly good address it did not like,
 * and they would never know why. The browser's own `type="email"` validation
 * and then `beta_register`'s check constraint are what actually hold.
 *
 * So: one `@`, something either side of it, a dot in the domain, no spaces.
 * That is enough to tell "an address" from "null" and from the handful of
 * non-address values an identity provider can leave in the field.
 */
export function looksLikeEmailAddress(value: unknown): value is string {
  if (typeof value !== "string") return false;

  const candidate = value.trim();
  if (candidate.length === 0 || candidate.length > 254) return false;
  if (/\s/.test(candidate)) return false;

  return /^[^@]+@[^@.]+(\.[^@.]+)+$/.test(candidate);
}

/**
 * The address to put in the Google Play field, or an empty string.
 *
 * Lower-cased, because `beta_register` lower-cases what it stores and showing
 * somebody `Rahul.Das@Gmail.com` in a box whose value will be recorded as
 * `rahul.das@gmail.com` is a small dishonesty the form can avoid.
 */
export function playEmailPrefill(accountEmail: string | null): string {
  return looksLikeEmailAddress(accountEmail)
    ? accountEmail.trim().toLowerCase()
    : "";
}
