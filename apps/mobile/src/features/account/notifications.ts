import { supabase } from "@/lib/supabase/client";

/**
 * Whether a member wants the activity email, and changing their mind, on
 * Android.
 *
 * ---------------------------------------------------------------------------
 * Why this file is the whole point of the milestone
 * ---------------------------------------------------------------------------
 * Read against production on 2026-12-06: **29 members have somebody waiting
 * for them** -- at least one unanswered positive interest -- and **28 of the 29
 * cannot be emailed**, for one reason only: nobody ever asked them. 86 of the
 * 102 onboarded members have no recorded answer either way.
 *
 * The question existed, on the website, in two places. This app had no opt-in
 * surface at all: its Settings screen rendered an honest "not built yet" card
 * and the source never read or wrote `notification_settings`. Roughly half of
 * all sessions come from a client that could not ask.
 *
 * So the digest has run successfully every single day since it was deployed and
 * has sent **one email, ever**. The channel is built, deployed, scheduled and
 * free, and it was being used once because of a missing screen.
 *
 * ---------------------------------------------------------------------------
 * The same contract as the website, deliberately to the letter
 * ---------------------------------------------------------------------------
 * This is a mirror of `apps/web/src/features/account/notifications.ts`, down to
 * the four states and the two RPC names, because the two clients are reading
 * and writing one column and neither of them owns the rule. A member who
 * declines on their phone has declined, and the website must never ask again --
 * which it will not, because there is one row and one meaning for it.
 *
 * `set_activity_digest` and `dismiss_digest_prompt` rather than an upsert, and
 * that is measured rather than stylistic: `.upsert()` makes PostgREST assign
 * `profile_id` in the conflict clause, which needs UPDATE privilege on that
 * column, which a member does not have -- so every save answered `42501
 * permission denied` and nobody could opt in. The website found that with
 * `npm run digest:local` after typecheck, lint and the unit tests were all
 * green over it. See `eraya-postgrest-upsert-needs-pk-update`.
 *
 * Both functions take the id from the session. There is no profile parameter
 * anywhere in this file, because a profile parameter on any of it would be an
 * endpoint for unsubscribing other people.
 *
 * ---------------------------------------------------------------------------
 * "Not available" is a real answer, and on Android it lasts longer
 * ---------------------------------------------------------------------------
 * On the website the window in which the table does not exist sits between a
 * merge and a migration. Here it is worse and longer: a build is published once
 * and then lives on people's phones, so a version of this app can be running
 * against a database that predates it -- and, far more likely, one that is
 * ahead of it.
 *
 * ❗ Either way the honest behaviour is the same, and the website paid to learn
 * it: collapsing "the schema is not here" into `null` renders the preference
 * panel with neither option chosen, which is a live control that cannot work. A
 * member presses it, nothing happens, and the product looks broken for a reason
 * they could not possibly guess. So the absence is its own state and the only
 * correct thing to do with it is render nothing at all.
 */

/** `true` chose it, `false` declined, `null` never asked. */
export type DigestPreference = boolean | null;

export type DigestSettings =
  /** The schema is not reachable from this build. Render nothing. */
  | { available: false }
  | {
      available: true;
      preference: DigestPreference;
      /** Set when the member closed the prompt without answering. */
      promptDismissed: boolean;
    };

/**
 * PostgREST's and Postgres' answers for "that does not exist".
 *
 * `PGRST205` is a missing table, `PGRST202` a missing function, `PGRST204` a
 * missing column, `42P01`/`42703` Postgres' own undefined-table and
 * undefined-column. Matched on the code and never on the message, because the
 * message is prose and has changed between versions.
 */
const SCHEMA_ABSENT = new Set([
  "PGRST202",
  "PGRST204",
  "PGRST205",
  "42P01",
  "42703",
]);

const schemaAbsent = (error: { code?: string } | null) =>
  Boolean(error?.code && SCHEMA_ABSENT.has(error.code));

export async function readDigestSettings(): Promise<DigestSettings> {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { available: false };

  const { data, error } = await supabase
    .from("notification_settings")
    .select("activity_digest,digest_prompt_dismissed_at")
    .eq("profile_id", auth.user.id)
    .maybeSingle();

  if (schemaAbsent(error)) return { available: false };

  /*
   * Any other failure -- including no network, which on a phone is the common
   * one -- answers `available: false` too. Showing a control whose current
   * value could not be read risks showing "off" to somebody who is on, and a
   * member who believes they have unsubscribed when they have not is the worst
   * outcome this screen can produce. Hiding it for one render is the cheap
   * failure, and the screen is reachable again in one tap.
   */
  if (error) return { available: false };

  /*
   * No row reads as "never asked", exactly as a null column does. A member who
   * signed up after the backfill has no row until this screen or the prompt
   * writes one, and that is indistinguishable from a backfilled row nobody has
   * touched -- correctly, because both mean the same thing.
   */
  return {
    available: true,
    preference: data?.activity_digest ?? null,
    promptDismissed: Boolean(data?.digest_prompt_dismissed_at),
  };
}

export type SaveResult =
  | { ok: true }
  | { ok: false; reason: "unavailable" | "not_signed_in" | "failed" };

export async function saveDigestPreference(
  wanted: boolean,
): Promise<SaveResult> {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, reason: "not_signed_in" };

  const { error } = await supabase.rpc("set_activity_digest", {
    p_wanted: wanted,
  });

  if (schemaAbsent(error)) return { ok: false, reason: "unavailable" };
  if (error) return { ok: false, reason: "failed" };
  return { ok: true };
}

/**
 * Closing the prompt without answering it.
 *
 * ❗ Deliberately NOT the same as declining, and the distinction is held by the
 * function signature rather than by this caller remembering it:
 * `dismiss_digest_prompt` cannot touch `activity_digest` at all.
 *
 * A dismissal records that this member has been asked and does not want to be
 * asked again. It leaves the preference null, which is the honest value -- they
 * have expressed a preference about the prompt, not about the email. Collapsing
 * the two would be convenient and would also be the product answering a consent
 * question on somebody's behalf, in the direction nobody chose.
 */
export async function dismissDigestPrompt(): Promise<SaveResult> {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, reason: "not_signed_in" };

  const { error } = await supabase.rpc("dismiss_digest_prompt");

  if (schemaAbsent(error)) return { ok: false, reason: "unavailable" };
  if (error) return { ok: false, reason: "failed" };
  return { ok: true };
}
