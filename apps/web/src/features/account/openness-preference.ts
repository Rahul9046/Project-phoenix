"use server";

import { revalidatePath } from "next/cache";

import { createClient } from "@/lib/supabase/server";

/**
 * Whether this member is open to being introduced to never-married members, and
 * changing their mind.
 *
 * ---------------------------------------------------------------------------
 * Three states, and the third is the one requirement 4 is about
 * ---------------------------------------------------------------------------
 * `profiles.open_to_never_married` is nullable with no default:
 *
 *   null   nobody has asked. Every profile that existed before the column.
 *   false  they were asked and said no.
 *   true   they chose this.
 *
 * Null is treated as no, everywhere, by `coalesce` inside
 * `public.relationship_statuses_may_meet`. But it is not the SAME as no, and
 * the difference shows up on this screen: with null, neither option is
 * selected, because showing "no" as chosen would be the product answering on
 * the member's behalf -- which is exactly what "do not automatically opt
 * existing members in" forbids.
 *
 * `NotificationPreference` renders the same way for the same reason, and
 * `PhotoVisibility` deliberately does not: that setting describes what is
 * already true of a member's photographs, whereas this one is a decision
 * nobody has taken yet.
 *
 * ---------------------------------------------------------------------------
 * Four reasons to render nothing
 * ---------------------------------------------------------------------------
 * `available: false` covers all of them, because the correct response to each
 * is the same -- a control a member can press that changes nothing is worse
 * than no control:
 *
 *   * the migration has not been applied yet (the website deploys on merge,
 *     the migration lands later);
 *   * the expansion is switched off, so there is nobody to be introduced to
 *     and the question has no subject;
 *   * the member is themselves never-married, so the answer could not matter:
 *     two never-married members are never introduced, and the database refuses
 *     the combination outright;
 *   * the read failed for any other reason.
 *
 * ---------------------------------------------------------------------------
 * An ordinary own-row update, not an RPC
 * ---------------------------------------------------------------------------
 * The row already exists, the member owns it, and "Members can update their own
 * profile" is the policy religion and the city are written through. So this is
 * a plain PATCH: no new function for a future migration to forget to re-grant,
 * and the id comes from the session rather than from a parameter, so there is
 * nothing here that could be pointed at somebody else's preferences.
 */

export type OpennessSettings =
  /** Render nothing. See the four reasons above. */
  | { available: false }
  | { available: true; open: boolean | null };

/**
 * Postgres' and PostgREST's answers for "that column or function does not
 * exist".
 *
 * Matched on the code and never on the message: the message is prose and has
 * changed between versions. Copied from `photo-privacy.ts`, which is the file
 * that worked out this list.
 */
const SCHEMA_ABSENT = new Set(["42703", "PGRST202", "PGRST204", "PGRST205"]);

function schemaAbsent(error: { code?: string } | null): boolean {
  return Boolean(error?.code && SCHEMA_ABSENT.has(error.code));
}

export async function readOpenness(): Promise<OpennessSettings> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { available: false };

  const [switchResult, profileResult] = await Promise.all([
    supabase.rpc("expanded_eligibility_active"),
    supabase
      .from("profiles")
      .select("open_to_never_married, relationship_status")
      .eq("id", auth.user.id)
      .maybeSingle(),
  ]);

  if (schemaAbsent(switchResult.error) || schemaAbsent(profileResult.error)) {
    return { available: false };
  }
  if (switchResult.error || switchResult.data !== true) return { available: false };
  if (profileResult.error || !profileResult.data) return { available: false };
  if (profileResult.data.relationship_status === "never_married") {
    return { available: false };
  }

  return { available: true, open: profileResult.data.open_to_never_married };
}

export type SaveResult =
  | { ok: true }
  | { ok: false; reason: "unavailable" | "not_signed_in" | "failed" };

export async function saveOpenness(wanted: boolean): Promise<SaveResult> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, reason: "not_signed_in" };

  const { error } = await supabase
    .from("profiles")
    .update({ open_to_never_married: wanted })
    .eq("id", auth.user.id);

  if (schemaAbsent(error)) return { ok: false, reason: "unavailable" };
  if (error) return { ok: false, reason: "failed" };

  /*
   * Every signed-in page, not just this one.
   *
   * `discover_members`, `discovery_availability`, `member_profile` and the
   * interest count all read this preference, so a member who has just opened
   * up -- or closed down -- must not be shown the deck they left behind. The
   * layout scope is deliberate and is the same choice `savePhotoVisibility`
   * made: this is one of the few settings that changes what OTHER screens
   * render.
   */
  revalidatePath("/", "layout");
  return { ok: true };
}
