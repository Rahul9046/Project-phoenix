"use server";

import { revalidatePath } from "next/cache";

import {
  DEFAULT_DISCOVERY_REACH,
  NO_AVAILABILITY,
  isDiscoveryReach,
  type DiscoveryAvailability,
  type DiscoveryReach,
  type Locality,
} from "@eraya/discovery";

import { appRoutes } from "@/features/app-shell/nav";
import type { Database } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";

/**
 * How far a member wants Eraya to look, and where they are.
 *
 * ---------------------------------------------------------------------------
 * Why the preference is stored rather than passed
 * ---------------------------------------------------------------------------
 * It has to survive a sign-out and follow somebody onto their phone, so it
 * lives in `profiles.discovery_reach` and `discover_members` reads it there.
 * That has a consequence worth stating out loud: `discover_members` gained no
 * parameter, so the Android builds already on people's phones -- v0.1.5 and
 * v0.1.6, neither of which knows this setting exists -- immediately honour a
 * narrowing made here. They cannot offer the control, but they cannot
 * contradict it either, which is the better half of that trade. Android 0.1.7
 * is the first build that can offer it, and the older population keeps being
 * honoured rather than needing to upgrade to be obeyed.
 *
 * ---------------------------------------------------------------------------
 * This code reaches production before the column does
 * ---------------------------------------------------------------------------
 * ❗ Merging deploys the website immediately; the migration is applied
 * separately and later. For that window every query here answers
 * `42703 column profiles.discovery_reach does not exist`.
 *
 * `readPhotoVisibility` recorded the lesson and it applies unchanged: a live
 * control whose writes cannot land is worse than no control, because a member
 * presses it, nothing happens, and the product looks broken for a reason they
 * could not guess. So "the column is not here yet" is its own answer and the
 * only correct thing to do with it is render nothing -- the deck carries on
 * exactly as it does today, which is nationwide and nearest-first.
 *
 * The locality LABELS do not depend on the migration at all. They are computed
 * from the city and state each card already carries, so the half of this
 * milestone that says where somebody is ships with the deploy, and the half
 * that lets a member narrow switches itself on when the migration lands.
 *
 * ---------------------------------------------------------------------------
 * An ordinary own-row update, not an RPC
 * ---------------------------------------------------------------------------
 * `profiles` already has "Members can update their own profile", the policy
 * every other profile field is written through. So this is a plain PATCH: no
 * new function for a future migration to forget to re-grant, and the id comes
 * from the session rather than from a parameter, so there is nothing here that
 * could be pointed at somebody else's preference. `npm run reach:local`
 * asserts that second part against the live policy rather than trusting this
 * comment.
 */

/** Postgres' and PostgREST's answers for "that column does not exist". */
const SCHEMA_ABSENT = new Set(["42703", "PGRST202", "PGRST204", "PGRST205"]);

function schemaAbsent(error: { code?: string } | null): boolean {
  return Boolean(error?.code && SCHEMA_ABSENT.has(error.code));
}

export type ReachSettings =
  /** The migration has not been applied yet. Render no control. */
  | { available: false }
  | { available: true; reach: DiscoveryReach };

export async function readDiscoveryReach(): Promise<ReachSettings> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { available: false };

  const { data, error } = await supabase
    .from("profiles")
    .select("discovery_reach")
    .eq("id", auth.user.id)
    .maybeSingle();

  if (error) {
    if (schemaAbsent(error)) return { available: false };
    /*
     * A real failure is also answered with "no control". The alternative is
     * showing a member a reach that may not be the one in force, and a setting
     * that might be lying is worse than a setting that is absent.
     */
    return { available: false };
  }

  const value = (data as { discovery_reach?: unknown } | null)?.discovery_reach;
  return {
    available: true,
    reach: isDiscoveryReach(value) ? value : DEFAULT_DISCOVERY_REACH,
  };
}

export async function setDiscoveryReach(reach: DiscoveryReach): Promise<boolean> {
  if (!isDiscoveryReach(reach)) return false;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return false;

  const { error } = await supabase
    .from("profiles")
    .update({ discovery_reach: reach })
    .eq("id", auth.user.id);

  if (error) return false;

  revalidatePath(appRoutes.discovery);
  return true;
}

export type AvailabilityResult =
  | { available: false }
  | { available: true; counts: DiscoveryAvailability };

/**
 * How many people lie in each tier, under the filters actually in force.
 *
 * This is what lets an empty city deck say how many people are further away
 * instead of shrugging. It deliberately ignores the member's reach -- its job
 * is to describe what is beyond the line they drew -- and it returns counts
 * only, so it discloses that people exist and never who.
 */
export async function readDiscoveryAvailability(
  religions: Database["public"]["Enums"]["religion"][] = [],
): Promise<AvailabilityResult> {
  const supabase = await createClient();

  const { data, error } = await supabase.rpc("discovery_availability", {
    ...(religions.length > 0 ? { religions } : {}),
  });

  if (error) return { available: false };

  const row = (Array.isArray(data) ? data[0] : data) as
    | { in_city?: number; in_state?: number; elsewhere?: number }
    | null
    | undefined;
  if (!row) return { available: true, counts: NO_AVAILABILITY };

  return {
    available: true,
    counts: {
      inCity: Number(row.in_city ?? 0),
      inState: Number(row.in_state ?? 0),
      elsewhere: Number(row.elsewhere ?? 0),
    },
  };
}

/**
 * Where the reader is, which is what every locality label is relative to.
 *
 * `state` is null exactly when they typed their city instead of picking one,
 * and that is load-bearing rather than incidental: such a member has no
 * `city_id`, so the database places everybody in the furthest tier for them.
 * `localityTier` reads the same null and agrees. See `@eraya/discovery`.
 */
export async function readMyLocality(): Promise<Locality> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { city: null, state: null };

  const { data } = await supabase
    .from("profiles")
    .select("other_city, cities(name, state)")
    .eq("id", auth.user.id)
    .maybeSingle();

  const row = data as
    | { other_city?: string | null; cities?: { name?: string; state?: string } | null }
    | null;
  return {
    city: row?.cities?.name ?? row?.other_city ?? null,
    state: row?.cities?.state ?? null,
  };
}
