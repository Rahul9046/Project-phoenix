-- ---------------------------------------------------------------------------
-- Who may be emailed: a confirmed address, and not one that is finished
-- ---------------------------------------------------------------------------
--
-- Two gaps left open by `20261130100100_activity_digest.sql`, both found by
-- running the thing rather than by reading it, and both harmless on the day
-- they were found for reasons that are not guaranteed to hold tomorrow.
--
-- ---------------------------------------------------------------------------
-- 1. A confirmed address
-- ---------------------------------------------------------------------------
-- `activity_digest_candidates` never looked at `auth.users` at all, and the
-- worker resolved an address with `getUserById().email` -- a column that is
-- populated the moment the row exists, which is BEFORE anybody has proved they
-- can receive mail there.
--
-- Every sign-in route Eraya has happens to confirm the address: a one-time
-- code is proof of receipt by construction, and Google asserts it. So all 102
-- auth users are confirmed today and this predicate excludes nobody. That is
-- precisely why it belongs in the schema now rather than after the first
-- account that is not: an address typed with a typo, an address changed and not
-- yet re-verified, or an account created by hand sits in that column looking
-- identical to a confirmed one -- and what would be sent to it is a report of
-- who is interested in whom.
--
-- ---------------------------------------------------------------------------
-- 2. A suppression list, because the provider's cannot be read
-- ---------------------------------------------------------------------------
-- Resend keeps its own suppression list and the digest key cannot read it: the
-- key is send-only. So "has this address bounced?" is not a question Eraya can
-- ask the provider, and the permission that would make it possible would also
-- let the key enumerate every address the account has ever sent to.
--
-- Hence a local list, fed from two places, with very different standing:
--
--   the `resend-webhook` function, which is authoritative -- a hard bounce is
--   asynchronous, so an inbound event is the ONLY way Eraya can learn an
--   address is dead;
--
--   the worker, when a send fails with a 4xx that names the RECIPIENT. A 4xx
--   that does not name the recipient is about the message and suppresses
--   nobody; see the allowlist in `_shared/suppression.ts`.
--
-- ---------------------------------------------------------------------------
-- What this migration deliberately does NOT do
-- ---------------------------------------------------------------------------
--   * It opens no switch. `activity_digest_enabled` and
--     `moderation_reminder_enabled` are untouched and both still read `false`,
--     so applying this changes what WOULD be sent and sends nothing.
--   * It creates no schedule and installs no extension.
--   * It provides no way to REMOVE a suppression. Clearing one is a deliberate
--     act by the operator with a `delete` they have to write, because the
--     failure mode of a convenient un-suppress function is somebody emptying
--     the list to "fix" a quiet digest and mailing every address that has
--     already bounced -- which is how a sending domain gets suspended, and the
--     domain also carries sign-in.

-- ---------------------------------------------------------------------------
-- The hash, so the list holds no addresses in the clear
-- ---------------------------------------------------------------------------
--
-- SHA-256 of the lowercased, trimmed address. Lowercase and trim and nothing
-- else: no stripping of dots, no cutting at a `+`. Those are one provider's
-- conventions rather than SMTP's, and applying them would make
-- `a.b@example.com` and `ab@example.com` the same address at a provider where
-- they are two different people -- suppressing a stranger because somebody
-- whose address resembled theirs bounced.
--
-- The hash is not a security boundary and is not pretending to be one: the
-- space of real email addresses is small enough to enumerate, so anybody who
-- can read this table could recover the addresses from it. It is a
-- minimisation -- the table needs to answer "is this one on the list?", which
-- needs no plaintext -- and the actual protection is that the table is
-- service-role only, like `auth_events` and `notification_deliveries`.
--
-- `extensions.digest` is pgcrypto, which this project already has: the applied
-- `20261130100100` uses `extensions.gen_random_bytes` from the same extension.

create or replace function public.notification_email_hash(p_email text)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when coalesce(btrim(p_email), '') = '' then null
    else encode(extensions.digest(lower(btrim(p_email)), 'sha256'), 'hex')
  end;
$$;

comment on function public.notification_email_hash(text) is
  'SHA-256 of the lowercased, trimmed address. Lowercase and trim only -- dot and plus folding are one provider''s convention and would conflate distinct people. Minimisation, not a security boundary.';

revoke execute on function public.notification_email_hash(text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The list
-- ---------------------------------------------------------------------------
--
-- Keyed on the PROFILE, and that is the decision in this table worth arguing
-- about.
--
-- Every ESP keys its suppression list on the address and keeps it for ever,
-- deliberately outliving any account: that is what stops a re-registration
-- re-mailing a dead mailbox. Doing the same here would create a new category
-- of data that survives account deletion, which Eraya's privacy policy does
-- not describe -- and the last feature that needed a retention sentence was
-- held until the owner wrote one. A suppression is also not needed after
-- deletion to do its job: with no profile row there is no candidate, so a
-- deleted account receives nothing regardless.
--
-- So `on delete cascade`, the suppression goes when the account goes, and the
-- case it therefore does not cover -- the same address registering again after
-- a hard bounce -- stays covered by RESEND's own list, which is the layer that
-- should own a fact that outlives an account. This is a smaller promise than
-- an ESP makes and it is the one Eraya's stated retention actually supports.
--
-- `email_hash` is carried alongside rather than as the key so the worker can
-- also ask the question about an address directly, which catches a member who
-- changed their address to one already suppressed under another live account.
-- Not unique: two rows may share a hash after an address change, and that is
-- harmless -- the checks below are `exists`, so a duplicate changes nothing.

create table public.notification_suppressions (
  profile_id uuid primary key
    references public.profiles (id) on delete cascade,

  /* Never the address itself. See `notification_email_hash`. */
  email_hash text not null,

  reason text not null
    check (reason in ('hard_bounce', 'complaint', 'invalid_address',
                      'provider_suppressed', 'manual')),

  /* Short, for diagnosis: `permanent/General`, `send/422`. Never a subject,
     never a body, never the address. */
  detail text,

  /*
   * The FIRST reason is kept and later ones only bump the counters. A
   * suppression records the moment a relationship ended, and the thing that
   * ended it does not improve by being overwritten with whatever happened
   * next.
   */
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  occurrences integer not null default 1
);

comment on table public.notification_suppressions is
  'Addresses that must never be emailed again: permanent bounces, spam complaints, and recipient-level rejections. Holds a SHA-256 of the address, never the address. Keyed on the profile and cascades with it, so it creates no retention category beyond account deletion -- Resend''s own list owns the part that must outlive an account.';

create index notification_suppressions_by_hash
  on public.notification_suppressions (email_hash);

-- Operations data, like `auth_events`, `ops_config` and
-- `notification_deliveries`: RLS on, no policies, service role only. Whether
-- Eraya can still reach somebody is not a member-facing fact, and a member who
-- could read this table could learn which of their matches has a dead mailbox.
alter table public.notification_suppressions enable row level security;
revoke all on public.notification_suppressions from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Asking, and recording
-- ---------------------------------------------------------------------------

create or replace function public.notification_email_suppressed(p_email text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.notification_suppressions s
     where s.email_hash = public.notification_email_hash(p_email)
  );
$$;

comment on function public.notification_email_suppressed(text) is
  'Is this address on the suppression list? Asked by the worker after it resolves an address, which is the layer that still holds when the address on the account is not the one the candidate query matched. Service role only.';

revoke execute on function public.notification_email_suppressed(text)
  from public, anon, authenticated;

/*
 * Record an address as finished.
 *
 * Returns true when a row was written or bumped, false when the address
 * belongs to no account -- which is not an error. The webhook can be told
 * about a bounce for somebody who deleted their account in the interval, and
 * there is nothing to suppress: no profile, no candidate, no email.
 *
 * ❗ `p_reason` is checked by the table's constraint rather than here, so an
 * unrecognised reason RAISES. That is the right direction: the callers are the
 * worker and the webhook, both of which pass a value from a closed TypeScript
 * union, so a value this function has never seen means one of them has been
 * changed without the schema -- and a silent `else 'manual'` would hide that
 * while recording something untrue about why a member stopped being emailed.
 */
create or replace function public.suppress_notification_email(
  p_email text,
  p_reason text,
  p_detail text default null,
  p_profile uuid default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hash text := public.notification_email_hash(p_email);
  v_profile uuid;
begin
  if v_hash is null then
    return false;
  end if;

  /*
   * The caller's profile id is a hint, not the authority. The webhook has only
   * an address, so the address is resolved here -- and when the caller DOES
   * pass an id it is still checked against a real profile, so a stale id
   * cannot write a row that no deletion will ever clean up.
   */
  select p.id into v_profile
    from public.profiles p
    join auth.users u on u.id = p.id
   where (p_profile is not null and p.id = p_profile)
      or (p_profile is null
          and lower(btrim(coalesce(u.email, ''))) = lower(btrim(p_email)))
   limit 1;

  if v_profile is null then
    return false;
  end if;

  insert into public.notification_suppressions
    (profile_id, email_hash, reason, detail)
  values
    (v_profile, v_hash, p_reason, left(coalesce(p_detail, ''), 120))
  on conflict (profile_id) do update
    set last_seen_at = now(),
        occurrences = public.notification_suppressions.occurrences + 1,
        -- The hash is refreshed because an address change is exactly when a
        -- stale one would stop matching. The reason is NOT: see the table.
        email_hash = excluded.email_hash;

  return true;
end;
$$;

comment on function public.suppress_notification_email(text, text, text, uuid) is
  'Record an address as permanently undeliverable. Returns false when the address belongs to no account, which is not an error. The first reason is kept; later calls bump occurrences. Service role only.';

revoke execute on function public.suppress_notification_email(text, text, text, uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Who could be emailed today -- now with both exclusions
-- ---------------------------------------------------------------------------
--
-- Replaces the body in `20261130100100`. Unchanged: it returns NO email
-- address, every safety rule stays where it was, and the shape of the result
-- is identical so the deployed worker keeps working against it.
--
-- Added, and only these:
--
--   `join auth.users` with `email_confirmed_at is not null` and a non-empty
--   address. A join rather than a sub-select so a member with no auth row at
--   all -- which should not exist, and did once, in a half-deleted account --
--   is excluded rather than silently passing a `not exists`.
--
--   two suppression terms. By profile, which is the common case, and by the
--   hash of the address currently on the account, which catches a member who
--   changed it to one already suppressed elsewhere.
--
-- ❗ The address is joined but never selected. That property is what makes a
-- leak of this function's output not a leak of an address list, and it is
-- checked by `digest:invariants`.

create or replace function public.activity_digest_candidates(
  p_limit integer default 200
)
returns table (
  profile_id uuid,
  ui_locale text,
  unsubscribe_token text,
  -- What is waiting, which is what the email reports.
  interests integer,
  matches integer,
  unread integer,
  -- What arrived since the last digest, which is what the decision uses.
  fresh_interests integer,
  fresh_matches integer,
  fresh_unread integer
)
language sql
stable
security definer
set search_path = public
as $$
  with today as (select (now() at time zone 'utc')::date as d),
  default_optin as (
    select coalesce(
      (select value #>> '{}' from public.ops_config
        where key = 'activity_digest_default_optin')::boolean,
      false
    ) as on
  ),
  eligible as (
    select p.id, p.ui_locale, ns.unsubscribe_token, ns.activity_digest
      from public.profiles p
      join auth.users u on u.id = p.id
      left join public.notification_settings ns on ns.profile_id = p.id
      cross join default_optin
     where p.account_kind = 'member'
       and p.onboarding_stage = 'onboarding_completed'
       and p.suspended_at is null
       -- Consent. An explicit false is final; null defers to the default.
       and (
         ns.activity_digest is true
         or (ns.activity_digest is null and default_optin.on)
       )
       -- A row must exist to carry a token, so a member with no settings row
       -- cannot be emailed even when the default is open. The preferences
       -- screen and the backfill both create one.
       and ns.unsubscribe_token is not null
       -- An address, and one the member has proved they can receive mail at.
       -- `email` is populated before any proof; `email_confirmed_at` is the
       -- proof. See the note at the top of this migration.
       and coalesce(btrim(u.email), '') <> ''
       and u.email_confirmed_at is not null
       -- Permanently bounced, complained, or rejected by the recipient's own
       -- server. Both directions: this member, and this address.
       and not exists (
         select 1 from public.notification_suppressions s
          where s.profile_id = p.id
       )
       and not exists (
         select 1 from public.notification_suppressions s
          where s.email_hash = public.notification_email_hash(u.email)
       )
  ),
  last_sent as (
    select distinct on (d.profile_id)
      d.profile_id,
      d.interests_notified,
      d.matches_notified,
      d.unread_notified,
      d.completed_at
    from public.notification_deliveries d
    where d.kind = 'activity_digest' and d.status = 'sent'
    order by d.profile_id, d.digest_date desc, d.id desc
  )
  select
    e.id,
    e.ui_locale,
    e.unsubscribe_token,
    public.interests_pending_for(e.id),
    -- Matches were always decided on arrival time; the other two now are too.
    public.new_connections_for(e.id, ls.completed_at),
    public.unread_conversations_for(e.id),
    public.interests_pending_since(e.id, ls.completed_at),
    public.new_connections_for(e.id, ls.completed_at),
    public.unread_conversations_since(e.id, ls.completed_at)
  from eligible e
  cross join today
  left join last_sent ls on ls.profile_id = e.id
  where not exists (
    select 1 from public.notification_deliveries d
     where d.profile_id = e.id
       and d.kind = 'activity_digest'
       and d.digest_date = today.d
  )
  order by e.id
  limit greatest(1, least(coalesce(p_limit, 200), 1000));
$$;

comment on function public.activity_digest_candidates(integer) is
  'Members who may be emailed a digest today: what is waiting, and how much of it arrived since their last digest. Requires a CONFIRMED address and excludes suppressed ones. Returns no email address, deliberately. Service role only.';

revoke execute on function public.activity_digest_candidates(integer)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The moderator reminder -- the same two exclusions
-- ---------------------------------------------------------------------------
--
-- This one already joined `auth.users`, to match the allowlist on address, and
-- already required a non-empty address. It did not require a confirmed one,
-- and the consequence is specific rather than theoretical: a moderator is
-- enrolled by writing an ADDRESS into `ops_config.moderation_admins`, so a
-- typo there matches whatever account happens to hold the mistyped address.
-- The reminder carries no member data -- a count and a link, deliberately --
-- but it would hand a stranger the address of the admin dashboard.

create or replace function public.moderation_reminder_candidates()
returns table (
  profile_id uuid,
  ui_locale text,
  pending integer,
  oldest_hours integer
)
language sql
stable
security definer
set search_path = public
as $$
  with today as (select (now() at time zone 'utc')::date as d),
  queue as (
    select
      count(*)::integer as pending,
      -- Whole hours, floored. A reminder saying "the oldest has waited 2 hours"
      -- is actionable; one saying 2.4 is pretending to a precision nobody needs.
      coalesce(
        floor(extract(epoch from (now() - min(ph.created_at))) / 3600)::integer,
        0
      ) as oldest_hours
    from public.profile_photos ph
    where ph.moderation_state = 'pending'
  ),
  admins as (
    select lower(btrim(allowed.email)) as email
      from public.ops_config c,
           jsonb_array_elements_text(c.value) as allowed(email)
     where c.key = 'moderation_admins'
  )
  select
    p.id,
    p.ui_locale,
    queue.pending,
    queue.oldest_hours
  from public.profiles p
  join auth.users u on u.id = p.id
  join public.notification_settings ns on ns.profile_id = p.id
  join admins on admins.email = lower(btrim(coalesce(u.email, '')))
  cross join queue
  cross join today
  where ns.moderation_reminder is true
    and coalesce(btrim(u.email), '') <> ''
    -- Enrolled by address, so the address has to have been proved.
    and u.email_confirmed_at is not null
    -- Permanently undeliverable, by profile and by address.
    and not exists (
      select 1 from public.notification_suppressions s
       where s.profile_id = p.id
    )
    and not exists (
      select 1 from public.notification_suppressions s
       where s.email_hash = public.notification_email_hash(u.email)
    )
    -- Nothing to do means no email. This is what keeps it quiet.
    and queue.pending > 0
    -- At most one per moderator per day, same mechanism as the member digest.
    and not exists (
      select 1 from public.notification_deliveries d
       where d.profile_id = p.id
         and d.kind = 'moderation_queue'
         and d.digest_date = today.d
    )
  order by p.id;
$$;

comment on function public.moderation_reminder_candidates() is
  'Moderators who should be reminded that photographs are waiting: currently in ops_config.moderation_admins AND moderation_reminder = true, with a CONFIRMED, unsuppressed address, and only when at least one photograph is pending. Never counts the grandfathered backlog. Returns no email address. Service role only.';

revoke execute on function public.moderation_reminder_candidates()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The pilot ceiling: five MEMBER digests a day, without silencing the queue
-- ---------------------------------------------------------------------------
--
-- Every cap in `20261130100100` is shared, because the Resend allowance is
-- shared. That is right for protecting the provider and wrong for a pilot.
--
-- The first days of this feature are meant to send five member digests, so
-- that what is learned about an email nobody has ever received is learned from
-- five people rather than from thirty. Lowering `activity_digest_daily_cap` to
-- five would achieve that and would also silence the moderator reminder: the
-- member digest runs first in the same invocation and would take the whole
-- allowance before the reminder asked for any of it. Moderation is live, a new
-- photograph is invisible until a person approves it, and nothing else tells
-- that person one has arrived -- so starving the reminder to run a cautious
-- pilot trades a small risk for a real one.
--
-- Hence a second, narrower ceiling that applies to the member digest alone.
-- The shared caps still bound everything, and `runDigest` takes the smaller of
-- the two. Raising it after the pilot is one update with no deploy.

insert into public.ops_config (key, value) values
  ('activity_digest_member_daily_cap', '5'::jsonb)
on conflict (key) do nothing;

/*
 * The per-kind count the ceiling is measured against.
 *
 * ❗ A SECOND function rather than a third column on `digest_sent_counts`, and
 * the local stack is what settled that.
 *
 * The obvious version added `today_digests integer` to the existing function's
 * return type. `create or replace function` REFUSES that -- "cannot change
 * return type of existing function" -- so the migration would have failed on
 * apply, against production, after the backup step and in the middle of a
 * sequence. The fix available at that point is `drop function` first, which
 * works and brings its own question: a drop takes the grants with it and
 * relies on the project's default privileges handing them back.
 *
 * A separate function has neither problem. `digest_sent_counts` is untouched,
 * so the deployed worker keeps reading exactly what it reads today, and the
 * new worker asks this as well.
 *
 * `status <> 'skipped'` matches the original: a claimed slot that resolved to
 * nobody cost no provider request, so counting it would shrink the day's
 * allowance for a send that never happened.
 */
create or replace function public.digest_sent_count_for_kind(p_kind text)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer
    from public.notification_deliveries d
   where d.digest_date = (now() at time zone 'utc')::date
     and d.kind = p_kind
     and d.status <> 'skipped';
$$;

comment on function public.digest_sent_count_for_kind(text) is
  'Notifications of one kind claimed or sent today. Separate from digest_sent_counts, whose return type cannot be extended in place -- and leaving that one alone keeps an already-deployed worker working. Service role only.';

revoke execute on function public.digest_sent_count_for_kind(text)
  from public, anon, authenticated;
