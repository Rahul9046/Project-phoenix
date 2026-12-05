-- ---------------------------------------------------------------------------
-- How far a member wants Eraya to look.
-- ---------------------------------------------------------------------------
--
-- WHY THIS EXISTS, measured rather than assumed. Read against production on
-- 2026-12-05, over the 95 onboarded members, applying the same eligibility
-- terms `discover_members` applies:
--
--     73 of 95  (77%)  have ZERO eligible profiles in their own city
--     89 of 95  (94%)  have fewer than three
--     56 of 95  (59%)  have nobody at all in their own STATE
--      0 of 95          have zero eligible anywhere
--     median eligible in own city 0; median anywhere 9
--
-- So "very few people in my city" is not an edge case here, it is the ordinary
-- experience, and the only reason the product is not empty for most members is
-- that discovery has been nationwide since `20260902100100_discovery_by_proximity`
-- -- own city first, then own state, then everybody else.
--
-- ❗ WHICH MEANS THE GAP WAS NEVER THAT THE RESULTS ARE MISSING. It is that
-- nobody is told where they are. A member in Pune is shown somebody in
-- Bengaluru with no indication that they are 850km away, and has no way to say
-- "only my city" or "only my state". That is what this migration adds: a
-- stored, honest reach, and a count per tier so a client can say what lies
-- beyond without silently going and fetching it.
--
-- ---------------------------------------------------------------------------
-- WHAT THIS DELIBERATELY DOES NOT DO
-- ---------------------------------------------------------------------------
--
-- It does not narrow anybody. The column defaults to `country`, which IS the
-- behaviour every one of the 126 existing profiles has today, so applying this
-- migration changes what precisely nobody sees. A member has to choose to
-- narrow, and nothing ever widens a choice back out -- see the ordering of the
-- two terms in `discover_members` below, where a narrowed reach can only ever
-- remove rows.
--
-- It adds no parameter to `discover_members`. The signature is byte-identical,
-- which is what makes this safe for the installed Android builds: v0.1.5 and
-- v0.1.6 send exactly what they send today, get exactly the rows they get
-- today, and -- because the reach is read from the member's row rather than
-- from an argument -- immediately honour a narrowing the member made on the
-- website. That is the "persists across sessions and devices" requirement, and
-- it falls out of storing the preference instead of passing it.
--
-- It is free. Nothing below reads `entitlements`, and nothing should: a member
-- in a town with four eligible people would be the one paying to escape it.
--
-- ---------------------------------------------------------------------------
-- A NEW TYPE, NOT A NEW VALUE
-- ---------------------------------------------------------------------------
--
-- `20261128100100`'s lesson was that adding a VALUE to an existing enum makes
-- `t(undefined)` throw in every installed build that maps that enum to a label.
-- This creates a NEW type, which no installed build reads, so no installed
-- build can be surprised by it. `photo_visibility` was added exactly this way.

create type public.discovery_reach as enum ('city', 'state', 'country');

comment on type public.discovery_reach is
  'How far a member wants to be introduced. city = their own city only; state = their own state; country = everywhere, which is the original behaviour and the default.';

alter table public.profiles
  add column discovery_reach public.discovery_reach
    not null default 'country';

comment on column public.profiles.discovery_reach is
  'This member''s own choice about how far to look. Defaults to country, so every profile that existed before this migration keeps the nationwide discovery it already had and nobody has to visit a screen to keep what they have. Written by the member through the ordinary own-row UPDATE policy -- there is no privileged path and no moderator override, because it is nobody else''s decision.';

-- ---------------------------------------------------------------------------
-- One eligibility clause, two callers
-- ---------------------------------------------------------------------------
--
-- `discover_members` decides who you may be shown. A count of what lies beyond
-- your city has to agree with it exactly, or the product lies: a banner saying
-- "9 people beyond Pune" over a deck that then produces none is worse than no
-- banner, because the member goes looking for nine people who were never there.
--
-- Copying the WHERE clause into a second function guarantees that divergence
-- eventually -- someone adds a term to one and not the other. So the clause
-- lives here once, and both callers read it. The tier is computed here too,
-- because "same city" has to mean the same thing in the count and in the deck.
--
-- Not granted to clients. It answers in ids rather than cards, so it would be
-- a way to learn that somebody exists without learning anything about them;
-- and `discover_members` applies `limit`, which is the thing that stops
-- discovery being a directory. Both callers below are `security definer` and
-- re-apply that limit themselves.

create or replace function public.discovery_candidates(
  min_age integer default null,
  max_age integer default null,
  city_ids uuid[] default null,
  language_ids uuid[] default null,
  relationship_statuses public.relationship_status[] default null,
  religions public.religion[] default null
)
returns table (member_id uuid, tier smallint)
language sql
stable
security definer
set search_path = public
as $$
  with me as (
    select
      p.id,
      p.city_id as my_city_id,
      p.gender  as my_gender,
      p.seeking as my_seeking,
      -- Carried through from 20261126110100_demonstration_isolation.sql.
      p.account_kind as my_kind,
      c.state   as my_state,
      p.suspended_at is not null as suspended
    from public.profiles p
    left join public.cities c on c.id = p.city_id
    where p.id = auth.uid()
  )
  select
    p.id,
    (case
      when me.my_city_id is not null and p.city_id = me.my_city_id then 0
      when me.my_state is not null and c.state = me.my_state then 1
      else 2
    end)::smallint
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.cities c on c.id = p.city_id, me
  where p.onboarding_stage = 'onboarding_completed'
    and p.id <> me.id
    -- From 20261126110100. An account meets only accounts of its own kind, so a
    -- fabricated demonstration profile can never enter a real member's
    -- discovery and a real member can never enter theirs.
    and p.account_kind = me.my_kind
    and p.first_name is not null
    and p.date_of_birth is not null
    and not me.suspended
    and p.suspended_at is null
    and public.genders_are_compatible(
          me.my_seeking, me.my_gender, p.seeking, p.gender)
    and not exists (
      select 1 from public.member_blocks b
      where (b.blocker_id = me.id and b.blocked_id = p.id)
         or (b.blocker_id = p.id and b.blocked_id = me.id)
    )
    -- ❗ Every row in member_interests, not just 'interested'. A pass is stored
    -- precisely so discovery does not offer the same person again, and widening
    -- the reach must not become a way of recycling somebody who was already
    -- turned down. `20260830160400` is where the 'passed' kind is read for the
    -- revert allowance; here the kind is deliberately not inspected at all.
    and not exists (
      select 1 from public.member_interests i
      where i.from_id = me.id and i.to_id = p.id
    )
    and (min_age is null
         or date_part('year', age(p.date_of_birth))::integer >= min_age)
    and (max_age is null
         or date_part('year', age(p.date_of_birth))::integer <= max_age)
    and (city_ids is null or array_length(city_ids, 1) is null
         or p.city_id = any (city_ids))
    and (relationship_statuses is null or array_length(relationship_statuses, 1) is null
         or p.relationship_status = any (relationship_statuses))
    and (religions is null or array_length(religions, 1) is null
         or public.disclosed_religion(p.religion) = any (religions))
    and (language_ids is null or array_length(language_ids, 1) is null
         or exists (
           select 1 from public.profile_languages pl
           where pl.profile_id = p.id and pl.language_id = any (language_ids)
         ));
$$;

revoke execute on function public.discovery_candidates(
  integer, integer, uuid[], uuid[],
  public.relationship_status[], public.religion[]
) from public, anon, authenticated;

comment on function public.discovery_candidates(
  integer, integer, uuid[], uuid[],
  public.relationship_status[], public.religion[]
) is
  'Who the caller is eligible to be introduced to, with 0 = same city, 1 = same state, 2 = further away. The single eligibility clause behind both discover_members and discovery_availability, so a count and a deck can never disagree. Not granted to clients: it returns ids without cards and applies no limit.';

-- ---------------------------------------------------------------------------
-- What lies beyond, without going and getting it
-- ---------------------------------------------------------------------------
--
-- This is what lets a client say "nobody new in Pune, 9 further away" and mean
-- it, and what lets an empty state be the truth rather than a shrug. It takes
-- the same filters as the deck and applies them, because a count that ignores
-- the member's own age or religion filter would be a number about somebody
-- else's search.
--
-- ❗ It deliberately does NOT apply the member's reach. The whole point is to
-- report what is on the other side of the line they have drawn -- a count
-- filtered by that line could only ever say "0 beyond", which is the one answer
-- that makes the feature pointless.
--
-- Three counts and nothing else. No ids, no names, no cities beyond the
-- member's own two tiers, so this cannot be walked to enumerate the
-- population; and it is caller-relative, so it cannot be asked about anybody
-- else's prospects.

create or replace function public.discovery_availability(
  min_age integer default null,
  max_age integer default null,
  city_ids uuid[] default null,
  language_ids uuid[] default null,
  relationship_statuses public.relationship_status[] default null,
  religions public.religion[] default null
)
returns table (in_city integer, in_state integer, elsewhere integer)
language sql
stable
security definer
set search_path = public
as $$
  select
    count(*) filter (where c.tier = 0)::integer,
    count(*) filter (where c.tier = 1)::integer,
    count(*) filter (where c.tier = 2)::integer
  from public.discovery_candidates(
    min_age, max_age, city_ids, language_ids, relationship_statuses, religions
  ) c;
$$;

revoke execute on function public.discovery_availability(
  integer, integer, uuid[], uuid[],
  public.relationship_status[], public.religion[]
) from public, anon;
grant execute on function public.discovery_availability(
  integer, integer, uuid[], uuid[],
  public.relationship_status[], public.religion[]
) to authenticated;

comment on function public.discovery_availability(
  integer, integer, uuid[], uuid[],
  public.relationship_status[], public.religion[]
) is
  'How many eligible members the caller has in their own city, elsewhere in their own state, and further away -- under the filters they passed. Ignores their stored discovery_reach on purpose, because its job is to describe what is beyond it. Counts only; it discloses that people exist, never who.';

-- ---------------------------------------------------------------------------
-- The deck, now honouring the stored reach
-- ---------------------------------------------------------------------------
--
-- From 20261204100100. The SELECT list, the ordering and the limit are
-- unchanged; the eligibility clause has moved into `discovery_candidates` and
-- one term is added.
--
-- ❗ THE ORDERING IS DELIBERATELY NOT TOUCHED. Own city, then own state, then
-- everybody else, then a per-viewer daily hash. That is `20260902100100`'s
-- arrangement and it is what makes "local first" true even at reach `country`:
-- a member who looks nationwide still meets their own city first, so widening
-- costs them nothing and buries nobody.
--
-- ❗ `city_ids` OVERRIDES THE REACH, and that is the whole of the
-- "respect an explicitly selected filter" requirement. If a member has picked
-- cities by hand -- the Android filter sheet lets them -- those cities ARE
-- their geographical preference, stated more precisely than a reach ever
-- could, and intersecting the two could only ever produce fewer people than
-- they asked for, or none at all when they pick a city outside their own
-- state. So an explicit selection wins and the reach steps aside. Not silently:
-- the clients show the reach control as overridden while a city filter is on.
--
-- Note the asymmetry that matters: the reach term can only ever REMOVE rows
-- relative to today, and only when the member has narrowed it themselves.
-- There is no branch here that adds a row the old function would not have
-- returned, which is what "never silently widen" means in SQL rather than in
-- prose.

create or replace function public.discover_members(
  max_results integer default 10,
  page_offset integer default 0,
  min_age integer default null,
  max_age integer default null,
  city_ids uuid[] default null,
  language_ids uuid[] default null,
  relationship_statuses public.relationship_status[] default null,
  religions public.religion[] default null
)
returns setof public.member_card
language sql
stable
security definer
set search_path = public
as $$
  with me as (
    select p.id, p.discovery_reach as my_reach
      from public.profiles p
     where p.id = auth.uid()
  ),
  candidates as (
    select c.member_id, c.tier
      from public.discovery_candidates(
        min_age, max_age, city_ids, language_ids, relationship_statuses, religions
      ) c, me
     where
       -- An explicit city selection has already been applied inside
       -- discovery_candidates, and when there is one the reach does not speak.
       (city_ids is not null and array_length(city_ids, 1) is not null)
       or case me.my_reach
            when 'city'    then c.tier = 0
            when 'state'   then c.tier <= 1
            else true
          end
  )
  select
    p.id,
    p.first_name,
    date_part('year', age(p.date_of_birth))::integer,
    coalesce(c.name, p.other_city),
    c.state,
    p.relationship_status,
    p.gender,
    coalesce(
      (select array_agg(l.name order by l.name)
         from public.profile_languages pl
         join public.languages l on l.id = pl.language_id
        where pl.profile_id = p.id),
      '{}'::text[]
    ),
    p.about,
    p.looking_for,
    public.visible_photo_path(p.id),
    public.visible_photo_count(p.id),
    public.phone_is_verified(p.phone_verified_at, p.phone_verified_via),
    u.email_confirmed_at is not null,
    public.disclosed_religion(p.religion),
    public.photos_withheld(p.id)
  from candidates k
  join public.profiles p on p.id = k.member_id
  join auth.users u on u.id = p.id
  left join public.cities c on c.id = p.city_id, me
  order by
    k.tier,
    md5(p.id::text || me.id::text || current_date::text)
  limit greatest(0, least(coalesce(max_results, 10), 50))
  offset greatest(0, coalesce(page_offset, 0));
$$;

revoke execute on function public.discover_members(
  integer, integer, integer, integer, uuid[], uuid[],
  public.relationship_status[], public.religion[]
) from public, anon;
grant execute on function public.discover_members(
  integer, integer, integer, integer, uuid[], uuid[],
  public.relationship_status[], public.religion[]
) to authenticated;

comment on function public.discover_members(
  integer, integer, integer, integer, uuid[], uuid[],
  public.relationship_status[], public.religion[]
) is
  'The people one member may be introduced to, nearest first and stable for the day. Honours the member''s stored discovery_reach, which an explicit city_ids selection overrides. Every other rule -- relationship eligibility, gender compatibility, blocks, suspension, demonstration isolation, photograph privacy and already-decided profiles -- is unchanged and lives in discovery_candidates.';
