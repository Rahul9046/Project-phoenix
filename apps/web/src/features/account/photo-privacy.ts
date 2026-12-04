"use server";

import { revalidatePath } from "next/cache";

import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";

/**
 * Who a member lets see their photographs, and changing their mind.
 *
 * ---------------------------------------------------------------------------
 * Three states, and the third is about the deploy
 * ---------------------------------------------------------------------------
 * `profiles.photo_visibility` is NOT NULL with a default, so the setting itself
 * only ever has two values -- there is no "never asked" here, because the
 * default IS an answer: it is the behaviour the product has always had.
 *
 * But this code reaches production **before the column does**. Merging deploys
 * the website immediately, while the migration is applied separately and later,
 * so for a window measured in days every query here answers
 * `42703 column profiles.photo_visibility does not exist`.
 *
 * ❗ `readDigestSettings` records what collapsing that into a default costs,
 * and the lesson applies unchanged: a live control whose writes cannot land is
 * worse than no control. A member would press it, nothing would happen, and the
 * product would look broken for a reason they could not possibly guess. Worse
 * here than for the digest, because the screen would be claiming to have
 * restricted their photographs while every member could still see them.
 *
 * So "the column is not here yet" is its own answer, and the only correct thing
 * to do with it is show nothing at all.
 *
 * ---------------------------------------------------------------------------
 * An ordinary own-row update, not an RPC
 * ---------------------------------------------------------------------------
 * `set_activity_digest` exists because `notification_settings` needed an upsert
 * and a member has no UPDATE privilege on its conflict column. None of that
 * applies to `profiles`: the row already exists, the member already owns it,
 * and "Members can update their own profile" is the policy every other profile
 * field is written through -- religion, city, the lot.
 *
 * So this is a plain PATCH, which has two advantages worth naming. There is no
 * new function for a future migration to forget to re-grant; and the id comes
 * from the session, never from a parameter, so there is nothing here that could
 * be pointed at somebody else's photographs. `npm run privacy:local` asserts
 * that second part against the live policy rather than trusting this comment.
 */

export type PhotoVisibility = Database["public"]["Enums"]["photo_visibility"];

export type PhotoVisibilitySettings =
  /** The migration has not been applied yet. Render nothing. */
  | { available: false }
  | { available: true; visibility: PhotoVisibility };

/**
 * Postgres' and PostgREST's answers for "that column does not exist".
 *
 * `42703` is Postgres' own undefined-column, which is what the query raises
 * before PostgREST has a schema cache entry to object to; `PGRST204` is
 * PostgREST's "column not found in the schema cache", which is what it answers
 * once it has one. `PGRST205` is the missing-table case, included because a
 * stale schema cache has been seen to report it for a known table.
 *
 * Matched on the code and never on the message: the message is prose and has
 * changed between versions.
 */
const SCHEMA_ABSENT = new Set(["42703", "PGRST204", "PGRST205", "PGRST202"]);

function schemaAbsent(error: { code?: string } | null): boolean {
  return Boolean(error?.code && SCHEMA_ABSENT.has(error.code));
}

export async function readPhotoVisibility(): Promise<PhotoVisibilitySettings> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { available: false };

  const { data, error } = await supabase
    .from("profiles")
    .select("photo_visibility")
    .eq("id", auth.user.id)
    .maybeSingle();

  if (schemaAbsent(error)) return { available: false };

  /*
   * Any other failure -- a dropped session, a network fault -- is also answered
   * with `available: false`. Showing a control whose current value could not be
   * read risks showing "visible to everyone" to somebody who has restricted
   * their photographs, and a member who believes they are unrestricted when
   * they are not is the worst thing this screen can say. Hiding it for one
   * render is the cheap failure.
   */
  if (error || !data) return { available: false };

  return { available: true, visibility: data.photo_visibility };
}

export type SaveResult =
  | { ok: true }
  | { ok: false; reason: "unavailable" | "not_signed_in" | "failed" };

export async function savePhotoVisibility(
  wanted: PhotoVisibility,
): Promise<SaveResult> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, reason: "not_signed_in" };

  const { error } = await supabase
    .from("profiles")
    .update({ photo_visibility: wanted })
    .eq("id", auth.user.id);

  if (schemaAbsent(error)) return { ok: false, reason: "unavailable" };
  if (error) return { ok: false, reason: "failed" };

  /*
   * Every signed-in page is revalidated, not just this one.
   *
   * `discover_members` and `member_profile` both read the setting, so a member
   * who has just restricted their photographs and then opens their own profile
   * -- or a cached discovery page -- must not be shown the state they left
   * behind. The layout scope is deliberate: this is one of the few settings
   * that changes what OTHER screens render.
   */
  revalidatePath("/", "layout");
  return { ok: true };
}
