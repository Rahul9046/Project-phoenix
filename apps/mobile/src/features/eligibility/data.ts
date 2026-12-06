import { useEffect, useState } from "react";

import { supabase } from "@/lib/supabase/client";

/**
 * Expanded relationship eligibility, as this app needs to know about it.
 *
 * Two things live here and they are different in kind:
 *
 *   * whether the expansion is switched on at all, which is a fact about the
 *     product read from `ops_config` through
 *     `public.expanded_eligibility_active()`;
 *   * this member's own answer about meeting never-married members, which is a
 *     column on their profile.
 *
 * ❗ EVERY FAILURE PATH ANSWERS "OFF", and that is the whole safety story on
 * this side. Three different things land here and each should produce the same
 * screen:
 *
 *   * the migration has not been applied yet -- this build can be installed
 *     before the database has the function, and a 404 from PostgREST is the
 *     honest answer to "is it on";
 *   * the switch is off, which is the ordinary state until the owner turns it
 *     on;
 *   * the device is offline or the session has expired.
 *
 * In all three the app shows no fourth chapter and no openness control, which
 * is exactly the app as it shipped before this feature. The alternative --
 * optimistically offering the option -- would mean a member choosing a chapter
 * the database then refuses, and being told their profile did not save for a
 * reason that is nothing to do with them.
 */

/** Null while the answer is still unknown; never guessed at. */
export function useExpandedEligibility(): boolean | null {
  const [active, setActive] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const { data, error } = await supabase.rpc("expanded_eligibility_active");
        if (cancelled) return;
        setActive(error ? false : data === true);
      } catch {
        if (!cancelled) setActive(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  return active;
}

export type OpennessState =
  /** Render nothing: switched off, not applicable, or unreadable. */
  | { available: false }
  | { available: true; open: boolean | null };

/**
 * Postgres' and PostgREST's answers for "that column or function does not
 * exist". Matched on the code and never on the message, which is prose and has
 * changed between versions.
 */
const SCHEMA_ABSENT = new Set(["42703", "PGRST202", "PGRST204", "PGRST205"]);

export async function readOpenness(): Promise<OpennessState> {
  const { data: auth } = await supabase.auth.getUser();
  const id = auth.user?.id;
  if (!id) return { available: false };

  const [switchResult, profileResult] = await Promise.all([
    supabase.rpc("expanded_eligibility_active"),
    supabase
      .from("profiles")
      .select("open_to_never_married, relationship_status")
      .eq("id", id)
      .maybeSingle(),
  ]);

  const absent =
    SCHEMA_ABSENT.has(switchResult.error?.code ?? "") ||
    SCHEMA_ABSENT.has(profileResult.error?.code ?? "");
  if (absent) return { available: false };

  if (switchResult.error || switchResult.data !== true) return { available: false };
  if (profileResult.error || !profileResult.data) return { available: false };

  /*
   * A never-married member is shown no control, because their answer could not
   * matter: two never-married members are never introduced, so there is no
   * population their preference could add. A toggle that changes nothing is
   * worse than none -- they would reasonably believe they had widened their
   * reach.
   */
  if (profileResult.data.relationship_status === "never_married") {
    return { available: false };
  }

  return { available: true, open: profileResult.data.open_to_never_married };
}

export async function saveOpenness(wanted: boolean): Promise<boolean> {
  const { data: auth } = await supabase.auth.getUser();
  const id = auth.user?.id;
  if (!id) return false;

  /*
   * An ordinary own-row update, the route religion and the city are written
   * through, with the id taken from the session rather than from a parameter.
   * No new function for a later migration to forget to re-grant, and nothing
   * here that could be pointed at somebody else's preferences.
   */
  const { error } = await supabase
    .from("profiles")
    .update({ open_to_never_married: wanted })
    .eq("id", id);

  return !error;
}
