"use client";

import { useEffect } from "react";

import { createClient } from "@/lib/supabase/client";

/**
 * Noticing that a member came back, on the website.
 *
 * ---------------------------------------------------------------------------
 * The measurement this closes
 * ---------------------------------------------------------------------------
 * Every other event in `product_events` is an ACTION, so a member who signed
 * in, read their home page, decided about nobody and closed the tab wrote
 * nothing at all -- indistinguishable from a member who never came back. "86 of
 * 102 never returned after their first day" was therefore a floor rather than a
 * figure, and that number is what the whole case for notifying anybody rests
 * on.
 *
 * It also carries the platform, which is the other half of the fix: 3034 of the
 * 3060 rows in the table had a null platform, because only the payment funnel
 * ever passed one, so the web/Android split of the member base was not known at
 * all. The only proxy was `auth.sessions.user_agent`, which counts sessions
 * rather than people.
 *
 * ---------------------------------------------------------------------------
 * Once per browser session, and deduplicated again in Postgres
 * ---------------------------------------------------------------------------
 * Two guards, each covering what the other cannot.
 *
 * `sessionStorage` stops the request being repeated on every full page load in
 * one sitting -- the signed-in shell is server-rendered, so a member moving
 * between Home, Discovery and Account can mount this several times in a minute,
 * and there is no value in several identical calls.
 *
 * `record_session_open` then writes at most one row per member per platform per
 * day and returns quietly otherwise. ❗ That is the guard that actually bounds
 * the table, and it has to be the server's: a private window, a cleared
 * storage, a second browser or a thrown accessor all defeat the first one. The
 * same reasoning that keeps `localStorage` out of anything load-bearing.
 *
 * `sessionStorage` is read and written inside try/catch because the accessor
 * itself throws in some contexts, and a measurement must never be able to break
 * the page it is measuring.
 *
 * ---------------------------------------------------------------------------
 * What it does NOT record
 * ---------------------------------------------------------------------------
 * No route, no referrer, no duration, no screen, no address. The question is
 * "did this person come back today", and the honest answer is one row that says
 * so. `20260911100200` already refused to count how often a member reads their
 * own conversations, for the same reason.
 *
 * Renders nothing, and is mounted inside the signed-in layout -- so it cannot
 * run for a visitor, and `record_session_open` reads the actor from the session
 * anyway, so there would be nothing to attribute if it did.
 */

const ONCE_PER_TAB_KEY = "eraya.session-open";

export function SessionActivity() {
  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(ONCE_PER_TAB_KEY) === "1") return;
      window.sessionStorage.setItem(ONCE_PER_TAB_KEY, "1");
    } catch {
      /*
       * Storage unavailable -- a private window, a browser set to block site
       * data. Fall through and record: the server's per-day deduplication is
       * the guard that matters, and the cost of losing this one is a handful of
       * no-op calls.
       */
    }

    void createClient()
      .rpc("record_session_open", { p_platform: "web" })
      .then(undefined, () => {
        // Deliberately silent, like every other measurement.
      });
  }, []);

  return null;
}
