/**
 * Where a beta tester came from, as a closed list.
 *
 * ---------------------------------------------------------------------------
 * An allowlist, not a tracking parameter
 * ---------------------------------------------------------------------------
 * `/beta-testers?source=instagram` is a campaign link, and a campaign link is
 * a string anybody can edit before they share it. So nothing that arrives in
 * that parameter is ever stored as given: it is matched against the list
 * below and anything unrecognised becomes `unknown`.
 *
 * That is the whole of the design, and the alternative is worth naming. A
 * free-text `source` column fed from a query string is an open write channel
 * into the database from a URL — it collects referrer blobs, click ids,
 * somebody's UTM soup, and occasionally a payload. None of that is
 * recruitment analytics. Four channels and an honest `unknown` answer the
 * only question this is for: which post brought people.
 *
 * Adding a channel is one value here and one in the `recruitment_source`
 * check constraint. They are deliberately two edits in two places: a value
 * the database would refuse must never be renderable as a tick on a form.
 *
 * ---------------------------------------------------------------------------
 * ❗ The database is the authority, not this file
 * ---------------------------------------------------------------------------
 * `beta_register` narrows the value again, with the same list, before it
 * writes. This copy exists so the website can validate before it sets a
 * cookie and so the admin screen can offer filters; it is not the boundary.
 */

export const RECRUITMENT_SOURCES = [
  "instagram",
  "website",
  "invite",
  "whatsapp",
  "email",
  "other",
] as const;

export type RecruitmentSource = (typeof RECRUITMENT_SOURCES)[number];

/** Every value the column can hold, including the fallback nothing sets. */
export const RECRUITMENT_SOURCES_WITH_UNKNOWN = [
  ...RECRUITMENT_SOURCES,
  "unknown",
] as const;

export type StoredRecruitmentSource =
  (typeof RECRUITMENT_SOURCES_WITH_UNKNOWN)[number];

/**
 * The cookie that carries the source across the sign-up detour.
 *
 * Somebody arrives from Instagram, discovers they need an account, creates
 * one, confirms an email, comes back — and by then the query string is four
 * navigations behind them. A first-party cookie is what survives that;
 * threading a return parameter through the auth flow would mean editing the
 * most safety-critical routing in the product for one campaign page.
 *
 * Not `HttpOnly`, because the page that sets it is a client component and
 * there is nothing here worth protecting from script: the value is one of six
 * words, and the server re-validates it against the list above and then
 * against the check constraint. A member who forges it has told Eraya they
 * came from Instagram when they came from WhatsApp.
 *
 * `Lax` so the OAuth round trip back from Google still presents it.
 */
export const BETA_SOURCE_COOKIE = "eraya_beta_source";

/** Sixty days. Longer than any campaign, shorter than a memory of one. */
export const BETA_SOURCE_COOKIE_MAX_AGE = 60 * 60 * 24 * 60;

/**
 * One of the listed channels, or null.
 *
 * Null rather than `"unknown"` on purpose: the caller usually wants to know
 * whether anything usable arrived, and collapsing "nothing" into "unknown"
 * here would make it impossible to tell a visitor with no campaign link from
 * one whose link said `?source=qwerty`. Only the registration itself turns
 * the absence into `unknown`, and it does so in SQL.
 */
export function normaliseSource(value: unknown): RecruitmentSource | null {
  if (typeof value !== "string") return null;

  const candidate = value.trim().toLowerCase();
  return (RECRUITMENT_SOURCES as readonly string[]).includes(candidate)
    ? (candidate as RecruitmentSource)
    : null;
}

/** For the admin screen, which shows the stored value including `unknown`. */
export function isStoredSource(value: unknown): value is StoredRecruitmentSource {
  return (
    typeof value === "string" &&
    (RECRUITMENT_SOURCES_WITH_UNKNOWN as readonly string[]).includes(value)
  );
}

/** Reader-facing labels. English only, like the admin area they appear in. */
export const SOURCE_LABELS: Record<StoredRecruitmentSource, string> = {
  instagram: "Instagram",
  website: "Website",
  invite: "Direct invitation",
  whatsapp: "WhatsApp",
  email: "Email",
  other: "Other",
  unknown: "Unknown",
};
