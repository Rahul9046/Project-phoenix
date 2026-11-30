"use server";

import { createClient } from "@/lib/supabase/server";

/**
 * Whether a member wants the activity email, and changing their mind.
 *
 * ---------------------------------------------------------------------------
 * Three states, not two
 * ---------------------------------------------------------------------------
 * `notification_settings.activity_digest` is nullable, and null is not a
 * synonym for false. It means *this member has never been asked*, which is the
 * state every one of the 95 existing accounts is in.
 *
 * The distinction is the consent model. An explicit `false` is final and is
 * never overridden by any configuration; a null defers to
 * `ops_config.activity_digest_default_optin`, which is false, so a member who
 * has not been asked is not emailed. Collapsing the two would quietly turn
 * "never offered" into "declined" -- harmless today, and wrong the moment
 * anybody wants to know how many members actually chose.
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
 * The column grants are narrower still: `authenticated` may read
 * `activity_digest` and `updated_at`, and may write `activity_digest` alone. It
 * cannot read `unsubscribe_token`, which has no use on a signed-in screen and
 * would otherwise end up in a browser's network log, a crash report and an
 * analytics payload.
 */

export type DigestPreference = boolean | null;

export async function readDigestPreference(): Promise<DigestPreference> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;

  const { data } = await supabase
    .from("notification_settings")
    .select("activity_digest")
    .eq("profile_id", auth.user.id)
    .maybeSingle();

  /*
   * No row reads as "never asked", the same as a null column. A member who
   * signed up after the backfill has no row until this screen writes one, and
   * that is indistinguishable from a backfilled row nobody has touched --
   * correctly, because both mean the same thing.
   */
  return data?.activity_digest ?? null;
}

export type SaveResult = { ok: true } | { ok: false; message: string };

export async function saveDigestPreference(wanted: boolean): Promise<SaveResult> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, message: "not_signed_in" };

  /*
   * Upsert rather than update. A member whose row does not exist yet -- anybody
   * who registered after this migration was applied -- must be able to opt in
   * without a separate create step, and the insert policy permits exactly their
   * own id.
   *
   * `onConflict` names the primary key explicitly: the default would be
   * guessed, and a guess that resolves to the wrong constraint turns an opt-in
   * into an error nobody can reproduce.
   */
  const { error } = await supabase
    .from("notification_settings")
    .upsert(
      { profile_id: auth.user.id, activity_digest: wanted },
      { onConflict: "profile_id" },
    );

  if (error) return { ok: false, message: error.message };
  return { ok: true };
}
