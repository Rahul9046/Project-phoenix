"use server";

import { createAdminClient } from "@/lib/supabase/server";

/**
 * Honouring an unsubscribe token.
 *
 * ---------------------------------------------------------------------------
 * ❗ The second legitimate caller of `createAdminClient`
 * ---------------------------------------------------------------------------
 * `lib/supabase/server.ts` says adding one "deserves an argument, not a
 * convenience". Here is the argument.
 *
 * There is no session. That is the entire point of the feature: somebody
 * reading an email on a device they have never signed in on has to be able to
 * stop the email. So there is no `auth.uid()` for an RLS policy to compare
 * against, and `notification_settings` is reachable under RLS only by the
 * member it belongs to. An `anon` grant wide enough to do this would be a grant
 * wide enough to read or rewrite anybody's preferences.
 *
 * What stops that being a hole is that the service role is not used to do
 * anything general. It calls exactly one function, `unsubscribe_by_token`,
 * which is `security definer`, revoked from `public`, `anon` and
 * `authenticated`, and whose entire power is to set one boolean to false for
 * the holder of a 32-byte random token. It cannot read a profile, cannot
 * re-subscribe anybody, and cannot be replayed into any state other than the
 * one the holder is asking for. The capability is the token; the service role
 * is only how this process is allowed to present it.
 *
 * The alternative -- an Edge Function, which carries the service role natively
 * -- was considered and is worse here for one reason: the link would then point
 * at a `*.supabase.co` address instead of eraya.app. Every link in a digest
 * must be on the official site, both because members were told so and because
 * an unfamiliar host in a footer is indistinguishable from a phishing link.
 *
 * ---------------------------------------------------------------------------
 * Answers the same way whatever happened
 * ---------------------------------------------------------------------------
 * True for a token that matched, a token that did not, and a token already
 * used. `unsubscribe_by_token` is written the same way for the same reason: a
 * distinguishable answer turns the link into an oracle for testing whether an
 * account exists. The only `false` this returns is a transport or database
 * failure -- a case where nothing was written and saying "done" would be a lie.
 */
export async function unsubscribeByToken(token: string): Promise<boolean> {
  /*
   * Rejected here as well as in SQL. The function treats a short token as a
   * no-op and still answers true, so this adds nothing to the member's
   * experience -- it saves a pointless round trip for the empty string, which
   * is what arrives when somebody opens `/unsubscribe` with no query at all.
   */
  if (token.trim().length < 32) return true;

  const admin = createAdminClient();
  const { error } = await admin.rpc("unsubscribe_by_token", { p_token: token });

  if (error) {
    // Loud, because somebody asking not to be emailed and still being emailed
    // is the failure that costs the most trust.
    console.error(
      JSON.stringify({
        at: new Date().toISOString(),
        event: "unsubscribe_failed",
        reason: error.message,
      }),
    );
    return false;
  }

  return true;
}
