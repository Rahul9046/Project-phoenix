"use client";

import { createBrowserClient } from "@supabase/ssr";

import {
  CAPABILITY_HEADER,
  EXPANDED_STATUSES_CAPABILITY,
} from "@eraya/eligibility";

import type { Database } from "@/lib/supabase/database.types";
import { getPublicSupabaseConfig } from "@/lib/supabase/env";

/**
 * The Supabase client for browser code.
 *
 * `createBrowserClient` is a singleton by default, so calling this repeatedly
 * returns the same client and one set of auth listeners rather than a new
 * client per render.
 *
 * Cookie handling is left to the library: it writes the same cookies the server
 * client reads, which is what keeps a session consistent across a navigation.
 *
 * ❗ THE CAPABILITY HEADER IS NOT OPTIONAL DECORATION. Postgres reads
 * `x-eraya-supports` to decide whether the caller can be shown a relationship
 * status it might not recognise. The website is always the version that was
 * last deployed, so it can always render the current enum -- but it has to SAY
 * so, because the server's default is the safe one. Remove this and the site
 * silently stops showing never-married members, with nothing failing anywhere.
 */
export function createClient() {
  const { url, key } = getPublicSupabaseConfig();
  return createBrowserClient<Database>(url, key, {
    global: {
      headers: { [CAPABILITY_HEADER]: EXPANDED_STATUSES_CAPABILITY },
    },
  });
}
