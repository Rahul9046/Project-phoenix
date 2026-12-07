import { useEffect } from "react";
import { AppState } from "react-native";

import { recordSessionOpen } from "@/features/membership/analytics";

/**
 * Noticing that a member came back.
 *
 * ---------------------------------------------------------------------------
 * The measurement this closes
 * ---------------------------------------------------------------------------
 * Every other event in `product_events` is an action, so a member who opened
 * the app, read their home screen, decided about nobody and closed it again was
 * indistinguishable from a member who never came back. "86 of 102 never
 * returned after their first day" was therefore a floor: some unknown share of
 * those 86 did return and simply did not touch anything.
 *
 * That is the number the whole case for notifying anybody rests on, so it is
 * worth one row a day to know it.
 *
 * ---------------------------------------------------------------------------
 * Mount, and every return to the foreground
 * ---------------------------------------------------------------------------
 * Mounting alone would not do. A phone keeps an app alive for days, so somebody
 * who opens Eraya on Monday and comes back on Thursday mounts this component
 * once and returns to the foreground twice -- and Thursday is exactly the visit
 * worth counting. So both are recorded.
 *
 * ❗ Which is only safe because the deduplication is in Postgres.
 * `record_session_open` writes at most one row per member per platform per day
 * and returns quietly otherwise, so switching to WhatsApp and back fifty times
 * costs fifty cheap no-op calls and one row. A guard in this component would be
 * defeated by a remount, a fast refresh or a relaunch, and the table would hold
 * one row per app switch.
 *
 * ---------------------------------------------------------------------------
 * What it does NOT record
 * ---------------------------------------------------------------------------
 * No screen, no route, no duration, no session length, no device model, no
 * address. The question is "did this person come back today", and the honest
 * answer to it is a single row that says so. `20260911100200` already refused
 * to count how often a member reads their own conversations, for the same
 * reason: this product's members are rebuilding after a divorce or a death, and
 * a log of how they spend their evenings is not something it should hold.
 *
 * Renders nothing. It is mounted inside the signed-in tabs, so it cannot run
 * for anybody who is not a member -- and `record_session_open` reads the actor
 * from the session, so there is nothing for it to attribute if it somehow did.
 */
export function SessionActivity() {
  useEffect(() => {
    recordSessionOpen();

    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") recordSessionOpen();
    });

    return () => subscription.remove();
  }, []);

  return null;
}
