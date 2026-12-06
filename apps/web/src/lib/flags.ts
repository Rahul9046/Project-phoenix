/**
 * Deploy-time switches.
 *
 * Nothing in this file touches the database, the session or `next/headers`, and
 * nothing may be added here that does. That is the point of it: these are
 * readable from a static marketing page without making the page dynamic, and
 * from a client component without a round trip.
 *
 * Each is read as a literal `process.env.X`, never through a computed key --
 * Next.js inlines `NEXT_PUBLIC_*` at build time by static analysis, and a
 * dynamic lookup silently yields `undefined` in the browser bundle. The same
 * note sits on `lib/supabase/env.ts`, for the same reason, because it is easy
 * to get wrong twice.
 */

/**
 * Whether the public, signed-out copy may describe expanded relationship
 * eligibility.
 *
 * ❗ NOT the authority on behaviour. That is
 * `public.expanded_eligibility_active()` in Postgres, read through
 * `readExpandedEligibility`, and it changes with one UPDATE and no deploy. This
 * flag decides only whether the website says so out loud.
 *
 * Two switches rather than one, deliberately. The behavioural switch has to be
 * a database read because turning it on is an operational act -- it has to
 * happen after an Android release, without a deploy, and be reversible in
 * seconds. The copy switch must NOT be a database read, because the pages that
 * carry the copy are public and have to stay cheap: this site has already been
 * taken down once by Cloudflare's CPU limit, and a Supabase round trip on the
 * landing page to decide a paragraph is not a trade worth making.
 *
 * ❗ ACTIVATION ORDER: database switch first, this one second. That way round
 * the website is briefly quieter than the product, which costs nothing. The
 * other way round it would invite somebody to join and then refuse them, which
 * is the only ordering here that actually treats a person badly.
 * `docs/23-expanded-eligibility.md` carries the sequence.
 */
export function expandedEligibilityIsPublic(): boolean {
  return process.env.NEXT_PUBLIC_EXPANDED_ELIGIBILITY === "true";
}
