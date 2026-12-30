/**
 * Remembering that somebody was on their way to register as a beta tester.
 *
 * ---------------------------------------------------------------------------
 * The journey this exists for
 * ---------------------------------------------------------------------------
 * Somebody taps an Instagram link, reads `/beta-testers`, presses "Register
 * for the programme", and discovers they need an Eraya account. They make
 * one with Google, answer eight onboarding questions, and arrive — on the
 * Eraya home page, with no sign of the programme they set out to join. That
 * was observed in a live walkthrough and it is the whole of what this module
 * fixes.
 *
 * ---------------------------------------------------------------------------
 * ❗ Why this cannot be an open redirect
 * ---------------------------------------------------------------------------
 * The ordinary way to carry a destination across a sign-in is `?next=<url>`,
 * and the ordinary way that goes wrong is that `<url>` turns out to be
 * `https://example.invalid/`, or `//example.invalid`, or a `javascript:` URI,
 * and Eraya's own login page becomes a redirector somebody can point
 * anywhere. Every mitigation for that is a validator, and every validator is
 * a thing that can be written slightly wrong.
 *
 * So no URL is carried. The cookie holds one word from a list of one, and
 * the destination is the constant below — a relative path written in this
 * file, never assembled from anything a request supplied. There is no input
 * that can change where somebody lands, which is a stronger property than
 * any amount of parsing, and it is why `BETA_REGISTER_PATH` is not
 * parameterised even though a second beta destination would be easy to add.
 *
 * `/beta-testers/register` is also the right single destination because that
 * page already sorts out the three cases on arrival: a campaign that is not
 * taking registrations sends somebody to `/beta-testers`, and so does
 * somebody who has already registered — who lands on their dashboard. The
 * auth flow therefore never has to know whether a person is a participant,
 * which keeps a membership lookup out of the sign-in path.
 *
 * ---------------------------------------------------------------------------
 * Why a cookie, and not the URL
 * ---------------------------------------------------------------------------
 * The same reason `source.ts` gives for the recruitment label: the journey
 * crosses `/signup`, an OAuth round trip through Google, possibly a link in
 * an email opened in a different tab, and eight onboarding screens. A query
 * parameter does not survive that, and threading one through would mean
 * editing the most safety-critical routing in the product — the proxy, which
 * clears the query string when it redirects, and has a 10 ms CPU budget it
 * has already been killed by once.
 *
 * A first-party cookie survives it, and this one is deliberately as close in
 * shape to `BETA_SOURCE_COOKIE` as it can be, so there is one pattern here
 * rather than two.
 */

/** The cookie that carries the intention across the sign-up detour. */
export const BETA_INTENT_COOKIE = "eraya_beta_intent";

/**
 * The only value the cookie may hold.
 *
 * A word rather than a path, for the reason set out above. It is matched
 * exactly and anything else is treated as no cookie at all.
 */
export const BETA_INTENT_REGISTER = "register";

/**
 * Twenty-four hours, and the short end was chosen deliberately.
 *
 * The journey this covers is minutes long: read the page, make an account,
 * answer the questions. The one slow case is somebody who abandons onboarding
 * and comes back, and a day is generous for that. The cost of going longer is
 * paid by a different person entirely — somebody who looked at the programme,
 * decided against it, and signs in a fortnight later to use Eraya, only to be
 * put in front of a registration form they already turned down. The brief for
 * this change says ordinary journeys must be unchanged, and a long-lived
 * intent cookie is precisely how that promise gets broken quietly.
 *
 * Short is also recoverable in a way long is not: somebody whose intent has
 * expired is one tap from `/beta-testers` and gets a fresh one.
 */
export const BETA_INTENT_COOKIE_MAX_AGE = 60 * 60 * 24;

/**
 * Where an interrupted registration resumes. A constant, never derived.
 *
 * ❗ If a second beta destination is ever wanted, add a second constant and a
 * second cookie value — do not make this a function of anything a request can
 * influence. The property that makes this safe is that the set of reachable
 * destinations is written down here in full.
 */
export const BETA_REGISTER_PATH = "/beta-testers/register";

/** The programme page, which is also somebody's dashboard once registered. */
export const BETA_PORTAL_PATH = "/beta-testers";

/**
 * One of the listed intentions, or null.
 *
 * Takes `unknown` because its callers are reading a cookie jar, and a cookie
 * is whatever the browser sent.
 */
export function normaliseBetaIntent(
  value: unknown,
): typeof BETA_INTENT_REGISTER | null {
  return value === BETA_INTENT_REGISTER ? BETA_INTENT_REGISTER : null;
}

/**
 * Where to send somebody who has just finished with the auth flow, or null to
 * leave them exactly where they would have gone anyway.
 *
 * ---------------------------------------------------------------------------
 * The two conditions, and why both are needed
 * ---------------------------------------------------------------------------
 * `intent` is the cookie, unvalidated. `onboardingFinished` is the caller's
 * answer to "is there anything left in the auth flow for this person" — for
 * `/auth/callback` and `/auth/confirm` that is `nextRoute(session) ===
 * authRoutes.complete`, and for the completion screen itself it is true by
 * definition.
 *
 * Without the second condition a new account would be diverted to the
 * registration form straight out of the Google round trip, with no name, no
 * city and no profile — and `beta_register` would take it, because the
 * programme does not require a finished profile. The person would then be
 * dropped into a half-made account afterwards. Onboarding first, programme
 * second; the cookie waits.
 *
 * Returns a path, never a URL, and only ever one of the constants above.
 */
export function betaReturnDestination({
  intent,
  onboardingFinished,
}: {
  /** The raw cookie value, as read from the jar. */
  intent: unknown;
  /** True when the auth flow has nothing further to ask this person. */
  onboardingFinished: boolean;
}): typeof BETA_REGISTER_PATH | null {
  if (!onboardingFinished) return null;
  return normaliseBetaIntent(intent) ? BETA_REGISTER_PATH : null;
}

/**
 * Forgets the intention, from the browser.
 *
 * Called at the moment it is honoured, so that a person who lands on the
 * registration form, thinks better of it and signs in again tomorrow is not
 * put back in front of it. The route handlers do the same thing with
 * `cookies().delete()`; this is the half the completion screen needs, because
 * a Client Component has no cookie store.
 *
 * `Path=/` must match the path the cookie was written with or the browser
 * keeps the original. No `Secure` and no `Max-Age` beyond zero is needed:
 * expiring a cookie does not require the attributes that set it, only the
 * name and the path.
 */
export function forgetBetaIntentInBrowser(): void {
  if (typeof document === "undefined") return;
  try {
    document.cookie = `${BETA_INTENT_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`;
  } catch {
    /* Cookies disabled. Nothing was ever written, so nothing is left behind. */
  }
}
