-- Being able to tell a quiet visit from an abandonment, and a phone from a
-- browser.
--
-- ---------------------------------------------------------------------------
-- What was wrong, measured on 2026-12-06
-- ---------------------------------------------------------------------------
--
-- Two holes, and both of them made the retention numbers unreadable rather
-- than merely incomplete.
--
--   1. `product_events.platform` was NULL on 3034 of 3060 rows. It is only
--      ever passed by the payment funnel, which almost nobody reaches, so the
--      web/Android split of the MEMBER BASE was not known at all. The only
--      proxy available was `auth.sessions.user_agent` -- 43 android-ish, 45
--      browser-ish, 60 null -- which is a count of sessions and not of people,
--      and which said nothing about which client any particular member used.
--
--   2. Every event in the table is an ACTION. A member who opened the app,
--      read their home screen, looked at nobody and closed it again wrote
--      nothing, and is indistinguishable from a member who never came back.
--      "86 of 102 never returned after their first day" is therefore a floor
--      and not a figure: some unknown share of those 86 did return and simply
--      did not touch anything.
--
-- The second one is the expensive one. The whole case for notifying anybody
-- rests on how many members come back, and the product could not tell the
-- difference between somebody who came back and read, and somebody who was
-- gone.
--
-- ---------------------------------------------------------------------------
-- What this adds, and what it refuses to add
-- ---------------------------------------------------------------------------
--
-- One event. `session_opened`, recorded at most once per member per platform
-- per day, carrying nothing but the day, the platform and the actor.
--
-- ❗ Not a screen view, not a route, not a duration, not a referrer, not an IP
-- and not a device model. The question being answered is "did this person come
-- back", and that question is answered by one row a day. Anything finer would
-- be a log of how somebody spends their evening, on a product whose members are
-- rebuilding after a divorce or a death, and `20260911100200` already refused
-- to count how often a member reads their own conversations for exactly this
-- reason.
--
-- The platform rides along on it, which is the other half of the fix: one row a
-- day per client means the member base can be split by client without stamping
-- a platform onto events whose signature cannot change -- `express_interest`
-- and the three triggers are called by APKs already on people's phones, and
-- adding a parameter to any of them would make the two-argument call ambiguous
-- and break interest on every installed build.
--
-- ---------------------------------------------------------------------------
-- The ceiling on what this can cost
-- ---------------------------------------------------------------------------
--
-- 128 members x 3 platforms = 384 rows a day in the absolute worst case, and
-- in practice one row per active member per day: at the current 38-active-in-7
-- -days rate, under 20 rows a day. The existing table holds 3060 rows in
-- fifteen months.
--
-- ❗ The deduplication is in BOTH the function and a unique index, and the
-- first version of this migration had only the function. That was wrong, and
-- `npm run engagement:local` §3 measured it: eight simultaneous calls wrote
-- THREE rows.
--
-- The reasoning that left the index out was that a unique index would make a
-- duplicate an ERROR, which `record_product_event` swallows, so the second open
-- of the day would be discarded either way. The first half is avoidable -- `on
-- conflict do nothing` is not an error -- and the second half assumed the
-- function's own check could not be raced. It can: `if exists (...) then
-- return; end if; insert` is two statements, and at READ COMMITTED two
-- transactions that arrive together both see no row and both insert.
--
-- That is not a hypothetical arrival pattern. `docs/24-engagement-measurement
-- .md` defines a **session** as "one `session_opened` row: one member, one
-- platform, one UTC day", so a duplicate does not merely add a row -- it
-- inflates the one figure this event exists to produce, in the same direction
-- the migration was written to correct.
--
-- So: the `exists` stays as the cheap common-case fast path, and the unique
-- index is what actually holds the promise.

-- ---------------------------------------------------------------------------
-- 1. The allowlist
-- ---------------------------------------------------------------------------
--
-- ❗ Two changes, not one, and `20260911100300` is the migration that learnt
-- it the hard way: an event name that is not on this list is dropped in
-- silence, because the check fails inside a function that catches everything.
-- The instrumentation alone would have recorded nothing at all and nothing
-- would have said so.

alter table public.product_events
  drop constraint if exists product_events_known_event;

alter table public.product_events
  add constraint product_events_known_event check (
    event in (
      -- Payments, unchanged.
      'membership_screen_viewed',
      'payment_plan_selected',
      'payment_order_created',
      'payment_checkout_opened',
      'payment_cancelled',
      'payment_failed',
      'payment_verified',
      'premium_activated',

      -- Everything before the paywall, unchanged.
      'registration_started',
      'onboarding_completed',
      'discovery_viewed',
      'profile_viewed',
      'interest_expressed',
      'connection_created',
      'conversation_started',

      -- The one addition. A member opened Eraya today, on this platform.
      'session_opened'
    )
  );

-- ---------------------------------------------------------------------------
-- 2. The index the deduplication needs
-- ---------------------------------------------------------------------------
--
-- `product_events_event_idx` is `(event, occurred_at desc)`, which cannot serve
-- "has THIS member already opened today" without scanning every session_opened
-- row in the window. This one can, and it is the first index on the table that
-- leads with the actor -- which the funnel queries in the analysis also wanted
-- and had to full-scan for.
--
-- Partial on `actor is not null`, because the three trigger-written events are
-- the only rows that can be null and none of them is ever looked up this way.

create index if not exists product_events_actor_event_idx
  on public.product_events (actor, event, occurred_at desc)
  where actor is not null;

-- ---------------------------------------------------------------------------
-- 2b. The index that actually holds "at most once per day"
-- ---------------------------------------------------------------------------
--
-- ❗ `nulls not distinct`, which is the whole reason this works.
--
-- `platform` is nullable and a NULL platform is a real bucket -- a client that
-- sends nothing, or sends something unrecognised, records one row a day rather
-- than none. Under the DEFAULT `nulls distinct`, every NULL is unique to
-- itself, so this index would constrain the three named platforms and let the
-- null bucket grow one row per call: the one bucket that cannot be reconstructed
-- afterwards, unprotected, and nothing would have said so.
--
-- `date_trunc('day', occurred_at, 'UTC')` -- the THREE-argument form, because
-- the two-argument one is only STABLE (its answer depends on the session's
-- TimeZone) and cannot appear in an index. The three-argument form is
-- IMMUTABLE, and naming UTC explicitly is what makes the index and the
-- function's own predicate agree by construction rather than by both happening
-- to run on a connection whose TimeZone is UTC.
--
-- Partial on the event, so it costs nothing for the other fifteen event names
-- and nothing at all for the three trigger-written rows with a null actor.

create unique index if not exists product_events_one_session_per_day_idx
  on public.product_events (actor, date_trunc('day', occurred_at, 'UTC'), platform)
  nulls not distinct
  where event = 'session_opened' and actor is not null;

-- ---------------------------------------------------------------------------
-- 3. Recording it
-- ---------------------------------------------------------------------------
--
-- The same contract as `record_product_event`, written on the assumption that
-- the caller may be hostile: the actor comes from the token and is never an
-- argument, the platform is narrowed to the three the table allows, and it
-- never raises. A home screen that failed because its measurement failed would
-- be a worse product than one with no measurement at all.
--
-- An unrecognised platform becomes NULL rather than aborting the insert. A
-- fourth client one day, or a client that sends something unexpected, should
-- cost the platform split and not the session count -- the session count is the
-- part nothing else can reconstruct.

create or replace function public.record_session_open(p_platform text default null)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me uuid := (select auth.uid());
  narrowed text := case
    when p_platform in ('android', 'ios', 'web') then p_platform
    else null
  end;
begin
  if me is null then
    return;
  end if;

  /*
   * One row per actor, per platform, per day.
   *
   * The day boundary is UTC, named explicitly rather than inherited from the
   * connection's TimeZone. It is deliberately NOT the member's local midnight:
   * nothing here needs to agree with a calendar a member reads, and a boundary
   * that moved with a timezone would make "distinct active days" -- the figure
   * this event exists to produce -- depend on where somebody was standing.
   *
   * ❗ Written the same way as `product_events_one_session_per_day_idx`, so the
   * check and the constraint cannot disagree about which day it is. The index
   * HAS to say UTC (the two-argument `date_trunc` is only STABLE and is not
   * indexable), so this says UTC too.
   *
   * A NULL platform is its own bucket, via `is not distinct from`, so a client
   * that sends nothing still records one session a day rather than none.
   *
   * This `exists` is the fast path and NOT the guarantee. It is raceable --
   * two statements, READ COMMITTED -- and eight simultaneous calls wrote three
   * rows before the unique index existed. It is kept because it answers the
   * common case (a member reopening the app all day) without touching the table
   * at all.
   */
  if exists (
    select 1
      from public.product_events e
     where e.actor = me
       and e.event = 'session_opened'
       and e.platform is not distinct from narrowed
       and date_trunc('day', e.occurred_at, 'UTC') = date_trunc('day', now(), 'UTC')
  ) then
    return;
  end if;

  /*
   * ❗ `on conflict do nothing` is what makes the promise true.
   *
   * Bare, with no conflict target: the partial unique index is awkward to infer
   * and there is nothing to be gained by naming it -- any unique violation on
   * this row means somebody else recorded today's visit a microsecond ago,
   * which is the outcome this function wants anyway.
   *
   * It is also NOT an error, which matters: the handler below swallows
   * everything, so a plain `insert` racing the index would be discarded in
   * silence and indistinguishable from a deduplication. This way the only
   * things that reach the handler are the genuine faults.
   */
  insert into public.product_events (event, actor, platform)
  values ('session_opened', me, narrowed)
  on conflict do nothing;
exception
  when others then
    -- A rejected event name, a serialization failure, anything. Swallowed on
    -- purpose: this is a measurement, and a home screen that failed because its
    -- measurement failed would be a worse product than one with no measurement.
    return;
end;
$$;

comment on function public.record_session_open(text) is
  'Records that a member opened Eraya today on this platform, at most once per member per platform per day. Carries no screen, route, duration, device or address.';

/*
 * ❗ `revoke ... from public`, not from `anon`.
 *
 * `create function` grants EXECUTE to PUBLIC and `anon` inherits it, so
 * revoking from `anon` alone does nothing at all -- the repository convention
 * `scripts/security-probe.mjs` checks for.
 *
 * And the function is `plpgsql` with a `SET` clause, so it is not inlinable:
 * `eraya-inlinable-function-revoke-hole` records that a plain-SQL function with
 * no `security definer` and no `SET` can have its revoke ignored on a warmed
 * connection. This one has both.
 */
revoke execute on function public.record_session_open(text) from public, anon;
grant execute on function public.record_session_open(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Putting away a prompt
-- ---------------------------------------------------------------------------
--
-- The profile-completion card on both home screens needs somewhere to record
-- that a member has closed it, and it has to be the database rather than the
-- device: the same person on the phone and on the website is one person, and a
-- card dismissed on Tuesday reappearing on Wednesday on the other client is the
-- product forgetting what it was told.
--
-- Written through the existing "Members can update their own profile" policy,
-- the same route as religion, the city, the photograph visibility and the
-- openness preference. No new function, nothing for a future migration to
-- forget to re-grant, and the id comes from the session rather than from a
-- parameter -- so there is no path here that could dismiss somebody else's.
--
-- ❗ Nullable with no default and nothing backfilled. Null means "has not been
-- closed", which is true of every profile that existed before this column, and
-- the right thing to do about that is nothing.
--
-- This is NOT the digest prompt's dismissal. `notification_settings
-- .digest_prompt_dismissed_at` is about a consent question and is kept where
-- consent is kept; this is about a nudge to fill in a text box.

alter table public.profiles
  add column if not exists profile_prompt_dismissed_at timestamptz;

comment on column public.profiles.profile_prompt_dismissed_at is
  'When this member closed the profile-completion prompt on either client. Null means they have not. Never set on a member''s behalf, and it suppresses a nudge only -- it is not a preference about anything Eraya does.';
