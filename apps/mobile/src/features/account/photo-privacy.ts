import { supabase } from "@/lib/supabase/client";
import type { Database } from "@/lib/supabase/database.types";

/**
 * Who a member lets see their photographs, read and written from the app.
 *
 * The same contract as the web's `features/account/photo-privacy.ts`, down to
 * the three states, because the two clients are looking at one column and
 * neither of them owns the rule. The enforcement is in Postgres and in the
 * storage policy; this is only the control.
 *
 * ---------------------------------------------------------------------------
 * "Not available" is a real answer, and on Android it lasts longer
 * ---------------------------------------------------------------------------
 * `profiles.photo_visibility` is NOT NULL with a default, so the setting itself
 * has exactly two values -- there is no "never asked", because the default IS
 * an answer: it is the behaviour the product has always had.
 *
 * What there is, is a window in which the column does not exist. On the web
 * that window is between a merge and a migration. On Android it is worse and
 * longer: a build is published once and then lives on people's phones, so a
 * version of this app can be running against a database that predates it --
 * and, far more likely, against one that is ahead of it. Either way the honest
 * behaviour is identical: answer `available: false` and render nothing, rather
 * than show a control whose writes cannot land.
 *
 * ❗ `readDigestSettings` on the web records what collapsing that into a
 * default cost: a live control a member presses to no effect, looking broken
 * for a reason they cannot guess. Here it would be worse than looking broken --
 * the screen would be claiming their photographs were restricted while every
 * eligible member could still open them.
 *
 * ---------------------------------------------------------------------------
 * An ordinary own-row update
 * ---------------------------------------------------------------------------
 * "Members can update their own profile" is the policy every other profile
 * field is written through. No new function, nothing for a future migration to
 * forget to re-grant, and the id comes from the session rather than from a
 * parameter -- so there is nothing here that could be pointed at somebody
 * else's photographs. `npm run privacy:local` asserts that against the live
 * policy rather than trusting this comment.
 */

export type PhotoVisibility = Database["public"]["Enums"]["photo_visibility"];

export type PhotoVisibilitySettings =
  | { available: false }
  | { available: true; visibility: PhotoVisibility };

/**
 * Postgres' and PostgREST's answers for "that column does not exist".
 *
 * `42703` is Postgres' own undefined-column; `PGRST204` is PostgREST's
 * schema-cache miss for a column, `PGRST205` for a table. Matched on the code
 * and never on the message, because the message is prose and has changed
 * between versions.
 */
const SCHEMA_ABSENT = new Set(["42703", "PGRST204", "PGRST205", "PGRST202"]);

const schemaAbsent = (error: { code?: string } | null) =>
  Boolean(error?.code && SCHEMA_ABSENT.has(error.code));

export async function readPhotoVisibility(): Promise<PhotoVisibilitySettings> {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { available: false };

  const { data, error } = await supabase
    .from("profiles")
    .select("photo_visibility")
    .eq("id", auth.user.id)
    .maybeSingle();

  if (schemaAbsent(error)) return { available: false };

  /*
   * Any other failure -- including no network, which on a phone is the common
   * one -- also answers `available: false`. Showing a control whose current
   * value could not be read risks showing "visible to everyone" to somebody who
   * has restricted their photographs, and a member who believes they are
   * unrestricted when they are not is the worst thing this screen can say.
   */
  if (error || !data) return { available: false };

  return { available: true, visibility: data.photo_visibility };
}

export type SaveResult = { ok: boolean };

export async function savePhotoVisibility(
  wanted: PhotoVisibility,
): Promise<SaveResult> {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false };

  const { error } = await supabase
    .from("profiles")
    .update({ photo_visibility: wanted })
    .eq("id", auth.user.id);

  return { ok: !error };
}
