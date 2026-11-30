"use server";

import { createClient } from "@/lib/supabase/server";

/**
 * Whether a member wants the activity email, and changing their mind.
 *
 * ---------------------------------------------------------------------------
 * Four states, not three, and the fourth is about the deploy
 * ---------------------------------------------------------------------------
 * `notification_settings.activity_digest` is nullable, so a preference is
 * `true`, `false` or `null`-meaning-never-asked. But this code reaches
 * production **before the table does**: merging deploys the website
 * immediately, while the migration is applied separately and later, so for a
 * window measured in days every query here answers `PGRST205 Could not find
 * the table 'public.notification_settings' in the schema cache`.
 *
 * ❗ The first version of this file collapsed that into `null`, and that was
 * wrong in a way worth naming: `null` renders the preference panel with neither
 * option selected, which is a live control that cannot work. A member would
 * press it, nothing would happen, and the product would look broken for a
 * reason they could not possibly guess. Measured against a 71-migration local
 * stack built to match production exactly -- not reasoned about.
 *
 * So "the schema is not here yet" is its own answer, and the only correct thing
 * to do with it is show nothing at all.
 *
 * ---------------------------------------------------------------------------
 * Runs as the member, deliberately
 * ---------------------------------------------------------------------------
 * `createClient`, not `createAdminClient`. The RLS policies on
 * `notification_settings` already give a member exactly this reach -- their own
 * row and nobody else's -- so there is nothing here the service role is needed
 * for, and a preferences screen is the last place to start borrowing it.
 *
 * The id comes from the session and is never a parameter. A profile id
 * parameter on this action would be an endpoint for unsubscribing other people.
 *
 * The grants are narrower still: `authenticated` may READ
 * `activity_digest`, `digest_prompt_dismissed_at`, `moderation_reminder` and
 * `updated_at`, and may write nothing at all -- the two writes below go through
 * named functions that take the id from the session. It cannot read
 * `unsubscribe_token`, which has no use on a signed-in screen and would
 * otherwise end up in a browser's network log, a crash report and an analytics
 * payload.
 */

/** `true` chose it, `false` declined, `null` never asked. */
export type DigestPreference = boolean | null;

export type DigestSettings =
  /** The migration has not been applied yet. Render nothing. */
  | { available: false }
  | {
      available: true;
      preference: DigestPreference;
      /** Set when the member closed the prompt without answering. */
      promptDismissed: boolean;
    };

/**
 * PostgREST's answers for "that does not exist".
 *
 * `PGRST205` is a missing table, `PGRST202` a missing function. Both arrive as
 * 404 and both mean the same thing here. Matched on the code rather than the
 * message, because the message is prose and has changed between versions.
 *
 * `42P01` is Postgres' own undefined-table, which is what a direct SQL path
 * would raise; included so this is right wherever it is called from.
 */
const SCHEMA_ABSENT = new Set(["PGRST205", "PGRST202", "42P01"]);

function schemaAbsent(error: { code?: string } | null): boolean {
  return Boolean(error?.code && SCHEMA_ABSENT.has(error.code));
}

export async function readDigestSettings(): Promise<DigestSettings> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { available: false };

  const { data, error } = await supabase
    .from("notification_settings")
    .select("activity_digest,digest_prompt_dismissed_at")
    .eq("profile_id", auth.user.id)
    .maybeSingle();

  if (schemaAbsent(error)) return { available: false };

  /*
   * Any other error -- a dropped session, a network fault -- is also answered
   * with `available: false`. Showing a control whose current value could not be
   * read risks showing "off" to somebody who is on, and a member who believes
   * they have unsubscribed when they have not is the worst outcome this screen
   * can produce. Hiding it for one render is the cheap failure.
   */
  if (error) return { available: false };

  /*
   * No row reads as "never asked", the same as a null column. A member who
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

export async function saveDigestPreference(wanted: boolean): Promise<SaveResult> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, reason: "not_signed_in" };

  /*
   * ❗ An RPC, not an upsert, and the reason is measured rather than stylistic.
   *
   * `.upsert()` made PostgREST issue `on conflict (profile_id) do update set
   * profile_id = ..., activity_digest = ...`, and assigning `profile_id` needs
   * UPDATE privilege on that column. A member does not have it, so every save
   * answered `42501 permission denied` and nobody could opt in. Found by
   * `npm run digest:local` against a local stack built to match production --
   * typecheck, lint and the unit tests were all green over it.
   *
   * `set_activity_digest` is security definer and takes the id from the
   * session, so there is no column a member writes directly and no upsert to
   * get wrong. The grant stays read-only.
   */
  const { error } = await supabase.rpc("set_activity_digest", { p_wanted: wanted });

  if (schemaAbsent(error)) return { ok: false, reason: "unavailable" };
  if (error) return { ok: false, reason: "failed" };
  return { ok: true };
}

/**
 * Closing the prompt without answering it.
 *
 * ❗ Deliberately NOT the same as declining. A dismissal records that this
 * member has been asked and does not want to be asked again; it leaves
 * `activity_digest` null, which is the honest value -- they have expressed no
 * preference about the email, only about the prompt.
 *
 * Collapsing the two would be convenient and would also be the product
 * answering a consent question on somebody's behalf, in the direction nobody
 * chose.
 */
export async function dismissDigestPrompt(): Promise<SaveResult> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, reason: "not_signed_in" };

  /*
   * Also an RPC, for the same privilege reason -- and with a second benefit:
   * `dismiss_digest_prompt` cannot touch `activity_digest` at all, so the
   * distinction between dismissing and declining is held by the function
   * signature rather than by this caller remembering it.
   */
  const { error } = await supabase.rpc("dismiss_digest_prompt");

  if (schemaAbsent(error)) return { ok: false, reason: "unavailable" };
  if (error) return { ok: false, reason: "failed" };
  return { ok: true };
}
