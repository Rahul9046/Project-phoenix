-- Letting a member decide who sees their photographs.
--
-- Beta testers asked for this, and the ask was specific: they were willing to
-- be on Eraya with a face, and not willing to be on Eraya with a face that
-- every eligible stranger could open. The two are not the same request, and
-- until now the product only had an answer to the first one -- upload a
-- photograph and every member who may meet you can see it, or upload nothing
-- and look like a profile somebody abandoned halfway.
--
-- So there are now two settings, and the default is what the product already
-- did:
--
--   eligible_members   anybody who may be shown you can see your photographs.
--                      ❗ The existing behaviour, and the default on this
--                      column -- so every one of the existing members keeps
--                      exactly the visibility they have today, and nobody's
--                      profile changes appearance because this migration ran.
--
--   connections_only   your photographs are withheld until the two of you are
--                      mutually connected. Your profile is unchanged in every
--                      other respect: your name, age, city, words and the
--                      verification marks are all still there.
--
-- WHAT A ONE-SIDED INTEREST DOES: nothing. Expressing interest in somebody is
-- not a connection, and a product where sending interest unlocked a photograph
-- would have invented a currency -- interest spent to see a face -- which is
-- precisely the dynamic Eraya is built to avoid. Both people have to choose.
--
-- ---------------------------------------------------------------------------
-- WHERE THIS IS ENFORCED
-- ---------------------------------------------------------------------------
--
-- In the database and in the storage authorization layer, in four places, for
-- the reason `20261127100100_content_moderation.sql` already wrote down: two
-- clients are in the wild -- eraya.app and Android v0.1.5 -- and neither knows
-- this migration happened. A preference honoured in application code would be
-- honoured by the builds that ship after it and by nobody who already has the
-- app.
--
--   1. `storage.objects` SELECT, so the BYTES are unreachable. This is the one
--      that makes the setting real rather than cosmetic: a path is a
--      capability, so filtering the read functions alone would leave the file
--      fetchable by anybody who had recorded a path while it was open.
--   2. `visible_photo_path` / `visible_photo_count`, so no card carries a path
--      or a count.
--   3. `member_photos`, so the profile screen is handed nothing to try.
--   4. `member_card.photos_restricted`, so a client can say *why* there is no
--      photograph instead of rendering somebody as a member who never added
--      one.
--
-- ❗ There is deliberately no blur, no downscaled preview and no silhouette of
-- the real picture anywhere in this. A blurred photograph is the original
-- photograph, delivered; the only honest implementation of "you cannot see this
-- yet" is not sending it.
--
-- ---------------------------------------------------------------------------
-- WHAT THIS DOES NOT TOUCH
-- ---------------------------------------------------------------------------
--
-- Payments, notifications, authentication. Nothing here reads `entitlements`
-- and nothing should: this is a safety setting, and a safety setting behind a
-- subscription would make the free product deliberately less safe rather than
-- the paid one better. Free for every member, permanently.
--
-- Access is **strictly narrowed**. Every clause added below can only turn an
-- allow into a deny. Nothing is granted that was not granted before, which is
-- why this cannot re-open anything moderation, blocking or isolation closed.

-- ---------------------------------------------------------------------------
-- The setting
-- ---------------------------------------------------------------------------
--
-- A two-value enum rather than a boolean, because the two states have names
-- that mean something in a settings screen and a boolean does not. `photos_
-- private = false` has to be read twice to work out which way round it is;
-- `eligible_members` and `connections_only` say what they do.
--
-- ❗ A NEW TYPE, never a new value on an existing one. `docs/17-releases.md`
-- records what adding a value to an enum the clients already map costs: the
-- label lookup answers undefined, `t(undefined)` throws, and every installed
-- APK crashes on the screen that renders it. A brand-new type cannot do that,
-- because no installed build reads it.

create type public.photo_visibility as enum (
  -- The product's behaviour since photographs existed. The default, so this
  -- migration changes what nobody sees.
  'eligible_members',
  -- Withheld until a mutual connection exists.
  'connections_only'
);

comment on type public.photo_visibility is
  'Who may see a member''s photographs. eligible_members is the original behaviour and the default; connections_only withholds them until both people have chosen each other.';

alter table public.profiles
  add column photo_visibility public.photo_visibility
    not null default 'eligible_members';

comment on column public.profiles.photo_visibility is
  'This member''s own choice about their photographs. Defaults to eligible_members, so every profile that existed before this migration keeps the visibility it had. Written by the member through the ordinary own-row UPDATE policy -- there is no privileged path and no moderator override, because it is nobody else''s decision.';

-- ---------------------------------------------------------------------------
-- Is this photograph owner's gallery open to this viewer?
-- ---------------------------------------------------------------------------
--
-- One definition, called by all four enforcement points, so the rule cannot
-- drift between the storage policy and the card. The same arrangement
-- `photo_is_publishable` has for moderation state and for the same reason: the
-- next person to redefine one of the callers carries the rule with them rather
-- than silently dropping it.
--
-- `security definer`, because it has to read `profiles.photo_visibility` for
-- somebody who is not the caller and `profiles`' own row-level security allows
-- a member to read only their own row. Inline, in a policy, this question
-- answers null for every other account -- which is the trap that
-- `20261126110100` and `20261127100100` each paid for once already.
--
-- ❗ ON THIS FUNCTION SPECIFICALLY the marker is currently REDUNDANT, and
-- saying so is better than implying a protection that is coming from somewhere
-- else. Measured with `npm run privacy:local:mutations`: every caller below is
-- itself `security definer` and owned by `postgres`, which carries
-- `rolbypassrls`, so by the time execution arrives here the effective user
-- already bypasses `profiles`' row-level security -- and with the marker
-- removed the whole 113-assertion probe stayed green. The load-bearing one is
-- `photos_unlocked_for_me` below, which the storage policy enters as
-- `authenticated`; drop the marker THERE and every photograph read in the
-- product fails.
--
-- It is kept here anyway, as defence against one specific future change: a
-- caller that is not definer, or a grant that lets a client role enter this
-- function directly. `photo_is_publishable` in `20261127100100` is that exact
-- shape. The mutation check asserts the marker is still present so it cannot be
-- dropped on the grounds that nothing broke.
--
-- Fails CLOSED in three ways, all deliberate:
--
--   a null owner or a null viewer answers false;
--   a MISSING profile answers false, via the coalesce -- "we cannot read your
--   setting" withholds rather than publishes;
--   an ENDED connection does not count. See the note below.
--
-- Not granted to any client role. It takes two arbitrary ids and would let
-- anybody ask about two other people.

create or replace function public.photos_are_unlocked(p_owner uuid, p_viewer uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_owner is null or p_viewer is null then false

    -- Requirement 5: the owner always sees their own, whatever they chose. A
    -- member who restricts their photographs has not hidden them from
    -- themselves, and the photographs screen has to keep working.
    when p_owner = p_viewer then true

    -- The original behaviour, which is what every existing profile has.
    -- ❗ `coalesce` to the CLOSED value: a profile row that cannot be read is
    -- not a reason to publish somebody's photograph.
    when coalesce(
           (select p.photo_visibility from public.profiles p where p.id = p_owner),
           'connections_only'
         ) = 'eligible_members' then true

    /*
     * A mutual connection, and only a current one.
     *
     * `connections` stores the pair with `member_a < member_b` -- there is a
     * check constraint saying so -- so the lookup is the ordered pair and not
     * two ORed comparisons. That also means it uses the unique index.
     *
     * ❗ `ended_at is null`, which is a product decision and not an oversight.
     * Either person can end a connection, the row stays because the
     * conversation it held is part of what happened, and `express_interest`
     * revives it -- `on conflict (member_a, member_b) do update set ended_at =
     * null`, so the unlock comes back with the connection and `npm run
     * privacy:local` §7 proves it does.
     *
     * "Visible to mutual connections" has to mean the
     * connection that exists now: a member who ends a connection and whose
     * photograph stayed visible to the other person afterwards would have been
     * told this setting protects them when it does not.
     *
     * The visible consequence, stated so nobody has to discover it: on an
     * ended conversation the other person's photograph becomes the placeholder
     * again. That is the honest rendering -- and it only ever happens to a
     * member who chose connections_only.
     */
    else exists (
      select 1
        from public.connections c
       where c.member_a = least(p_owner, p_viewer)
         and c.member_b = greatest(p_owner, p_viewer)
         and c.ended_at is null
    )
  end;
$$;

revoke execute on function public.photos_are_unlocked(uuid, uuid)
  from public, anon, authenticated;

comment on function public.photos_are_unlocked(uuid, uuid) is
  'True when the second account may see the first account''s photographs: the owner themselves, an owner who chose eligible_members, or a live mutual connection. Fails closed on a null or unreadable profile and on an ended connection. Not granted to clients: it answers about arbitrary pairs.';

-- ---------------------------------------------------------------------------
-- The same question, only ever about the caller
-- ---------------------------------------------------------------------------
--
-- Row-level security expressions are evaluated as the querying role, so a
-- policy may only call a function that role can EXECUTE. `photos_are_unlocked`
-- is deliberately not that function. This is: one argument, the other side,
-- with the caller's own id taken from `auth.uid()` rather than passed in, so it
-- cannot be used to ask about two other people.
--
-- The same shape, and the same reasoning, as `public.may_meet(uuid)` and
-- `public.not_blocked(uuid)` next door.
--
-- WHAT GRANTING THIS GIVES AWAY, stated rather than glossed. For an id the
-- caller already holds, it discloses whether that member's photographs are open
-- to them -- which is the same bit `member_card.photos_restricted` carries to
-- the screen on purpose, because a placeholder that cannot explain itself reads
-- as a member who never added a photograph. It discloses no profile content, no
-- count, and nothing at all about any third party. The alternative is a policy
-- that cannot read the setting, which is not a safer boundary but a broken one.

create or replace function public.photos_unlocked_for_me(p_owner uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.photos_are_unlocked(p_owner, auth.uid());
$$;

revoke execute on function public.photos_unlocked_for_me(uuid) from public, anon;
grant execute on function public.photos_unlocked_for_me(uuid) to authenticated;

comment on function public.photos_unlocked_for_me(uuid) is
  'True when the calling member may see the given member''s photographs. Caller-relative on purpose, so it cannot be used to survey the population. Fails closed with no session.';

-- ---------------------------------------------------------------------------
-- Is there something being withheld, as opposed to nothing to show?
-- ---------------------------------------------------------------------------
--
-- This is the bit a client needs to render a placeholder that tells the truth,
-- and the choice it encodes is worth stating because the obvious alternative is
-- worse.
--
-- "Photographs are visible once you connect" shown on a member who has no
-- photographs at all would be a promise about something that does not exist --
-- an expectation the product created and cannot meet. So this is true only when
-- there is genuinely a reviewed, permitted photograph on the other side of the
-- boundary.
--
-- What that discloses is that the member has at least one photograph and has
-- chosen to restrict it. That is exactly the fact the placeholder communicates,
-- and the member chose the restriction -- they did not ask for the restriction
-- itself to be a secret. It is one bit: never how many, never which, never when.
--
-- `visible_photo_count` deliberately reports 0 to a viewer who is locked out,
-- rather than the real number, so the count cannot be used to infer anything
-- the bit does not already say.
--
-- Not granted to any client role, for the same reason as `visible_photo_path`:
-- it takes a member id and answers without asking whether the caller may see
-- that member. Its callers do that.

create or replace function public.photos_withheld(p_owner uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not public.photos_are_unlocked(p_owner, auth.uid())
     and exists (
       select 1
         from public.profile_photos ph
        where ph.profile_id = p_owner
          and ph.moderation_state in ('approved', 'grandfathered')
     );
$$;

revoke execute on function public.photos_withheld(uuid)
  from public, anon, authenticated;

comment on function public.photos_withheld(uuid) is
  'True when this member has a publishable photograph that the caller is not allowed to see. Drives the placeholder''s explanatory line; false when there is simply no photograph, so the product never promises one that does not exist.';

-- ---------------------------------------------------------------------------
-- The read paths, narrowed
-- ---------------------------------------------------------------------------
--
-- Bodies otherwise unchanged from `20261127100100_content_moderation.sql`. Each
-- gains one term.
--
-- ❗ These two are now VIEWER-RELATIVE. They were a fact about the member;
-- they are now a fact about the member AND whoever is asking. That is safe
-- where they are called -- `member_profile` and `discover_members` are
-- `security definer` and `auth.uid()` reads the request's JWT claim, which
-- `security definer` does not change -- and it is stated here because the
-- signature does not show it. A future caller with no session gets null and
-- zero, which is the closed answer.

create or replace function public.visible_photo_path(member uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select ph.storage_path
    from public.profile_photos ph
   where ph.profile_id = member
     and ph.moderation_state in ('approved', 'grandfathered')
     and public.photos_are_unlocked(member, auth.uid())
   order by ph.position
   limit 1;
$$;

create or replace function public.visible_photo_count(member uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer
    from public.profile_photos ph
   where ph.profile_id = member
     and ph.moderation_state in ('approved', 'grandfathered')
     and public.photos_are_unlocked(member, auth.uid());
$$;

revoke execute on function public.visible_photo_path(uuid)
  from public, anon, authenticated;
revoke execute on function public.visible_photo_count(uuid)
  from public, anon, authenticated;

comment on function public.visible_photo_path(uuid) is
  'The first photograph of this member the CALLER may see, or null. Viewer-relative: honours both the moderation state and the member''s photo_visibility setting.';
comment on function public.visible_photo_count(uuid) is
  'How many photographs of this member the CALLER may see. Zero rather than the real number when they are withheld, so a count cannot leak what the setting withholds.';

-- From 20261127100100, plus the visibility term. The profile screen on both
-- clients lists photographs from here, so without this a restricted member's
-- paths would still be handed over -- and a path that 403s renders as a broken
-- image, which reads as something wrong with the person.

create or replace function public.member_photos(member_id uuid)
returns table (storage_path text, photo_position smallint)
language sql
stable
security definer
set search_path = public
as $$
  select ph.storage_path, ph.position
  from public.profile_photos ph
  where ph.profile_id = member_id
    and ph.moderation_state in ('approved', 'grandfathered')
    and public.photos_are_unlocked(member_id, auth.uid())
    and exists (select 1 from public.member_profile(member_id))
  order by ph.position;
$$;

revoke execute on function public.member_photos(uuid) from public, anon;
grant execute on function public.member_photos(uuid) to authenticated;

comment on function public.member_photos(uuid) is
  'Every photograph of one member the caller may see, in the member''s order. Returns nothing when member_profile would, never a pending or rejected photograph, and nothing at all when the member restricted their photographs and the caller is not connected to them.';

/*
 * `my_photos()` is deliberately NOT changed.
 *
 * It reads the session rather than taking an id, returns the caller's own rows,
 * and a member who restricts their photographs has not hidden them from
 * themselves -- the photographs screen, the pending state and the rejection
 * reason all have to keep working. Requirement 5.
 *
 * `photo_review_queue`, `approve_photo` and `reject_photo` are not changed
 * either. A moderator reviewing a photograph has to be able to look at it, and
 * a member's visibility preference is not a veto over moderation -- it decides
 * who among the MEMBERS may see the picture, which is a different question. The
 * storage policy's moderator branch sits above the new term for the same
 * reason.
 */

-- ---------------------------------------------------------------------------
-- The card gains a field
-- ---------------------------------------------------------------------------
--
-- Adding an attribute is the compatible kind of change -- the lesson
-- `20260830160600` wrote down was that renaming a parameter or changing the
-- cardinality is not, and this does neither. `20260922120100` added `religion`
-- exactly this way.
--
-- ❗ WHY IT IS SAFE FOR THE INSTALLED ANDROID BUILDS. PostgREST serialises a
-- composite as a JSON object, and both clients map it field by field --
-- `toCard` on the web, `toMember` on the app -- so a key neither of them knows
-- about is read by neither of them. v0.1.5 keeps behaving exactly as it does
-- today: it receives a null `photo_path`, renders the monogram it already
-- renders for a member with no photograph, and never shows the explanatory
-- line. The boundary holds for it regardless, because the boundary is the
-- storage policy and not the field.
--
-- Every function that merely passes a card through -- `interests_received`,
-- `my_conversations`, `home_summary` -- keeps working untouched and inherits
-- the new field. The two that BUILD one are redefined below.

alter type public.member_card add attribute photos_restricted boolean cascade;

comment on type public.member_card is
  'Everything one member may learn about another. This type IS the privacy boundary -- adding a field here exposes it to every member.';

-- From 20261127100100, with `photos_restricted` filled in. Nothing else
-- changes.
--
-- ❗ The new term is in the SELECT LIST and NOT in the WHERE clause, and that
-- is load-bearing twice over:
--
--   * A restricted photograph does not hide a PROFILE. The member is still
--     discoverable, still openable, still contactable -- withholding the
--     picture is the whole of the feature, and filtering the row would have
--     turned a photograph setting into an invisibility setting.
--   * `scripts/digest-invariants.mjs` asserts that `member_profile` applies
--     exactly three visibility terms, because `member_profile_visible` -- which
--     the activity digest uses -- has to carry the same ones. A fourth term
--     here would fail that check, correctly: the digest carries no photograph,
--     so it must not honour a photograph setting.

create or replace function public.member_profile(member_id uuid)
returns setof public.member_card
language sql
stable
security definer
set search_path = public
as $$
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
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.cities c on c.id = p.city_id
  where p.id = member_id
    and p.onboarding_stage = 'onboarding_completed'
    -- From 20261126110100_demonstration_isolation.sql.
    and public.accounts_may_meet(auth.uid(), p.id)
    and not exists (
      select 1 from public.member_blocks b
      where (b.blocker_id = auth.uid() and b.blocked_id = p.id)
         or (b.blocker_id = p.id and b.blocked_id = auth.uid())
    );
$$;

revoke execute on function public.member_profile(uuid) from public, anon;
grant execute on function public.member_profile(uuid) to authenticated;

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
    select
      p.id,
      p.city_id as my_city_id,
      p.gender  as my_gender,
      p.seeking as my_seeking,
      -- Carried through by 20261126110100_demonstration_isolation.sql.
      p.account_kind as my_kind,
      c.state   as my_state,
      p.suspended_at is not null as suspended
    from public.profiles p
    left join public.cities c on c.id = p.city_id
    where p.id = auth.uid()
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
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.cities c on c.id = p.city_id, me
  where p.onboarding_stage = 'onboarding_completed'
    and p.id <> me.id
    -- From 20261126110100. An account meets only accounts of its own kind.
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
         ))
  order by
    case
      when me.my_city_id is not null and p.city_id = me.my_city_id then 0
      when me.my_state is not null and c.state = me.my_state then 1
      else 2
    end,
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

-- ---------------------------------------------------------------------------
-- The storage policy -- where this is actually enforced
-- ---------------------------------------------------------------------------
--
-- ❗ The policy NAME is kept BYTE-IDENTICAL to the one
-- `20261127100100_content_moderation.sql` created. Two migrations in a row have
-- now recorded why, and it has not stopped being true: the next migration to
-- touch photograph reads will `drop policy if exists "<name>"` and create its
-- own. Rename it here and that drop misses, leaving two permissive SELECT
-- policies -- which OR together, and a policy that ORs with a wider one is the
-- wider one. The name has been slightly inaccurate since blocking was added to
-- it; the accuracy is not worth the trap.
--
-- Three ways to be allowed, and no fourth. Only the third changes, and it only
-- narrows.

drop policy if exists "Members read approved photos of people they may see" on storage.objects;

create policy "Members read approved photos of people they may see"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'profile-photos'
    and (
      -- Your own, in any state. Requirement 5, and you have to be able to see
      -- what you are waiting on.
      (storage.foldername(name))[1] = (select auth.uid())::text

      -- A moderator, so the queue can be worked. ❗ Above the new term
      -- deliberately: a visibility preference is not a veto over moderation.
      or public.is_moderator()

      or (
        -- From 20261127100100. Reviewed and permitted.
        public.photo_is_publishable(name)
        -- From 20261126110100. The same population.
        and public.may_meet(((storage.foldername(name))[1])::uuid)
        -- From 20261126120100. Not blocked, in either direction.
        and public.not_blocked(((storage.foldername(name))[1])::uuid)

        -- ⬇ THE ONLY NEW CLAUSE. Last, so the three boundaries above decide
        -- first and this can only ever narrow what they allowed -- which is
        -- requirement 6 expressed structurally rather than in prose: blocking,
        -- isolation and moderation cannot be loosened by a preference that is
        -- ANDed after them.
        and public.photos_unlocked_for_me(((storage.foldername(name))[1])::uuid)
      )
    )
  );

-- ---------------------------------------------------------------------------
-- WHAT THIS DOES NOT CLOSE
-- ---------------------------------------------------------------------------
--
-- ❗ A SIGNED URL ALREADY ISSUED GOES ON WORKING UNTIL IT EXPIRES, and so does
-- an image already on somebody's device. Both clients call
-- `createSignedUrl(path, 3600)`; a signed URL is a self-contained token that
-- the storage service validates on its own, without re-consulting this policy.
-- So switching from `eligible_members` to `connections_only` does not invalidate
-- a URL somebody was handed in the previous hour, and nothing invalidates a
-- picture their browser or `expo-image` has already cached.
--
-- THE WORST CASE, stated exactly: a member who has had photographs visible and
-- then restricts them is exposed to anybody who loaded a card in the preceding
-- hour, for the remainder of that hour. `npm run privacy:local` measures this
-- rather than assuming it, and asserts the bound.
--
-- What this migration does guarantee from the moment it is applied is that
-- **no new signed URL can be minted** and that the bytes cannot be fetched
-- directly -- by a remembered path, by a guessed one, or with no session at all.
--
-- Three things would close more of the window, and none is attempted here:
--
--   * a shorter signature lifetime -- cheap, and it trades the window against
--     re-signing every list on every scroll;
--   * rotating the object path when the setting changes -- closes it almost
--     entirely, and means moving every file and rewriting every
--     `profile_photos.storage_path` inside one transaction that can fail
--     halfway;
--   * proxying the bytes through a request that re-checks the policy -- closes
--     it completely, and replaces a signed URL with a server that must stay up
--     and be paid for.
--
-- The existing one-hour expiry is NOT widened here, and
-- `docs/22-photograph-visibility.md` carries this caveat where somebody
-- changing the setting will find it. The same limitation, for the same reason,
-- is already recorded for blocking in `20261126120100` and for account-kind
-- isolation in `docs/19-demonstration-isolation.md`.
