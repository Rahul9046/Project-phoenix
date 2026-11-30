-- Telling a member that something happened.
--
-- ---------------------------------------------------------------------------
-- Why this exists
-- ---------------------------------------------------------------------------
--
-- Measured in production on 2026-11-30, across 95 member accounts:
--
--   197 positive interests have been sent. 12 were declined. 2 became the one
--   mutual match this product has. The other 183 -- ninety-three per cent --
--   are awaiting no answer at all, because nobody came back to look.
--
--   7 of 95 accounts have a sign-in recorded more than a day after they
--   registered.
--
-- The product is not failing to generate interest. It has no way to tell
-- anybody it happened. The only signal that exists is a thirty-second badge
-- poll inside the app, which requires the member to already be in the app --
-- which is the one thing they are not doing.
--
-- So: one email a day, at most, when there is something waiting that this
-- member has not already been told about.
--
-- ---------------------------------------------------------------------------
-- What this migration deliberately does NOT do
-- ---------------------------------------------------------------------------
--
-- Send anything. On apply, every gate below is shut:
--
--   * `activity_digest_enabled` is `false`. The worker refuses outright.
--   * `activity_digest_default_optin` is `false`, so a member who has never
--     expressed a preference is NOT a recipient.
--   * the `pg_cron` job is created with `active = false`, so the schedule
--     exists and never fires.
--
-- Applying this is therefore inert, and that is the point: there is no window
-- between "the schema is there" and "somebody decided to start emailing
-- people". Three separate switches have to be thrown by hand, and each one is
-- a different decision.
--
-- ---------------------------------------------------------------------------
-- Consent, stated rather than assumed
-- ---------------------------------------------------------------------------
--
-- `notification_settings.activity_digest` is **nullable**, and null is not a
-- synonym for false. It means *this member has never been asked*. That
-- distinction is the whole consent model:
--
--   true   -- they chose to receive it. Always eligible.
--   false  -- they chose not to, or unsubscribed. NEVER eligible, whatever
--            else is configured. There is no setting that overrides this.
--   null   -- never asked. Eligible only if `activity_digest_default_optin`
--            is true, which is an owner decision about whether an activity
--            notice is service communication or marketing, and is false here.
--
-- Signing up is not consent to being emailed about engagement, so the default
-- is not to email. If the owner later decides this is service communication,
-- that is one `ops_config` update, taken deliberately and after a notice --
-- not a side effect of deploying code.
--
-- ---------------------------------------------------------------------------
-- One implementation of each safety rule
-- ---------------------------------------------------------------------------
--
-- The counts a digest reports have to agree exactly with the badge the member
-- sees when they arrive, and must respect blocks, suspension, demonstration
-- isolation and deletion. The temptation is to re-derive those rules here,
-- server-side, because the existing functions are all `auth.uid()`-scoped and
-- a digest worker has no session.
--
-- Re-deriving a safety rule produces two implementations, and the copy that
-- drifts is always the one nobody is looking at. So instead:
--
--   * `interests_received_count()` is rewritten to delegate to a new
--     parameterised `interests_pending_for(uuid)`. The body MOVED; it was not
--     copied. Both clients go on calling the same entry point and get the same
--     answer they got yesterday.
--
--   * `member_profile_visible(viewer, member)` names the three-term
--     visibility rule that `member_profile()` applies inline. `member_profile`
--     is deliberately NOT rewritten here -- its body is large and is changed
--     again by the still-unapplied `20261127100100`, so touching it would
--     create exactly the sync problem this is avoiding. Instead
--     `scripts/digest-invariants.mjs` asserts, mechanically, that the two
--     carry the same terms, and fails if either side gains one.

-- ---------------------------------------------------------------------------
-- Scheduling and outbound HTTP
-- ---------------------------------------------------------------------------
--
-- Both free on every Supabase plan, and neither installed before now.
-- `pg_cron` fires the job; `pg_net` makes the call to the Edge Function.
--
-- They live in their own schemas by Supabase convention. `pg_cron` only ever
-- works against the `postgres` database.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- ---------------------------------------------------------------------------
-- What a member has chosen
-- ---------------------------------------------------------------------------

create table public.notification_settings (
  profile_id uuid primary key
    references public.profiles (id) on delete cascade,

  /*
   * Null means never asked. See the consent note above -- this column having
   * three states rather than two is load-bearing, and a NOT NULL default
   * false would quietly destroy the distinction between "said no" and "was
   * never offered".
   */
  activity_digest boolean,

  /*
   * How an unsubscribe link works without a session.
   *
   * Somebody reading an email on a device they have never signed in on must be
   * able to stop the email. Requiring a sign-in to stop unwanted mail is the
   * oldest dark pattern there is, and it is also useless: the person who most
   * wants out is the person least likely to have a session.
   *
   * 32 random bytes, hex, from `pgcrypto`, which this project already has.
   * Unguessable, per member, and it carries no meaning -- it is not derived
   * from the id, the email or anything else, so it discloses nothing if it
   * leaks and can be rotated by updating one row.
   *
   * It is a capability to UNSUBSCRIBE and nothing else. The function that
   * accepts it can set one boolean to false. It cannot read a profile, cannot
   * re-subscribe, and cannot be replayed into anything but the state the
   * holder already asked for.
   */
  unsubscribe_token text not null unique
    default encode(extensions.gen_random_bytes(32), 'hex'),

  updated_at timestamptz not null default now()
);

comment on table public.notification_settings is
  'Per-member notification choices. A null activity_digest means never asked, which is not the same as declined -- see the migration header.';

comment on column public.notification_settings.activity_digest is
  'true = chose to receive; false = declined or unsubscribed, never overridable; null = never asked.';

comment on column public.notification_settings.unsubscribe_token is
  'Unguessable per-member capability allowing exactly one action without a session: set activity_digest to false.';

alter table public.notification_settings enable row level security;

/*
 * A member may see and change their own row, and nobody else's.
 *
 * `with check` as well as `using` on both write policies, because a `using`
 * clause alone governs which rows may be *targeted* and not what they may be
 * changed *to* -- an update could otherwise move a row onto somebody else's
 * profile id.
 */
create policy "Members read their own notification settings"
  on public.notification_settings for select
  to authenticated
  using (profile_id = auth.uid());

create policy "Members create their own notification settings"
  on public.notification_settings for insert
  to authenticated
  with check (profile_id = auth.uid());

create policy "Members change their own notification settings"
  on public.notification_settings for update
  to authenticated
  using (profile_id = auth.uid())
  with check (profile_id = auth.uid());

/*
 * ❗ The token is not readable by the member it belongs to, and that is
 * deliberate rather than an oversight.
 *
 * `authenticated` gets column-level SELECT on the two columns a preferences
 * screen needs. It does not get `unsubscribe_token`. A token readable by a
 * client ends up in a browser's network log, a crash report and an analytics
 * payload, and its only purpose is to work without a session -- so the member
 * has no use for it and the blast radius of it leaking is not worth the
 * convenience. The row-level policies above still apply; this narrows what
 * those policies can reach.
 *
 * No delete grant. The row is removed by the cascade when the account goes,
 * and a member deleting the row rather than setting the boolean would reset
 * them to "never asked" -- which would make an unsubscribe undo itself.
 */
revoke all on public.notification_settings from public, anon, authenticated;
grant select (profile_id, activity_digest, updated_at)
  on public.notification_settings to authenticated;
grant insert (profile_id, activity_digest) on public.notification_settings to authenticated;
grant update (activity_digest) on public.notification_settings to authenticated;

-- ---------------------------------------------------------------------------
-- What has already been sent
-- ---------------------------------------------------------------------------
--
-- Two jobs, and the second is the subtle one.
--
-- Idempotency: one row per member per kind per day, enforced by a unique
-- index rather than by the worker remembering. Two workers running at once
-- both try to insert; exactly one wins; the loser is told so and sends
-- nothing. See `claim_digest_slot` below.
--
-- Dedupe across days: the counts that were last reported are stored, so
-- tomorrow's worker can tell "three interests, still three, still unanswered"
-- from "three interests, now four". The first is not news and must not be sent
-- again; the second is.

create table public.notification_deliveries (
  id bigint generated always as identity primary key,

  profile_id uuid not null
    references public.profiles (id) on delete cascade,

  /* One kind today. A text column rather than an enum so adding a second
     notification does not need a type migration. */
  kind text not null,

  /* The day this claim is for, in UTC. The unique index below is what makes
     "at most one digest per member per day" true rather than intended. */
  digest_date date not null,

  /*
   * What was reported, so that unchanged activity is not reported twice.
   * Nullable because a row exists from the moment the slot is claimed, which
   * is before anything has been sent.
   */
  interests_notified integer,
  matches_notified integer,
  unread_notified integer,

  /*
   * Where the attempt got to. `claimed` is written first and is what makes the
   * claim atomic; everything else is an outcome.
   */
  status text not null default 'claimed'
    check (status in ('claimed', 'sent', 'failed', 'skipped')),

  attempts integer not null default 0,

  /* The provider's own id for the message, so a bounce can be traced back.
     Not the address, not the subject, not the body -- see the note below. */
  provider_message_id text,

  /* Short, for diagnosis. Never the recipient address and never content. */
  failure_reason text,

  claimed_at timestamptz not null default now(),
  completed_at timestamptz
);

/*
 * ❗ No email address, no subject line, no body, and no rendered copy is
 * stored here, ever.
 *
 * The address is already in `auth.users` and does not need a second home that
 * outlives the account differently. The body is reconstructible from the
 * counts if anybody ever needs to know what was said. Storing the rendered
 * email would turn this table into a copy of members' activity history in
 * prose, which is a far more sensitive object than the three integers it is
 * derived from.
 */
comment on table public.notification_deliveries is
  'One row per member per notification kind per UTC day. Carries the counts last reported, so unchanged activity is not reported twice. Deliberately stores no address, subject or body.';

create unique index notification_deliveries_one_per_day
  on public.notification_deliveries (profile_id, kind, digest_date);

/* The worker's own read: today's global totals, and this member's history. */
create index notification_deliveries_by_day
  on public.notification_deliveries (kind, digest_date, status);

create index notification_deliveries_latest
  on public.notification_deliveries (profile_id, kind, digest_date desc);

-- Operations data, like auth_events and ops_config: RLS on, no policies,
-- service role only. What Eraya has emailed somebody is not a member-facing
-- fact, and the totals are operational.
alter table public.notification_deliveries enable row level security;
revoke all on public.notification_deliveries from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The switches
-- ---------------------------------------------------------------------------

insert into public.ops_config (key, value) values
  -- ❗ THE KILL SWITCH. False means the worker refuses before reading anything.
  -- Shut on apply, and shutting it again is one update with no deploy.
  ('activity_digest_enabled', 'false'::jsonb),

  -- ❗ THE CONSENT DEFAULT. Whether a member who has never been asked counts
  -- as a recipient. False, because registration is not consent to engagement
  -- email. An explicit `false` on a member's own row is never overridden by
  -- this.
  ('activity_digest_default_optin', 'false'::jsonb),

  /*
   * Global ceilings, measured rather than guessed.
   *
   * Authentication and the digest share one Resend account, and auth must
   * never be the thing that gets starved -- a member who cannot receive a
   * sign-in link cannot use Eraya at all, whereas a member who misses a digest
   * has lost nothing they knew about.
   *
   * Verified from `auth_events` on 2026-11-30: `email_auth_requested` ran to
   * 48 in September, 60 in October and 39 in November. The busiest day in the
   * product's history was 59 (2026-10-31); the busiest in the last 30 days was
   * 15. So authentication's own worst day is about 60.
   *
   * ❗ The daily limit is the binding one, not the monthly. On Resend's free
   * tier -- which could NOT be confirmed from here, because the production key
   * is restricted to sending and cannot read the account -- the published
   * figures are 100/day and 3,000/month. 95 digests plus an auth spike of 15
   * would exceed 100 in a day while using a thirtieth of the month. Hence a
   * daily cap of 60 and a reserve of 40 held back for authentication.
   *
   * Both are deliberately low. They are a floor to grow from after the first
   * real send, not an estimate of demand.
   */
  ('activity_digest_daily_cap', '60'::jsonb),
  ('activity_digest_monthly_cap', '1200'::jsonb),
  ('activity_digest_auth_reserve_daily', '40'::jsonb),

  -- Bounded retries. A digest is not worth retrying hard: tomorrow's run
  -- carries the same news, because the dedupe is on the counts and not on the
  -- attempt.
  ('activity_digest_max_attempts', '2'::jsonb),

  -- Resend's documented request rate on the free tier is 2/second. The worker
  -- paces itself to this; a 429 is also handled, but being told off by a
  -- provider is not a control.
  ('activity_digest_sends_per_second', '2'::jsonb)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- The visibility rule, named once
-- ---------------------------------------------------------------------------
--
-- Exactly the three terms `member_profile()` applies: the other member has
-- finished onboarding, the two accounts are of the same kind, and neither has
-- blocked the other.
--
-- Suspension is deliberately NOT here, because it is not here in
-- `member_profile` either. Suspension hides a member from discovery; it does
-- not erase an existing conversation from the person on the other side of it.
-- The digest applies suspension where the product applies it -- to the
-- recipient, below -- rather than inventing a rule.

create or replace function public.member_profile_visible(
  p_viewer uuid,
  p_member uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.profiles p
     where p.id = p_member
       and p.onboarding_stage = 'onboarding_completed'
       and public.accounts_may_meet(p_viewer, p.id)
       and not exists (
         select 1 from public.member_blocks b
         where (b.blocker_id = p_viewer and b.blocked_id = p.id)
            or (b.blocker_id = p.id and b.blocked_id = p_viewer)
       )
  );
$$;

comment on function public.member_profile_visible(uuid, uuid) is
  'Whether p_viewer may see p_member at all: onboarded, same account kind, no block in either direction. The same three terms member_profile() applies inline; scripts/digest-invariants.mjs asserts they stay identical.';

revoke execute on function public.member_profile_visible(uuid, uuid) from public, anon;
grant execute on function public.member_profile_visible(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Interests pending, for a named member
-- ---------------------------------------------------------------------------
--
-- ❗ This is `interests_received_count()`'s body, MOVED rather than copied, with
-- `auth.uid()` replaced by a parameter. The entry point below now delegates to
-- it, so there is one implementation and both clients keep the answer they had
-- before this migration.

create or replace function public.interests_pending_for(p_member uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer
  from public.member_interests i
  join public.profiles p on p.id = i.from_id
  where i.to_id = p_member
    and i.kind = 'interested'
    and p.onboarding_stage = 'onboarding_completed'
    and public.accounts_may_meet(p_member, i.from_id)
    -- A suspended member is shown nobody, so they are shown no count of
    -- nobody either.
    and not exists (
      select 1 from public.profiles me
      where me.id = p_member and me.suspended_at is not null
    )
    -- And a suspended member is counted by nobody.
    and p.suspended_at is null
    and not exists (
      select 1 from public.member_interests mine
      where mine.from_id = p_member and mine.to_id = i.from_id
    )
    and not exists (
      select 1 from public.member_blocks b
      where (b.blocker_id = p_member and b.blocked_id = i.from_id)
         or (b.blocker_id = i.from_id and b.blocked_id = p_member)
    );
$$;

comment on function public.interests_pending_for(uuid) is
  'Positive interests awaiting this member''s answer. The body interests_received_count() used to carry, parameterised so a server-side worker can ask it for somebody else.';

revoke execute on function public.interests_pending_for(uuid) from public, anon, authenticated;

-- Unchanged for every caller: same name, same signature, same answer. It is a
-- one-line delegation now, which is the only way to be certain the badge and
-- the email cannot disagree.
create or replace function public.interests_received_count()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select public.interests_pending_for(auth.uid());
$$;

comment on function public.interests_received_count() is
  'Positive interests awaiting the caller''s answer. Delegates to interests_pending_for(auth.uid()) so the digest and the badge share one implementation.';

revoke execute on function public.interests_received_count() from public, anon;
grant execute on function public.interests_received_count() to authenticated;

-- ---------------------------------------------------------------------------
-- Conversations and connections, for a named member
-- ---------------------------------------------------------------------------
--
-- `my_conversations()` cannot be reused directly: it is `auth.uid()`-scoped
-- through `member_profile()`, and a worker has no session. What it decides is
-- reproduced here by *calling the same authorities* rather than by restating
-- them -- `member_profile_visible` for who counts, and the identical unread
-- rule, which is spelled out in the comment there and asserted by
-- `scripts/digest-invariants.mjs`.

create or replace function public.unread_conversations_for(p_member uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  with mine as (
    select
      c.id,
      case when c.member_a = p_member then c.member_b else c.member_a end as other_id,
      case when c.member_a = p_member then c.member_a_read_at else c.member_b_read_at end as my_read_at
    from public.connections c
    where p_member in (c.member_a, c.member_b)
      and c.ended_at is null
  ),
  latest as (
    select distinct on (m.connection_id)
      m.connection_id, m.created_at, m.sender_id
    from public.messages m
    join mine on mine.id = m.connection_id
    order by m.connection_id, m.created_at desc
  )
  select count(*)::integer
    from mine
    join latest on latest.connection_id = mine.id
   where
     -- The same unread rule my_conversations() applies: the newest message is
     -- somebody else's, and it arrived after this member's own marker. Never
     -- your own message -- a sender is not waiting on themselves.
     latest.sender_id <> p_member
     and (mine.my_read_at is null or latest.created_at > mine.my_read_at)
     -- Who counts, decided by the one authority rather than restated.
     and public.member_profile_visible(p_member, mine.other_id);
$$;

comment on function public.unread_conversations_for(uuid) is
  'Conversations where somebody else spoke last, after this member''s read marker. Conversations, not messages. Uses member_profile_visible so a blocked or mismatched account disappears without a word about blocking here.';

revoke execute on function public.unread_conversations_for(uuid) from public, anon, authenticated;

/*
 * Connections made since a moment, for a named member.
 *
 * `since` is the digest's own watermark and NOT `profiles.connections_seen_at`.
 * Reading the member's own watermark would be wrong in both directions: a
 * member who has looked at the screen would never be emailed about a match
 * they then forgot, and emailing would not mark anything seen, so the two
 * meanings would quietly contaminate each other. The digest keeps its own
 * record in `notification_deliveries` and leaves the badge's watermark alone.
 */
create or replace function public.new_connections_for(
  p_member uuid,
  p_since timestamptz
)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer
    from public.connections c
   where p_member in (c.member_a, c.member_b)
     and c.ended_at is null
     and c.created_at > coalesce(p_since, '-infinity'::timestamptz)
     and public.member_profile_visible(
           p_member,
           case when c.member_a = p_member then c.member_b else c.member_a end
         );
$$;

comment on function public.new_connections_for(uuid, timestamptz) is
  'Mutual matches made after p_since and still open. Uses the digest''s own watermark, never profiles.connections_seen_at.';

revoke execute on function public.new_connections_for(uuid, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Who could be emailed today
-- ---------------------------------------------------------------------------
--
-- One query, service role only, returning everything the worker needs and
-- nothing it does not. In particular it returns NO email address: the worker
-- resolves that through the Auth admin API, so a leak of this function's
-- output is not a leak of an address list.
--
-- Every exclusion is here rather than in the worker, because a filter in SQL
-- cannot be forgotten by a caller:
--
--   * demonstration accounts, by `account_kind`
--   * accounts that never finished onboarding
--   * suspended accounts
--   * an explicit `activity_digest = false` -- the unsubscribe, which nothing
--     overrides
--   * members never asked, unless the consent default says otherwise
--   * anybody already claimed for today

create or replace function public.activity_digest_candidates(
  p_limit integer default 200
)
returns table (
  profile_id uuid,
  ui_locale text,
  unsubscribe_token text,
  interests integer,
  matches integer,
  unread integer,
  last_interests integer,
  last_matches integer,
  last_unread integer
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
       -- screen and the backfill below both create one.
       and ns.unsubscribe_token is not null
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
    public.new_connections_for(e.id, ls.completed_at),
    public.unread_conversations_for(e.id),
    ls.interests_notified,
    ls.matches_notified,
    ls.unread_notified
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
  'Members who may be emailed a digest today, with the counts and the counts last reported. Returns no email address, deliberately. Service role only.';

revoke execute on function public.activity_digest_candidates(integer)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Claiming a send, so two workers cannot both do it
-- ---------------------------------------------------------------------------
--
-- `insert ... on conflict do nothing` against the one-per-day unique index.
-- The winner gets the row id; everybody else gets null and must send nothing.
-- No advisory lock and no transaction juggling: the index is the mutex, which
-- means it holds across connections, across function instances, and across a
-- worker that was killed halfway through.

create or replace function public.claim_digest_slot(
  p_member uuid,
  p_kind text default 'activity_digest'
)
returns bigint
language sql
volatile
security definer
set search_path = public
as $$
  insert into public.notification_deliveries
    (profile_id, kind, digest_date, status, attempts)
  values
    (p_member, p_kind, (now() at time zone 'utc')::date, 'claimed', 0)
  on conflict (profile_id, kind, digest_date) do nothing
  returning id;
$$;

comment on function public.claim_digest_slot(uuid, text) is
  'Reserves today''s single send for one member. Returns the delivery id, or nothing if somebody already holds it. The unique index is the mutex.';

revoke execute on function public.claim_digest_slot(uuid, text)
  from public, anon, authenticated;

/* How it ended. Separate from the claim so a crash leaves a `claimed` row
   behind -- which is a visible stuck send, not a silent double send. */
create or replace function public.finish_digest_delivery(
  p_id bigint,
  p_status text,
  p_interests integer default null,
  p_matches integer default null,
  p_unread integer default null,
  p_provider_message_id text default null,
  p_failure_reason text default null
)
returns void
language sql
volatile
security definer
set search_path = public
as $$
  update public.notification_deliveries
     set status = p_status,
         attempts = attempts + 1,
         interests_notified = coalesce(p_interests, interests_notified),
         matches_notified = coalesce(p_matches, matches_notified),
         unread_notified = coalesce(p_unread, unread_notified),
         provider_message_id = coalesce(p_provider_message_id, provider_message_id),
         -- Truncated, because a provider's error text is not a field this
         -- table should grow without limit.
         failure_reason = left(p_failure_reason, 200),
         completed_at = now()
   where id = p_id;
$$;

revoke execute on function public.finish_digest_delivery(
  bigint, text, integer, integer, integer, text, text
) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- How many have gone out
-- ---------------------------------------------------------------------------
--
-- Counted from the rows, not from a stored total, for the same reason the
-- activity badges are: a counter is a second copy of a fact and the copy is
-- the one that ends up wrong.
--
-- `claimed` counts towards the cap as well as `sent`. A claim that has not
-- finished is either in flight or stuck, and in both cases assuming it did not
-- consume provider capacity is the optimistic reading -- which is the wrong
-- direction for a limit that protects sign-in email.

create or replace function public.digest_sent_counts()
returns table (today integer, this_month integer)
language sql
stable
security definer
set search_path = public
as $$
  with b as (select (now() at time zone 'utc')::date as d)
  select
    (select count(*)::integer from public.notification_deliveries d, b
      where d.kind = 'activity_digest'
        and d.digest_date = b.d
        and d.status in ('claimed', 'sent')),
    (select count(*)::integer from public.notification_deliveries d, b
      where d.kind = 'activity_digest'
        and d.digest_date >= date_trunc('month', b.d)::date
        and d.status in ('claimed', 'sent'));
$$;

revoke execute on function public.digest_sent_counts() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Stopping the email without signing in
-- ---------------------------------------------------------------------------
--
-- The token's entire power. It sets one boolean to false, and false is the
-- state nothing else in this schema can override.
--
-- Returns a boolean rather than raising, so the web route can answer "you are
-- unsubscribed" for a token it has already seen. An unsubscribe link clicked
-- twice, or prefetched by a mail client, must be a no-op and not an error --
-- and it must not disclose whether the token was real, which is why an unknown
-- token and an already-unsubscribed one give the same answer.
--
-- Deliberately one-way. There is no re-subscribe by token: coming back is done
-- from the preferences screen, signed in, which is the one place consent can
-- actually be established.

create or replace function public.unsubscribe_by_token(p_token text)
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  touched integer;
begin
  if p_token is null or length(btrim(p_token)) < 32 then
    return true;
  end if;

  update public.notification_settings
     set activity_digest = false,
         updated_at = now()
   where unsubscribe_token = p_token;

  get diagnostics touched = row_count;

  -- True whether or not a row matched: see the note above.
  return true;
end;
$$;

comment on function public.unsubscribe_by_token(text) is
  'Sets activity_digest to false for the holder of this token. Always answers true, so an unknown token is indistinguishable from an honoured one. One-way: there is no re-subscribe by token.';

revoke execute on function public.unsubscribe_by_token(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- A settings row for everybody who already exists
-- ---------------------------------------------------------------------------
--
-- A row, carrying a token, with `activity_digest` left NULL -- which is the
-- honest value: none of these members has been asked. This manufactures no
-- consent. It exists so that the preferences screen has something to read and
-- so that an unsubscribe link works for anybody who is ever emailed.
--
-- New accounts get a row the first time the preferences screen writes one,
-- which is the same shape `profiles` already uses for optional data. There is
-- deliberately no trigger on signup: a row that must exist before a member can
-- be emailed is better created by the thing that needs it than by a trigger
-- that can fail during registration.

insert into public.notification_settings (profile_id)
select p.id from public.profiles p
on conflict (profile_id) do nothing;

-- ---------------------------------------------------------------------------
-- The schedule, created switched off
-- ---------------------------------------------------------------------------
--
-- 02:30 UTC is 08:00 IST, which is a reasonable hour to find out somebody is
-- interested in you and not a reasonable hour to be woken by a phone.
--
-- ❗ `active = false` immediately afterwards. The job exists so that turning it
-- on is one statement rather than a remembered incantation, and it fires
-- nothing in the meantime. Applying this migration sends no email.
--
-- The call carries a shared secret from Vault rather than the service-role
-- key: the Edge Function needs to know the caller is the scheduler, and does
-- not need the caller to be omnipotent. `ACTIVITY_DIGEST_CRON_SECRET` must be
-- set in Vault before the job is enabled; with it absent the request is sent
-- with an empty header and the function refuses, which is the safe direction.

do $$
begin
  if not exists (select 1 from cron.job where jobname = 'activity-digest-daily') then
    perform cron.schedule(
      'activity-digest-daily',
      '30 2 * * *',
      $job$
      select net.http_post(
        url := (select value #>> '{}' from public.ops_config
                 where key = 'activity_digest_function_url'),
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-digest-secret',
          coalesce((select decrypted_secret from vault.decrypted_secrets
                     where name = 'ACTIVITY_DIGEST_CRON_SECRET'), '')
        ),
        body := '{"source":"pg_cron"}'::jsonb,
        timeout_milliseconds := 55000
      );
      $job$
    );
  end if;

  update cron.job set active = false where jobname = 'activity-digest-daily';
end
$$;

-- Where the job posts. Null until the owner sets it, and a null url makes
-- `net.http_post` fail rather than call something unintended.
insert into public.ops_config (key, value) values
  ('activity_digest_function_url', 'null'::jsonb)
on conflict (key) do nothing;
