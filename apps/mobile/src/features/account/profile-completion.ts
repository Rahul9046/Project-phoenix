import {
  COMPLETENESS_ITEMS,
  profileCompleteness,
  type Completeness,
} from "@eraya/completeness";

import { supabase } from "@/lib/supabase/client";

/**
 * What is still open to add to this member's own profile, and whether they have
 * asked not to be reminded.
 *
 * ---------------------------------------------------------------------------
 * Why the app needed this at all
 * ---------------------------------------------------------------------------
 * The home screen's nudge card was shown to everybody, unconditionally, with no
 * reference to whether there was anything to add -- so a member who had just
 * written about themselves and added a photograph was still asked to "say a
 * little more about yourself", and the only way to stop it was to tap Later
 * every time the tab was opened, because the dismissal lived in component
 * state.
 *
 * The calculation now comes from `@eraya/completeness`, shared with the
 * website, so both clients name the same gaps in the same order with the same
 * words. See that module for why a restricted photograph is complete and why a
 * photograph in the review queue is not a missing one.
 *
 * ---------------------------------------------------------------------------
 * ❗ Three reads, and the third is read apart on purpose
 * ---------------------------------------------------------------------------
 * The moderation states come from `profile_photos` directly -- the owner's own
 * select policy covers exactly their own rows and the column is right there.
 * It must never be `member_photos`: that view hides a pending photograph from
 * everybody but a moderator, so it would report an empty set for precisely the
 * 9 members whose only photograph is waiting, and they would be asked for
 * another one.
 *
 * `profile_prompt_dismissed_at` is selected on its own, because a build on
 * somebody's phone can be running against a database that does not have that
 * column -- either older than the migration, or (far more likely for an app)
 * simply installed before it. Selecting it alongside `about` would fail the
 * whole statement with `42703` and lose both. Read apart, its absence costs
 * only the dismissal, which degrades to "not dismissed": the card is shown,
 * which is the direction that cannot mislead anybody.
 */

export type ProfileCompletion = Completeness & {
  /** True when this member has closed the completion card, on either client. */
  promptDismissed: boolean;
};

const NOTHING_TO_SAY: ProfileCompletion = {
  done: 0,
  total: COMPLETENESS_ITEMS.length,
  missing: [],
  awaiting: [],
  /*
   * Dismissed, for a member who could not be identified or whose profile could
   * not be read. `missing` is empty too, so nothing renders either way -- but
   * saying "dismissed" means a caller that checks only this flag also renders
   * nothing, rather than showing a card about a profile nobody could load.
   */
  promptDismissed: true,
};

/** PostgREST's and Postgres' answers for a column that is not there yet. */
const COLUMN_ABSENT = new Set([
  "42703",
  "PGRST202",
  "PGRST204",
  "PGRST205",
]);

export async function readProfileCompletion(): Promise<ProfileCompletion> {
  const { data: auth } = await supabase.auth.getUser();
  const me = auth.user?.id;
  if (!me) return NOTHING_TO_SAY;

  const [profile, photos, dismissal] = await Promise.all([
    supabase
      .from("profiles")
      .select("about, looking_for")
      .eq("id", me)
      .maybeSingle(),
    supabase
      .from("profile_photos")
      .select("moderation_state")
      .eq("profile_id", me),
    supabase
      .from("profiles")
      .select("profile_prompt_dismissed_at")
      .eq("id", me)
      .maybeSingle(),
  ]);

  /*
   * A failed profile read is not an empty profile.
   *
   * On a phone the common failure is no network, and treating that as "they
   * have written nothing" would put the card in front of somebody who filled
   * everything in -- the exact behaviour this module exists to end.
   */
  if (profile.error || !profile.data) return NOTHING_TO_SAY;

  /*
   * A failed photo read would look like "no photographs", which would ask for
   * one -- the wrong direction, and the exact nag this module exists to end. So
   * it is refused outright: if the photographs could not be read, the card says
   * nothing at all.
   */
  if (photos.error) return NOTHING_TO_SAY;

  const completeness = profileCompleteness({
    about: profile.data.about,
    lookingFor: profile.data.looking_for,
    photos: (photos.data ?? []).map((row) => row.moderation_state),
  });

  const dismissalUnavailable =
    dismissal.error !== null &&
    Boolean(dismissal.error.code && COLUMN_ABSENT.has(dismissal.error.code));

  return {
    ...completeness,
    promptDismissed: dismissalUnavailable
      ? false
      : Boolean(dismissal.data?.profile_prompt_dismissed_at),
  };
}

/**
 * Putting the card away, for good and on both clients.
 *
 * An ordinary own-row update through "Members can update their own profile",
 * the same route the photograph visibility and the openness preference take.
 * The id comes from the session and is never a parameter, so there is no path
 * here that could dismiss somebody else's card.
 *
 * ❗ This suppresses a nudge and nothing else. It is deliberately not in
 * `notification_settings`, which holds consent -- "stop showing me this card"
 * and "do not email me" are different kinds of answer and must not share a
 * column.
 *
 * A failure returns `ok: false` and the caller hides the card anyway: a
 * dismissal that did not persist is asked again next time, which is the
 * harmless direction.
 */
export async function dismissProfilePrompt(): Promise<{ ok: boolean }> {
  const { data: auth } = await supabase.auth.getUser();
  const me = auth.user?.id;
  if (!me) return { ok: false };

  const { error } = await supabase
    .from("profiles")
    .update({ profile_prompt_dismissed_at: new Date().toISOString() })
    .eq("id", me);

  return { ok: !error };
}
