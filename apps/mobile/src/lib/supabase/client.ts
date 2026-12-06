import "react-native-url-polyfill/auto";

import { AppState, Platform, type AppStateStatus } from "react-native";
import { createClient } from "@supabase/supabase-js";

import {
  CAPABILITY_HEADER,
  EXPANDED_STATUSES_CAPABILITY,
} from "@eraya/eligibility";

import { secureSessionStorage } from "@/lib/supabase/secure-storage";
import type { Database } from "@/lib/supabase/database.types";
import { supabaseConfig } from "@/lib/supabase/env";

/**
 * The one Supabase client in the mobile app.
 *
 * It talks to the same project the web app does. There is no second database,
 * no mobile-only table and no mobile copy of a rule -- profiles, cities,
 * interests, connections and messages are all shared, and the policies that
 * protect them run in Postgres where neither client can reach around them.
 *
 * Three options matter here and each is different from the browser:
 *
 * `storage` is the encrypted keystore, not AsyncStorage. See `secure-storage.ts`
 * for why.
 *
 * `detectSessionInUrl` is off on a device and on in the browser. The option
 * exists so a page can pick a session out of its own address bar after a
 * redirect: there is no address bar on a phone, so on native the OAuth and
 * magic-link returns are handed to `establishSession` explicitly instead (see
 * `features/auth/sign-in.ts`). The `expo start --web` preview is a real browser
 * and is exactly the case the option was written for, so there it stays on --
 * without it, a link that returns tokens in the fragment lands on a signed-out
 * screen with nothing to explain why.
 *
 * `autoRefreshToken` is on, but a background app must not keep a refresh timer
 * running: the OS suspends the process, the timer fires late or not at all, and
 * the client ends up thrashing on a token it thinks has expired. The AppState
 * listener below starts and stops it with the app.
 */

export const supabase = createClient<Database>(
  supabaseConfig.url,
  supabaseConfig.publishableKey,
  {
    auth: {
      storage: secureSessionStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: Platform.OS === "web",
      flowType: "pkce",
    },
    global: {
      headers: {
        // Distinguishes mobile traffic in the Supabase logs. No user data.
        "x-eraya-client": "mobile",

        /*
         * ❗ WHAT THIS BUILD CAN RENDER, AND WHY THE SERVER HAS TO BE TOLD.
         *
         * Postgres withholds a relationship status the caller might not
         * recognise unless the caller declares it can handle one. That guard
         * exists because of this app: every build published before 0.1.8
         * compiled a closed `Record<RelationshipStatus, TranslationKey>` map,
         * so an unknown enum value made `t(undefined)` throw while a discovery
         * card was rendering -- a white screen, in a bundle nobody could
         * recall. There is no app-version header on this project and no table
         * recording one, so a capability a build declares for itself is the
         * only signal the server can act on.
         *
         * This build earns it: `relationshipLabelKeyFor` is total and every
         * screen already handles a null chapter.
         *
         * `x-eraya-client` is NOT reused for this. Its value is "mobile" in
         * every version ever shipped, and changing it to carry a version would
         * break the log grouping it exists for while telling the server
         * something it would then need a compatibility table to interpret.
         *
         * Both strings come from `@eraya/eligibility`, so this app, the website
         * and the SQL are checked against one definition rather than against
         * each other. `npm run eligibility:local` asserts the pair end to end.
         */
        [CAPABILITY_HEADER]: EXPANDED_STATUSES_CAPABILITY,
      },
    },
  },
);

let refreshing = false;

function handleAppStateChange(state: AppStateStatus) {
  if (state === "active" && !refreshing) {
    refreshing = true;
    supabase.auth.startAutoRefresh();
    return;
  }
  if (state !== "active" && refreshing) {
    refreshing = false;
    supabase.auth.stopAutoRefresh();
  }
}

AppState.addEventListener("change", handleAppStateChange);
handleAppStateChange(AppState.currentState);
