import { Platform } from "react-native";

import { supabase } from "@/lib/supabase/client";

/**
 * Counting the funnel, not the money.
 *
 * `payments` is the authoritative record of what was charged, written by the
 * server after a signature check. These are the steps before that: who opened
 * the screen, which plan they chose, how many closed the payment sheet without
 * paying. None of it is answerable from the payments table, because that table
 * only knows about people who got as far as an order.
 *
 * Fire and forget, and never fatal -- a membership screen that broke because
 * its analytics broke would be a worse product than one with no analytics.
 *
 * What is never sent: card details, UPI ids, signatures, provider ids, contact
 * details. A plan code, an amount the server already knows, a flag, a platform.
 */

/**
 * The names this client records.
 *
 * ❗ Adding one is TWO changes, not one. `product_events` constrains `event` to
 * a known list and `record_product_event` swallows every exception, so a name
 * that is not on the list is dropped in silence: no error, no log, no row, and
 * a funnel that reads as "nobody uses the product" rather than "the pipeline is
 * broken". `20260911100300` is the migration that learnt that the hard way.
 * `npm run analytics:probe` checks this union against the database's own
 * allowlist, which is what keeps the three in step.
 *
 * `session_opened` is on this list because this client records it, but it does
 * NOT go through `recordProductEvent` -- see `recordSessionOpen`, which exists
 * so the deduplication lives in Postgres rather than in a React effect.
 */
export type ProductEvent =
  | "membership_screen_viewed"
  | "payment_plan_selected"
  | "payment_order_created"
  | "payment_checkout_opened"
  | "payment_cancelled"
  | "payment_failed"
  | "payment_verified"
  | "premium_activated"
  | "discovery_viewed"
  | "profile_viewed"
  | "session_opened";

/**
 * Which client this is, in the three values `product_events` allows.
 *
 * ❗ Derived from `Platform.OS`, which is right HERE and is wrong for payments:
 * `eraya-distribution-channel-payments` records that the provider must come
 * from `EXPO_PUBLIC_DISTRIBUTION` at build time, because one Android binary can
 * be a Play build or a direct build and they take money differently. Nothing
 * about that applies to a platform label -- an Android phone is an Android
 * phone however the APK arrived.
 */
export const platform: "android" | "ios" =
  Platform.OS === "ios" ? "ios" : "android";

export function recordProductEvent(
  event: ProductEvent,
  properties: {
    planCode?: string;
    amountPaise?: number;
    introOfferApplied?: boolean;
  } = {},
): void {
  void supabase
    .rpc("record_product_event", {
      event_name: event,
      // `undefined` rather than `null`, matching what the generated types ask
      // for: an argument with a SQL default is `?: T`, so leaving the key out
      // lets the default apply. All three are `default null` in
      // `record_product_event`, so the recorded value is unchanged -- and the
      // web client has always passed `undefined` here.
      plan_code: properties.planCode ?? undefined,
      amount_paise: properties.amountPaise ?? undefined,
      intro_offer_applied: properties.introOfferApplied ?? undefined,
      platform,
    })
    .then(undefined, () => {
      // Deliberately silent.
    });
}

/**
 * "A member opened Eraya today, on this platform."
 *
 * ---------------------------------------------------------------------------
 * Why a separate call, and why this event exists at all
 * ---------------------------------------------------------------------------
 * Every other event in `product_events` is an ACTION. A member who opened the
 * app, read their home screen, looked at nobody and closed it again wrote
 * nothing at all -- so "86 of 102 never returned after their first day" was a
 * floor rather than a figure, and the product could not tell somebody who came
 * back and read from somebody who was gone. That distinction is the whole case
 * for notifying anybody.
 *
 * It also carries the platform, which is the other half of the fix: 3034 of the
 * 3060 rows in `product_events` have a null platform, because only the payment
 * funnel ever passed one, so the web/Android split of the member base was not
 * known. The event signatures that could have carried it -- `express_interest`
 * and three triggers -- cannot change: APKs already on people's phones call
 * them, and adding a parameter would make the existing call ambiguous.
 *
 * ---------------------------------------------------------------------------
 * ❗ The deduplication is in Postgres, not here
 * ---------------------------------------------------------------------------
 * `record_session_open` writes at most one row per member per platform per day
 * and returns quietly otherwise, so this is safe to call on every foreground.
 * Doing it that way round matters: a guard in a React effect would be defeated
 * by a remount, a fast refresh, or the app being killed and relaunched, and the
 * table would fill with one row per app switch.
 *
 * Nothing but the day, the platform and the actor is recorded. No screen, no
 * route, no duration, no device model, no address -- the question is "did this
 * person come back", and that is answered by one row a day.
 */
export function recordSessionOpen(): void {
  void supabase
    .rpc("record_session_open", { p_platform: platform })
    .then(undefined, () => {
      // Deliberately silent, like every other measurement here.
    });
}
