import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";

/**
 * Is expanded relationship eligibility switched on?
 *
 * ---------------------------------------------------------------------------
 * Why this is a question at all
 * ---------------------------------------------------------------------------
 * The answer lives in `ops_config`, read through
 * `public.expanded_eligibility_active()`, so it changes with one UPDATE and no
 * deploy. That matters because of what has to be true before it can be turned
 * on: an Android build that can render the new relationship status has to be
 * published first, and that is a release, not a migration.
 *
 * ❗ FAILS CLOSED, AND "CLOSED" MEANS "AS IT WAS YESTERDAY". Three different
 * things answer `false` here and each of them should:
 *
 *   * The migration has not been applied yet. Merging this branch deploys the
 *     website immediately, while the migration is applied separately and
 *     later, so for a window measured in days the function does not exist and
 *     the call answers `PGRST202`. `readPhotoVisibility` records what
 *     collapsing that into anything other than "show nothing" costs, and the
 *     lesson applies unchanged -- a live control whose writes cannot land is
 *     worse than no control, because the member presses it and the product
 *     looks broken for a reason they cannot guess.
 *   * The switch is off. The ordinary state after the migration is applied and
 *     before the Android release is out.
 *   * Anything else went wrong -- a dropped session, a network fault. Showing
 *     an option Eraya would then refuse to store is the worse failure, so the
 *     cheap one is chosen.
 *
 * ---------------------------------------------------------------------------
 * Cached per request
 * ---------------------------------------------------------------------------
 * Several things on one page want this -- the onboarding picker, the
 * acknowledgement, the account control, the public description -- and this runs
 * in a Cloudflare Worker where a signed-in page once built twelve Supabase
 * clients and crossed the isolate's memory ceiling. `cache` is React's
 * per-request memo, so one render asks the database once.
 */
export const readExpandedEligibility = cache(
  async (): Promise<boolean> => {
    try {
      const supabase = await createClient();
      const { data, error } = await supabase.rpc("expanded_eligibility_active");
      if (error) return false;
      return data === true;
    } catch {
      return false;
    }
  },
);
