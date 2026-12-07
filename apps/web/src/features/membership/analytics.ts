/**
 * The names a client may record.
 *
 * `product_events` constrains `event` to a known list and the recording
 * function swallows every exception, so that a measurement can never break a
 * purchase. The consequence is that a misspelt event name is discarded in
 * silence -- no error, no log, no row -- and the funnel reads as though nobody
 * reached that step rather than as though the pipeline is broken.
 *
 * A union type is the cheapest place to catch that: a typo stops being a
 * measurement that quietly disappears and becomes a build failure. Mobile
 * declares the same union in `apps/mobile/src/features/membership/analytics.ts`;
 * both are checked against the database's own allowlist by
 * `npm run analytics:probe`, which is what keeps the three in step.
 *
 * It used to be only the payment funnel: everything before the paywall was
 * recorded by the database on the write itself, so there was no client name to
 * get wrong. Three names have joined it, each because the row needs a platform
 * on it and the database could not supply one -- see the notes below.
 *
 * Type only, deliberately -- no imports. The web app records from a client
 * component and from server components, which need different Supabase clients,
 * and a module importing either could not be shared by both.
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
  /*
   * The two the clients now record directly, so that the row carries a
   * platform. `record_discovery_view()` and `record_profile_view()` take no
   * arguments and cannot gain one -- APKs on people's phones call them, and a
   * parameter with a default would make the existing call ambiguous -- so the
   * new call goes through `record_product_event` with the same event name.
   */
  | "discovery_viewed"
  | "profile_viewed"
  /*
   * "A member opened Eraya today." Recorded through `record_session_open`
   * rather than `record_product_event`, so the one-row-per-member-per-day
   * deduplication lives in Postgres instead of in a React effect. Named here
   * because this client records it, which is what this union is a list of.
   */
  | "session_opened";
