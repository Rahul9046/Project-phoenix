-- ---------------------------------------------------------------------------
-- Who may meet whom, now that "never married" is an answer
-- ---------------------------------------------------------------------------
--
-- `20261206100100` added the value. This file is every rule that reads it.
--
-- WHAT IS BEING ADDED, in one paragraph, because the rest of this file is the
-- consequences. A never-married adult may join Eraya only by saying, in so many
-- words, that they are here to meet somebody who is divorced, separated or
-- widowed. An existing member meets never-married people only if they have
-- chosen to; nobody is opted in by this migration or by any later one. And two
-- never-married members are never introduced to each other, whatever either of
-- them has chosen -- because a product where they could would stop being this
-- product, and would have stopped quietly.
--
-- ---------------------------------------------------------------------------
-- THE SHAPE OF THE RULE, AND WHY IT IS SHAPED LIKE THAT
-- ---------------------------------------------------------------------------
--
-- The rule is PAIRWISE and SYMMETRIC, like `genders_are_compatible` next door,
-- and for the same reason: an asymmetric visibility rule produces a product
-- where one person can see another who cannot see them back, and every
-- surface then has to remember which direction it is asking in. One function
-- answers about a pair, and discovery, the profile, interests, connections and
-- the photograph policy all call it.
--
-- ❗ THE FIRST BRANCH IS THE WHOLE OF REQUIREMENT 6. Before anything else is
-- considered, a pair in which NEITHER side is never-married answers true. Not
-- "answers true because the switch is off", not "answers true because both
-- defaults happen to allow it" -- answers true structurally, on the first
-- branch, with no further terms consulted. So the 128 profiles that exist today
-- cannot have their eligibility changed by this migration, by the activation
-- switch, by a preference default, or by a later edit that gets a branch wrong,
-- because none of those are reached for them.
--
-- `npm run eligibility:local` measures that rather than trusting it: the deck
-- of every existing fixture is fingerprinted before and after, and the
-- fingerprints have to be identical.
--
-- ---------------------------------------------------------------------------
-- TWO DIFFERENT QUESTIONS, KEPT APART
-- ---------------------------------------------------------------------------
--
-- It would be easy to write this as one function and it would be wrong, because
-- there are two questions and they have different answers for the same pair:
--
--   A. MAY these two be introduced?  -- a product rule, about the people
--   B. CAN this client render it?    -- a compatibility fact, about the software
--
-- A is `accounts_relationship_eligible`. B is `client_supports`. They are
-- combined in exactly one place -- discovery -- and nowhere else, and the
-- reason is in each section below. Conflating them would mean an old build
-- silently losing a conversation it already has (if B hid rows A allowed), or a
-- member being offered an introduction their own preference refused (if A were
-- softened to keep B simple).
--
-- ---------------------------------------------------------------------------
-- WHAT IS DELIBERATELY NOT HERE
-- ---------------------------------------------------------------------------
--
-- **No entitlement is read.** Nothing below touches `subscriptions` or
-- `entitlements`. Being open to meeting somebody is not a feature to sell, and
-- a never-married member who could only be seen by paying members would be a
-- worse product than not admitting them at all.
--
-- **No trigger on `messages`.** Requirement 7 names messaging, and the honest
-- answer is that a relationship-eligibility gate there could only ever refuse a
-- message inside a connection that already exists -- which requirement 9
-- forbids. `messages`' own policy already requires a live connection, and
-- `connections` is guarded below, so the only route to a conversation is
-- through a pair this file has already approved. A trigger that can never fire
-- is not defence in depth, it is a comment that looks like code.
--
-- **Nothing is reset.** No existing column is rewritten, no row is updated, and
-- there is no `UPDATE profiles SET` anywhere in this file. The two new columns
-- arrive null, which is their "nobody has been asked" state.
--
-- **`seeking`, gender compatibility, blocks, suspension, demonstration
-- isolation, photograph privacy, geographical reach and passed profiles are
-- untouched.** Where a predicate below is re-declared in full it is because the
-- function had to be rewritten to add one term, and the surrounding text is the
-- production body carried across unchanged. Every one of those rules is
-- asserted in `npm run eligibility:local` for exactly that reason.

comment on type public.relationship_status is
  'The life chapters Eraya is built around. Deliberately no "single". never_married is not "single": it is an adult who has never been married and who has confirmed they are here to meet somebody who is divorced, separated or widowed -- see public.relationship_statuses_may_meet, which never introduces two of them to each other.';

-- ---------------------------------------------------------------------------
-- The two new columns
-- ---------------------------------------------------------------------------
--
-- `open_to_never_married` is THREE-STATE on purpose, and the third state is the
-- point of requirement 4.
--
--   null   nobody has asked this member yet. 124 of the 128 profiles that exist
--          when this is applied will be here, and will stay here until they
--          answer. Treated as "no" everywhere, by `coalesce` in one place.
--   false  they were asked and said no. A different fact, and the product may
--          not keep asking.
--   true   they chose this.
--
-- A `not null default false` column would collapse the first two, and then
-- there would be no way to tell a member who declined from one who has never
-- seen the question -- which is the difference between a product that asks once
-- and a product that nags. `notification_settings.activity_digest` is
-- three-state for the same reason and `20261130100100` says so.
--
-- ❗ NOT a default of `true` under any circumstance, and not writable by
-- anybody but the member: it is written through the ordinary "Members can
-- update their own profile" policy, the same route as religion and the city,
-- with the id coming from the session. There is no privileged path, no
-- moderator override and no backfill.

alter table public.profiles
  add column open_to_never_married boolean,
  add column expanded_eligibility_acknowledged_at timestamptz;

comment on column public.profiles.open_to_never_married is
  'This member''s own answer to whether they are open to being introduced to never-married members. Null means they have not been asked -- every profile that existed before this column -- and is treated as no. Nothing ever sets this on a member''s behalf.';

comment on column public.profiles.expanded_eligibility_acknowledged_at is
  'When a never-married applicant confirmed that Eraya is for meeting people who are divorced, separated or widowed. Required by profiles_never_married_acknowledged before the status can be stored, so the confirmation cannot be skipped by calling the API directly.';

-- ---------------------------------------------------------------------------
-- The acknowledgement, enforced by the database and not by a screen
-- ---------------------------------------------------------------------------
--
-- Requirement 2 is "require never-married applicants to explicitly acknowledge".
-- A screen that shows a sentence and a button is not a requirement, it is a
-- habit: the next client, the next refactor or a direct PATCH to
-- `/rest/v1/profiles` all go around it. So the status cannot be stored at all
-- without the timestamp, which is the same argument `create_enums` makes for
-- refusing "single" in the type rather than withholding it in the UI.
--
-- `<>` and not `is distinct from`, deliberately: a NULL status yields NULL,
-- which a check constraint accepts. A profile that has not answered the
-- question yet must not be refused, and every profile is in that state for the
-- few seconds between signup and the onboarding step.

alter table public.profiles
  add constraint profiles_never_married_acknowledged
    check (
      relationship_status <> 'never_married'
      or expanded_eligibility_acknowledged_at is not null
    );

-- And the mirror of rule 5, stored rather than merely enforced at read time.
-- A never-married member being "open to never-married members" is not a
-- preference the product can honour, so it is not a row the product will hold.
-- Without this, such a row would be accepted and then silently ignored, which
-- is the kind of state that gets read back years later as a bug in the rule.

alter table public.profiles
  add constraint profiles_never_married_not_open
    check (
      relationship_status <> 'never_married'
      or open_to_never_married is not true
    );

-- ---------------------------------------------------------------------------
-- The switch
-- ---------------------------------------------------------------------------
--
-- ❗ FALSE ON APPLY, and this is the safeguard the whole staged rollout rests
-- on. While it is false no profile can hold `never_married` -- the trigger
-- below refuses the write -- so there is nothing for an installed Android build
-- to fail to render, and applying these two migrations to production changes
-- what precisely nobody sees.
--
-- It is also the kill switch, and it works in the direction a kill switch has
-- to. Setting it back to false does not delete anybody or rewrite any row: it
-- makes `relationship_statuses_may_meet` answer false for every pair involving
-- a never-married member, so they leave every deck, every count, every profile
-- route and every photograph immediately and without a deploy. What it cannot
-- do is un-make a connection that has already formed -- see the override in
-- `accounts_relationship_eligible` -- and that is requirement 9 winning over
-- the switch, on purpose.
--
-- One update, no deploy, no migration:
--
--   update public.ops_config set value = 'true'::jsonb, updated_at = now()
--    where key = 'expanded_eligibility_enabled';

insert into public.ops_config (key, value) values
  ('expanded_eligibility_enabled', 'false'::jsonb)
on conflict (key) do nothing;

create or replace function public.expanded_eligibility_active()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select c.value = 'true'::jsonb
       from public.ops_config c
      where c.key = 'expanded_eligibility_enabled'),
    false
  );
$$;

revoke execute on function public.expanded_eligibility_active() from public, anon;
grant execute on function public.expanded_eligibility_active() to authenticated;

comment on function public.expanded_eligibility_active() is
  'Whether expanded relationship eligibility is switched on. Read from ops_config so it changes with one UPDATE and no deploy. Granted to members because both clients have to know whether to offer the option at all -- it discloses one boolean about the product and nothing about any person. Fails closed when the key is missing.';

-- ---------------------------------------------------------------------------
-- Does the caller's software know what to do with this?
-- ---------------------------------------------------------------------------
--
-- ❗ THIS IS THE ONLY THING STANDING BETWEEN A NEW ENUM VALUE AND A CRASH IN AN
-- APK SOMEBODY ALREADY HAS.
--
-- There is no app-version header on this project and no table recording one, so
-- the server cannot ask how old a client is. It can ask what a client says it
-- can do, which is a better question anyway: it is true of the build in front
-- of it rather than of a version number somebody has to keep a compatibility
-- table for.
--
-- Both clients already send `x-eraya-client` to distinguish traffic in the
-- logs. This reads a second header, `x-eraya-supports`, a comma-separated list
-- of capability names. A build that does not send it -- which is every build
-- published before today, and every other HTTP client in the world -- gets
-- `false`, and `false` means the never-married population is simply not there.
--
-- PostgREST exposes the request's headers as a JSON GUC. Three ways this is
-- written defensively, each for a reason:
--
--   * `current_setting(..., true)` so a context with no GUC at all -- psql, a
--     migration, a trigger fired by the service role -- answers NULL rather
--     than raising.
--   * `plpgsql` with an exception handler, because the one thing worse than
--     failing closed here is raising inside a WHERE clause and taking discovery
--     down for everybody.
--   * matched as `,name,` inside a comma-wrapped list, so `expanded-statuses`
--     is not matched by a client that sends `expanded-statuses-v2` or
--     `no-expanded-statuses`.
--
-- Fails CLOSED, and "closed" here means "behaves exactly like yesterday".
--
-- NOT security definer: it reads no table, so there is nothing to escalate.

create or replace function public.client_supports(capability text)
returns boolean
language plpgsql
stable
set search_path = public
as $$
declare
  declared text;
begin
  if capability is null or btrim(capability) = '' then
    return false;
  end if;

  begin
    declared := nullif(current_setting('request.headers', true), '')::json
                  ->> 'x-eraya-supports';
  exception when others then
    return false;
  end;

  if declared is null then
    return false;
  end if;

  return position(
    ',' || lower(btrim(capability)) || ','
    in ',' || replace(lower(declared), ' ', '') || ','
  ) > 0;
end;
$$;

revoke execute on function public.client_supports(text) from public, anon;
grant execute on function public.client_supports(text) to authenticated;

comment on function public.client_supports(text) is
  'Whether the calling client declared the named capability in its x-eraya-supports header. Used to keep a new relationship_status value away from installed Android builds that compile a closed label map and would throw on it. Fails closed, which is the behaviour every build published before 2026-12-06 already has.';

/*
 * The capability name, written down once so the clients and the probe can be
 * checked against it rather than against each other.
 *
 * `expanded-statuses` and not `never-married`: what a client is promising is
 * that it can render a relationship_status it does not recognise, which is a
 * property of the code and stays true for the next value too.
 */
comment on column public.profiles.relationship_status is
  'The member''s own chapter. May be never_married only once expanded eligibility is switched on and the member has acknowledged what Eraya is for. A client that has not declared the "expanded-statuses" capability in x-eraya-supports is never shown that value -- see public.presentable_relationship_status.';

-- ---------------------------------------------------------------------------
-- The rule itself: pure, total, and the only place the policy lives
-- ---------------------------------------------------------------------------
--
-- Table-free on purpose. Everything it needs is an argument, so it can be
-- reasoned about on its own, evaluated from SQL with no fixtures, and -- this is
-- the part that matters -- mirrored exactly by `packages/eligibility`, which is
-- the copy the two clients use to decide what to show.
-- `npm run eligibility:local` grades the TypeScript against this function over
-- all 450 argument combinations rather than trusting that two implementations
-- of one sentence agree.
--
-- ---------------------------------------------------------------------------
-- ❗ `set search_path` ON A FUNCTION THAT TOUCHES NO TABLE, AND WHY IT IS
-- LOAD-BEARING
-- ---------------------------------------------------------------------------
--
-- This function reads nothing, so pinning its search path looks like cargo
-- cult. It is what makes the `revoke` below actually hold, and that was
-- measured rather than suspected.
--
-- Written first as `immutable` with no `set` clause, ACL confirmed as
-- `{postgres=X/postgres,service_role=X/postgres}` -- `authenticated` with no
-- EXECUTE -- and then called through PostgREST on the local stack:
--
--   declaration                    cold, as a member   warm, as a member
--   immutable, no SET              403 42501           200 true
--   stable, no SET                 403 42501           200 true
--   immutable + set search_path    403 42501           403 42501
--   stable + set search_path       403 42501           403 42501
--   stable + security definer      403 42501           403 42501
--
-- "warm" is after the service role -- which legitimately has EXECUTE -- has
-- called the same RPC 25 times on PostgREST's pooled connection.
--
-- WHAT IS HAPPENING. A plain `language sql` function with no `security definer`
-- and no `SET` clause is INLINED: Postgres substitutes its body into the
-- calling query at planning time, and after that there is no function call left
-- for an EXECUTE check to attach to. PostgREST runs prepared statements on a
-- pooled connection, so the plan is built once -- under whichever role got
-- there first -- and reused for every later caller. Volatility has nothing to
-- do with it; the table above rules that out directly. A non-null `proconfig`
-- makes the function un-inlinable, which is why the `set` clause closes it, and
-- so does `security definer`.
--
-- WHY THIS MATTERS BEYOND THIS FUNCTION. What leaks here is nothing: a pure
-- truth table over two enums and two booleans, answering about no person. The
-- reason to close it is that `revoke ... from public, anon, authenticated` is
-- this repository's convention for every function members must not reach, and
-- `scripts/security-invariants.mjs` checks the text of those revokes. A revoke
-- that reads correctly and does not hold is the exact failure this project has
-- paid for before, and the next pure helper somebody writes might answer about
-- a person.
--
-- Two functions that predate this one were in the same position --
-- `disclosed_religion` and `phone_is_verified`, both revoked, both inlinable --
-- and both are pinned at the end of this file. Neither was ever actually
-- reachable, because the bypass needs the service role to call that exact RPC
-- and nothing does; the boundary was simply softer than it read. There is now a
-- structural invariant so the next one cannot be written this way.
--
-- `npm run eligibility:local` §2 asserts the refusal BOTH cold and after 450
-- service-role calls, because the warm case is the one that found this.

create or replace function public.relationship_statuses_may_meet(
  a_status public.relationship_status,
  a_open_to_never_married boolean,
  b_status public.relationship_status,
  b_open_to_never_married boolean,
  expansion_active boolean
)
returns boolean
language sql
immutable
-- Not decoration. See the measurement above: without this the revoke below
-- does not hold, because the function is inlined and there is no call left to
-- check a privilege on.
set search_path = public
as $$
  select case
    when a_status is distinct from 'never_married'
     and b_status is distinct from 'never_married' then true
    when not coalesce(expansion_active, false) then false
    when a_status = 'never_married' and b_status = 'never_married' then false
    when a_status = 'never_married' then coalesce(b_open_to_never_married, false)
    else coalesce(a_open_to_never_married, false)
  end;
$$;

revoke execute on function public.relationship_statuses_may_meet(
  public.relationship_status, boolean, public.relationship_status, boolean, boolean
) from public, anon, authenticated;

comment on function public.relationship_statuses_may_meet(
  public.relationship_status, boolean, public.relationship_status, boolean, boolean
) is
  'Whether two chapters may be introduced. Pure and symmetric. A pair with no never-married member answers true on the first branch, so this function cannot change the eligibility of anybody who existed before it. Two never-married members never may, whatever either has chosen. Mirrored by packages/eligibility for the clients; the probe grades the two against each other.';

-- ---------------------------------------------------------------------------
-- The same rule, about two accounts, with the one exception requirement 9 asks
-- for
-- ---------------------------------------------------------------------------
--
-- ❗ A CONNECTION THAT EXISTS IS NEVER UN-MADE BY A PREFERENCE.
--
-- Two people who have each chosen the other have already answered the question
-- this rule exists to ask, and more definitively than a toggle ever could. So
-- if a member withdraws their openness afterwards, the consequence is that they
-- meet no NEW never-married people -- not that a conversation they are in
-- disappears, not that a name vanishes from their inbox, and not that a
-- photograph they could see yesterday is withheld.
--
-- The override is deliberately on the existence of the connection ROW and not
-- on `ended_at is null`. An ended conversation is still history, `my_conversations`
-- still lists it, and losing it from the inbox because of a preference change
-- would be the same loss in a quieter form. The visible consequence of that
-- choice, stated so nobody has to find it: a member who withdraws their
-- openness can still have an ended connection revived by the other person,
-- because `express_interest` revives rather than re-creates. That is the price
-- of the same rule and it is the right way round -- a connection that existed
-- is not a new introduction.
--
-- `a = b` first. A member reading their own card through `member_profile` must
-- not be refused by a rule about pairs, and branch 3 above would refuse a
-- never-married member asked about themselves.
--
-- Fails CLOSED on a missing profile, exactly as `accounts_may_meet` does: an id
-- that does not resolve is not a reason to allow contact.
--
-- Not granted to any client role. It takes two arbitrary ids and would let
-- anybody classify the population by chapter.

create or replace function public.accounts_relationship_eligible(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when a is null or b is null then false
    when a = b then true
    when exists (
      select 1 from public.connections c
       where c.member_a = least(a, b)
         and c.member_b = greatest(a, b)
    ) then true
    else coalesce(
      (select public.relationship_statuses_may_meet(
                pa.relationship_status, pa.open_to_never_married,
                pb.relationship_status, pb.open_to_never_married,
                public.expanded_eligibility_active())
         from public.profiles pa, public.profiles pb
        where pa.id = a and pb.id = b),
      false)
  end;
$$;

revoke execute on function public.accounts_relationship_eligible(uuid, uuid)
  from public, anon, authenticated;

comment on function public.accounts_relationship_eligible(uuid, uuid) is
  'Whether two accounts may be introduced on the strength of their chapters and their stated openness -- with the exception that a connection which already exists always may, so withdrawing a preference cannot break a conversation. Fails closed on a missing profile. Not granted to clients: it classifies arbitrary ids.';

-- ---------------------------------------------------------------------------
-- The same question, only ever about the caller
-- ---------------------------------------------------------------------------
--
-- Row-level security expressions run as the querying role, so a policy may only
-- call a function that role can EXECUTE -- and it must be a `security definer`
-- function rather than an inline subquery, because the predicate has to read
-- another member's `relationship_status` and `profiles`' own RLS allows a member
-- to read only their own row. Inline, the comparison would be NULL for everybody
-- but the caller and the storage policy below would withhold every photograph
-- in the product. `20261126110100`, `20261127100100` and `20261204100100` each
-- record the same trap costing the same mistake; this is the fourth time, and
-- the pattern is now the house one.
--
-- WHAT GRANTING THIS GIVES AWAY, stated rather than glossed: for an id the
-- caller already holds, whether that member may be introduced to them. It
-- discloses no profile content and nothing about any third party, and the
-- caller can already learn the same bit by noticing the member is absent from
-- their deck.

create or replace function public.relationship_eligible_for_me(other uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.accounts_relationship_eligible(auth.uid(), other);
$$;

revoke execute on function public.relationship_eligible_for_me(uuid) from public, anon;
grant execute on function public.relationship_eligible_for_me(uuid) to authenticated;

comment on function public.relationship_eligible_for_me(uuid) is
  'True when the calling member and the given member may be introduced under the relationship-eligibility rule. Caller-relative on purpose, so it cannot be used to classify the population by chapter. Fails closed with no session.';

-- ---------------------------------------------------------------------------
-- What a card says, for a client that cannot read it
-- ---------------------------------------------------------------------------
--
-- NULL, and NULL specifically, because it is the one value every screen in both
-- apps already handles. `DeckCard`, `MemberCard`, `member/[id]`, the
-- conversations list and the web's `MemberPresentation` all guard the chapter
-- chip with a null check -- they have had to since the column was nullable,
-- which is since the beginning. So a never-married member reaches an old build
-- as a card with no chapter line, which is a card that renders.
--
-- The capability is an ARGUMENT, not a header read inside this function, so a
-- caller producing many rows reads the header once and passes the answer down
-- rather than paying for a plpgsql call per row.
--
-- ❗ This is the safety net, not the policy. Discovery separately withholds the
-- ROW from a client that cannot render the status, because choosing whether to
-- express interest in somebody requires knowing their chapter. This function is
-- what keeps the surfaces where the relationship ALREADY EXISTS -- a
-- conversation, a connection, a profile reached from one -- working rather than
-- crashing. The two jobs are different and both are needed.

create or replace function public.presentable_relationship_status(
  status public.relationship_status,
  client_renders_expanded boolean
)
returns public.relationship_status
language sql
immutable
-- Same reason as `relationship_statuses_may_meet` above: the `set` clause is
-- what stops this being inlined, and inlining is what makes its revoke
-- unenforceable on a warmed connection.
set search_path = public
as $$
  select case
    when status = 'never_married'
     and not coalesce(client_renders_expanded, false) then null
    else status
  end;
$$;

revoke execute on function public.presentable_relationship_status(
  public.relationship_status, boolean
) from public, anon, authenticated;

comment on function public.presentable_relationship_status(public.relationship_status, boolean) is
  'A relationship status as a given client can safely render it: never_married becomes NULL for a client that has not declared the expanded-statuses capability, because NULL is the one value every installed build already handles. Never changes any other value.';

-- ---------------------------------------------------------------------------
-- The write guard: two rules about who may enter this chapter at all
-- ---------------------------------------------------------------------------
--
-- This is what makes "applying these migrations changes nothing" a fact about
-- the database rather than a claim about the clients. A direct PATCH to
-- `/rest/v1/profiles` with `relationship_status=never_married` is refused here,
-- by the same route a client would take.
--
-- A `check` constraint cannot do either job: both read something a constraint
-- may not -- `ops_config`, and the row's own previous state.
--
-- Note the DIRECTION of both tests. They refuse only a write that MOVES a
-- profile INTO `never_married`. A profile already holding the value is left
-- alone, so turning the switch off does not make 400 other columns on that row
-- unwritable -- a member whose eligibility has been withdrawn must still be
-- able to edit their name, change their city, and delete their account.
--
-- ---------------------------------------------------------------------------
-- RULE 2: ❗ ONLY DURING ONBOARDING, AND THIS IS THE BACKWARD-COMPATIBILITY FIX
-- ---------------------------------------------------------------------------
--
-- A member who has already finished onboarding can never enter this chapter.
--
-- WHY, stated as the failure it prevents. Every Android build published before
-- 0.1.8 compiled a closed `Record<RelationshipStatus, TranslationKey>` and
-- reads its OWN profile row straight from this table -- not through
-- `member_profile`, not through `discover_members`, so none of the card-producer
-- safeguards can reach it. An unknown value therefore throws inside
-- `packages/i18n`'s `lookup` on the "You" profile screen of a build that is
-- already on somebody's phone and cannot be recalled.
--
-- There is no server-side way to make a pre-0.1.8 bundle render a value it has
-- never heard of. `NULL` is not an escape either, and that was checked rather
-- than assumed: `nextRouteFor` runs on every launch and opens with
-- `if (!profile.relationshipStatus) return routes.relationship`, so a null
-- would park the member on an onboarding screen that does not offer the option
-- they chose. A truthy unknown value at least routes correctly and breaks one
-- screen; a null breaks the whole app for them.
--
-- So the only safe answer is that the state cannot arise for anybody who owns
-- an installed build with history. "Has completed onboarding" is the closest
-- honest proxy for that, and it is also the right product rule on its own
-- terms: Eraya's existing members are divorced, separated or widowed, and
-- "never married" is not a life event that happens to somebody afterwards. It
-- is an answer an APPLICANT gives, not a correction a member makes.
--
-- WHAT THIS CLOSES, exactly: all 123 existing member profiles are
-- `onboarding_completed`, so not one of them can reach the value through any
-- route -- the website's `/onboarding/relationship`, which does NOT redirect a
-- completed member away, the app's Edit profile screen, or a hand-written
-- PATCH. The reviewed crash path is closed at its source rather than contained
-- downstream.
--
-- ❗ WHAT IT DOES NOT CLOSE, so nobody has to find it. Somebody who signed up
-- on a pre-0.1.8 build, stopped before finishing, and later completes
-- onboarding on the website as never-married would still meet the crash on
-- their own profile screen in that old app. That window is narrow by
-- construction -- they are a brand-new account with no connections,
-- conversations or history -- it is bounded to one screen because the routing
-- above still works, and the web acknowledgement tells them to update the app
-- before they choose. It cannot be closed from the server, and closing it by
-- forcing an app-wide update would take the product away from members who are
-- not affected at all.
--
-- `old.onboarding_stage`, never `new`. The onboarding step that writes the
-- chapter also advances the stage, and several callers write both columns in
-- one statement -- testing `new` would refuse the legitimate write that creates
-- the value in the first place.
--
-- The bypass for a session-less caller is deliberate and is the same shape
-- `profiles_guard_account_kind` uses. It leaves the service role a support
-- route, because a member who gave the wrong answer at onboarding should not be
-- stuck with it for ever. ❗ The operator has to confirm the member is on 0.1.8
-- or later BEFORE using it -- that is the whole precondition this guard exists
-- to protect, and nothing in the database can check it for them.
-- `docs/23-expanded-eligibility.md` says so where the remedy is written down.

create or replace function public.profiles_guard_expanded_eligibility()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  entering boolean := new.relationship_status = 'never_married'
    and (tg_op = 'INSERT' or old.relationship_status is distinct from 'never_married');
begin
  if entering and not public.expanded_eligibility_active() then
    raise exception 'expanded relationship eligibility is not enabled';
  end if;

  if entering
     and tg_op = 'UPDATE'
     and old.onboarding_stage = 'onboarding_completed'
     and auth.uid() is not null then
    raise exception
      'never_married may only be chosen during onboarding'
      using hint = 'An installed Android build older than 0.1.8 cannot render this chapter on its own profile screen.';
  end if;

  return new;
end;
$$;

revoke execute on function public.profiles_guard_expanded_eligibility()
  from public, anon, authenticated;

create trigger profiles_guard_expanded_eligibility
  before insert or update on public.profiles
  for each row execute function public.profiles_guard_expanded_eligibility();

comment on function public.profiles_guard_expanded_eligibility() is
  'Refuses a member-originated write that moves a profile into never_married, either while expanded eligibility is switched off or once that profile has completed onboarding. The second rule is the backward-compatibility fix: an Android build older than 0.1.8 reads its own row straight from profiles and throws on an unrecognised chapter, so the value must never reach a profile that already has an installed app with history. Tests the transition and not the state, so a profile that already holds the value stays fully editable and deletable.';

-- ---------------------------------------------------------------------------
-- Discovery
-- ---------------------------------------------------------------------------
--
-- `discovery_candidates` is `20261205100100`'s body with TWO terms added and
-- nothing else changed. Re-declared in full rather than patched because a
-- reader needs to see the whole predicate; the signature is byte-identical, so
-- no grant moves and no client call changes.
--
-- Both callers get both terms, which is the point of the clause living here:
-- `discovery_availability`'s counts and `discover_members`' deck cannot
-- disagree about who is eligible, so the product cannot promise nine people
-- beyond your city and then produce eight.
--
-- The two terms, and why they are two:
--
--   RELATIONSHIP ELIGIBILITY -- the product rule. Evaluated from the columns
--   directly rather than through `accounts_relationship_eligible`, because the
--   connection override in that function is irrelevant here (anyone connected
--   is already excluded: a connection means both sides have an interest row,
--   and the clause above excludes every member with one) and a per-row
--   subquery over `connections` would be paid for nothing.
--
--   CLIENT CAPABILITY -- not a product rule at all. An installed build that
--   cannot render the new status is not offered it, so the deck it receives is
--   the deck it received yesterday. Both the switch and this term read the same
--   way round: they can only ever REMOVE rows relative to today.
--
-- ❗ Both are evaluated ONCE, in the `me` CTE, not once per candidate row. A
-- `stable` function with a constant argument in a WHERE clause is not hoisted
-- by the planner, and `client_supports` is plpgsql; per-row that is a function
-- call for every eligible member in India.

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
      p.suspended_at is not null as suspended,
      -- ⬇ NEW. The caller's own side of the pairwise rule, read once.
      p.relationship_status as my_status,
      p.open_to_never_married as my_open,
      public.expanded_eligibility_active() as expansion_on,
      public.client_supports('expanded-statuses') as client_renders_expanded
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
    -- ⬇ NEW. The product rule. Answers true on its first branch for every pair
    -- in which neither side is never-married, so this term cannot change what
    -- any existing member is shown.
    and public.relationship_statuses_may_meet(
          me.my_status, me.my_open,
          p.relationship_status, p.open_to_never_married,
          me.expansion_on)
    -- ⬇ NEW. Not a product rule: a compatibility floor. A client that has not
    -- declared it can render an unrecognised relationship status is never shown
    -- one, because an introduction is a decision and the chapter is part of it.
    and (me.client_renders_expanded
         or p.relationship_status is distinct from 'never_married')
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

comment on function public.discovery_candidates(
  integer, integer, uuid[], uuid[],
  public.relationship_status[], public.religion[]
) is
  'Who the caller is eligible to be introduced to, with 0 = same city, 1 = same state, 2 = further away. The single eligibility clause behind both discover_members and discovery_availability, so a count and a deck can never disagree. Applies the relationship-eligibility rule, and withholds a never-married profile from a client that has not declared it can render one. Not granted to clients: it returns ids without cards and applies no limit.';

-- ---------------------------------------------------------------------------
-- The deck
-- ---------------------------------------------------------------------------
--
-- `20261205100100`'s body with ONE change: the chapter on the card goes through
-- `presentable_relationship_status`.
--
-- It is strictly redundant today -- `discovery_candidates` has already removed
-- every never-married row for a client that cannot render one, so the CASE can
-- never fire from this caller. It is here anyway, and the reason is worth
-- stating: without it, the safety of every installed Android build would depend
-- on a term in a DIFFERENT function three calls away, and the next person to
-- adjust discovery's filters would have no way to know they were holding a
-- crash in their hands. The property "a card producer never emits a status the
-- caller cannot render" is local, checkable, and true of each producer on its
-- own.
--
-- Everything else -- the reach, the tiers, the ordering, the limit -- is
-- untouched.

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
      p.discovery_reach as my_reach,
      -- ⬇ NEW, and read once for the whole deck.
      public.client_supports('expanded-statuses') as client_renders_expanded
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
    public.presentable_relationship_status(
      p.relationship_status, me.client_renders_expanded),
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

comment on function public.discover_members(
  integer, integer, integer, integer, uuid[], uuid[],
  public.relationship_status[], public.religion[]
) is
  'The people one member may be introduced to, nearest first and stable for the day. Honours the member''s stored discovery_reach, which an explicit city_ids selection overrides. Relationship eligibility, gender compatibility, blocks, suspension, demonstration isolation, photograph privacy and already-decided profiles all live in discovery_candidates. A chapter a caller''s client cannot render is presented as absent rather than as itself.';

-- ---------------------------------------------------------------------------
-- One profile, reached directly
-- ---------------------------------------------------------------------------
--
-- `20261204100100`'s body with ONE term added and the chapter presented
-- safely.
--
-- ❗ THE TERM USES `accounts_relationship_eligible`, which carries the
-- connection override -- unlike discovery, which does not need it. That is the
-- whole of requirement 9 on this surface: `my_conversations` reaches every
-- conversation through this function laterally, and a lateral over a
-- set-returning function DROPS the row when the function returns nothing. So a
-- member who withdraws their openness and whose eligibility term had no
-- override would watch an existing conversation disappear from their inbox,
-- silently, with the messages still in the database. `member_photos` gates on
-- `exists (select 1 from member_profile(...))` and would withhold that person's
-- photographs for the same reason.
--
-- The chapter is nulled rather than the row withheld here, which is the
-- opposite choice from discovery and is deliberate. The question this surface
-- answers is "show me this person I already have a reason to be looking at",
-- not "should I meet them" -- so a missing chip is a small, honest degradation,
-- while a missing person would be a broken product.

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
    public.presentable_relationship_status(
      p.relationship_status,
      public.client_supports('expanded-statuses')),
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
    -- ⬇ NEW. With the connection override, so an existing conversation,
    -- connection or photograph is never withdrawn by a preference change.
    and public.accounts_relationship_eligible(auth.uid(), p.id)
    and not exists (
      select 1 from public.member_blocks b
      where (b.blocker_id = auth.uid() and b.blocked_id = p.id)
         or (b.blocker_id = p.id and b.blocked_id = auth.uid())
    );
$$;

revoke execute on function public.member_profile(uuid) from public, anon;
grant execute on function public.member_profile(uuid) to authenticated;

comment on function public.member_profile(uuid) is
  'One member as a card, when the caller may see them: onboarded, same account kind, relationship-eligible, and no block in either direction. A connection that already exists always satisfies the eligibility term. A chapter the caller''s client cannot render is presented as absent.';

-- ---------------------------------------------------------------------------
-- And the named-viewer version of the same three -- now four -- terms
-- ---------------------------------------------------------------------------
--
-- `20261130100100` created this so the digest worker, which has no session,
-- could ask `member_profile`'s question. `scripts/digest-invariants.mjs`
-- asserts mechanically that the two carry the same terms and fails if either
-- side gains one. It has just gained one, so this gains it too, and the
-- invariant's expected count moves from three to four in the same commit.
--
-- It does NOT gain the client-capability term, and that is correct rather than
-- an oversight: a worker sending an email has no client to be compatible with,
-- and the email carries counts rather than chapters. Making the digest honour a
-- header it never sends would silently stop every digest from mentioning a
-- never-married admirer.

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
       and public.accounts_relationship_eligible(p_viewer, p.id)
       and not exists (
         select 1 from public.member_blocks b
         where (b.blocker_id = p_viewer and b.blocked_id = p.id)
            or (b.blocker_id = p.id and b.blocked_id = p_viewer)
       )
  );
$$;

comment on function public.member_profile_visible(uuid, uuid) is
  'Whether p_viewer may see p_member at all: onboarded, same account kind, relationship-eligible, no block in either direction. The same four terms member_profile() applies inline; scripts/digest-invariants.mjs asserts they stay identical.';

-- ---------------------------------------------------------------------------
-- Interests awaiting an answer
-- ---------------------------------------------------------------------------
--
-- `20261130100100`'s body with ONE term added, the same authority the rest of
-- this file uses.
--
-- Why the count needs it at all: the list beside it reaches each sender through
-- `member_profile`, so the list is already right -- an ineligible sender's row
-- is dropped by the lateral. The count joined `profiles` directly, so without
-- this a member who had just said "no, I would rather not meet never-married
-- people" would be told one person was interested in them above an empty list.
-- `20261126110100` fixed the identical divergence for demonstration accounts
-- and the reasoning is quoted here rather than rediscovered.
--
-- No client-capability term, for the reason given above
-- `member_profile_visible`: this function is also the digest's, and the digest
-- has no client.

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
    -- ⬇ NEW, and the same authority discovery and the list use.
    and public.accounts_relationship_eligible(p_member, i.from_id)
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
  'Positive interests awaiting this member''s answer, under the same visibility and eligibility rules the list applies. Parameterised so a server-side worker can ask it for somebody else.';

-- ---------------------------------------------------------------------------
-- And the same count, bounded by arrival time
-- ---------------------------------------------------------------------------
--
-- ❗ FOUND BY `npm run digest:invariants`, NOT BY READING. The rule it enforces
-- is "every exclusion the total honours, the fresh count must honour too", and
-- the first version of this migration added the eligibility term to
-- `interests_pending_for` and forgot this one. The invariant failed by name.
--
-- What that would have cost: the digest decides whether a member has anything
-- NEW waiting by comparing this against the last send. A never-married admirer
-- the member will never be shown would have counted as news, so the email would
-- have said somebody was waiting and the badge, the list and the deck would all
-- have said nobody was. See `20261130100100`'s note on the same divergence
-- between a count and a list, and `eraya-counts-have-no-identity`: a count
-- nobody can act on is worse than silence, because the member goes looking.
--
-- Otherwise `20261130100100`'s body, unchanged, with the one term added in the
-- same place its sibling has it.

create or replace function public.interests_pending_since(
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
  from public.member_interests i
  join public.profiles p on p.id = i.from_id
  where i.to_id = p_member
    and i.kind = 'interested'
    -- The only term this does not share with interests_pending_for.
    and i.created_at > coalesce(p_since, '-infinity'::timestamptz)
    and p.onboarding_stage = 'onboarding_completed'
    and public.accounts_may_meet(p_member, i.from_id)
    -- ⬇ NEW, and the same authority.
    and public.accounts_relationship_eligible(p_member, i.from_id)
    and not exists (
      select 1 from public.profiles me
      where me.id = p_member and me.suspended_at is not null
    )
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

-- ---------------------------------------------------------------------------
-- Expressing interest
-- ---------------------------------------------------------------------------
--
-- `20261126110100`'s body with ONE check added, in the same place and for the
-- same reason: before anything is written, so an ineligible interest does not
-- leave a row behind even if a later step would have failed anyway.
--
-- The check uses `accounts_relationship_eligible`, override included. A member
-- re-expressing interest in somebody they were already connected to -- which is
-- how an ended conversation is revived -- is not a new introduction and is not
-- refused.

create or replace function public.express_interest(
  target_id uuid,
  decision public.interest_kind default 'interested'
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  reciprocated boolean;
  connection uuid;
begin
  if me is null or me = target_id then
    raise exception 'invalid target';
  end if;

  -- From 20261126110100. A cross-kind interest must not leave a row behind.
  if not public.accounts_may_meet(me, target_id) then
    raise exception 'unavailable';
  end if;

  -- ⬇ NEW, and in the same place for the same reason.
  if not public.accounts_relationship_eligible(me, target_id) then
    raise exception 'unavailable';
  end if;

  if exists (
    select 1 from public.profiles p
    where p.id in (me, target_id) and p.suspended_at is not null
  ) then
    raise exception 'unavailable';
  end if;

  if exists (
    select 1 from public.member_blocks b
    where (b.blocker_id = me and b.blocked_id = target_id)
       or (b.blocker_id = target_id and b.blocked_id = me)
  ) then
    raise exception 'unavailable';
  end if;

  insert into public.member_interests (from_id, to_id, kind)
  values (me, target_id, decision)
  on conflict (from_id, to_id) do update set kind = excluded.kind;

  if decision <> 'interested' then
    return null;
  end if;

  -- Only the positive decision is an event. Passing on someone is a private
  -- act and counting it would turn discovery into a scored experience.
  perform public.record_product_event('interest_expressed');

  select exists (
    select 1 from public.member_interests i
    where i.from_id = target_id and i.to_id = me and i.kind = 'interested'
  ) into reciprocated;

  if not reciprocated then
    return null;
  end if;

  insert into public.connections (member_a, member_b)
  values (least(me, target_id), greatest(me, target_id))
  on conflict (member_a, member_b) do update set ended_at = null, ended_by = null
  returning id into connection;

  perform public.record_product_event('connection_created');

  return connection;
end;
$$;

revoke execute on function public.express_interest(uuid, public.interest_kind)
  from public, anon;
grant execute on function public.express_interest(uuid, public.interest_kind)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Defence in depth on the two tables
-- ---------------------------------------------------------------------------
--
-- `express_interest` is the only route a client has, so these should never
-- fire. They exist because "should never fire" is a statement about today's
-- code, and because the cost of being wrong is two never-married members being
-- introduced to each other -- which is the one outcome requirement 5 names and
-- the one nobody would notice from the outside.
--
-- SEPARATE triggers from `member_interests_guard_kind` and
-- `connections_guard_kind` rather than extra lines inside them. Two reasons:
-- the account-kind guards use `accounts_may_meet_now`, whose row lock is there
-- to survive a concurrent demonstration conversion, and folding a second rule
-- into them would make that lock's purpose unreadable; and a trigger that
-- refuses for one reason should say which.
--
-- ❗ NO LOCKING VARIANT HERE, and that is measured rather than assumed.
-- `accounts_may_meet_now` exists because the demonstration conversion takes
-- `for update` on the profile rows, so an insert that waited on that lock had
-- to re-read them. The attribute THIS rule depends on -- a member's own
-- `open_to_never_married` -- is changed by that member's own
-- `update profiles set ...`, which takes `for no key update`. That does not
-- conflict with the `for key share` an interest insert takes for its foreign
-- keys, so the insert never waits, and there is no lock wait for a snapshot to
-- be stale across. A locking read here would serialise nothing and would make
-- every member's profile edit block somebody else's interest.
--
-- What remains is a genuine few-milliseconds race between a member withdrawing
-- their openness and an interest already in flight. Both outcomes are
-- acceptable -- the interest lands, or it does not -- because neither produces
-- a pairing the rule forbids: the withdrawal is about NEW introductions and the
-- member can block or decline the one that slipped through. Stated so it is a
-- decision and not an omission.

create or replace function public.member_interests_guard_relationship()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.accounts_relationship_eligible(new.from_id, new.to_id) then
    raise exception 'unavailable';
  end if;

  return new;
end;
$$;

revoke execute on function public.member_interests_guard_relationship()
  from public, anon, authenticated;

create trigger member_interests_guard_relationship
  before insert or update on public.member_interests
  for each row execute function public.member_interests_guard_relationship();

-- INSERT and UPDATE both, because `express_interest` revives an ended
-- connection with `on conflict ... do update set ended_at = null`. On the
-- revival the connection row already exists, so the override answers true and
-- the revival is allowed -- which is the documented decision, not a gap.

create or replace function public.connections_guard_relationship()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.accounts_relationship_eligible(new.member_a, new.member_b) then
    raise exception 'unavailable';
  end if;

  return new;
end;
$$;

revoke execute on function public.connections_guard_relationship()
  from public, anon, authenticated;

create trigger connections_guard_relationship
  before insert or update on public.connections
  for each row execute function public.connections_guard_relationship();

-- ---------------------------------------------------------------------------
-- Photographs
-- ---------------------------------------------------------------------------
--
-- `20261204100100`'s policy with ONE clause added. Re-declared in full, and
-- dropped by the name it currently carries -- getting that name wrong leaves
-- two permissive SELECT policies, which OR together, and a policy that ORs with
-- a wider one IS the wider one.
--
-- The new clause sits with `may_meet` and `not_blocked`, which are the other two
-- "may these two people meet at all" boundaries, and ABOVE the visibility
-- preference. Order matters only for readability here -- every clause in this
-- branch is ANDed, so each can only narrow -- but the grouping says what each
-- one is: three questions about the pair, then one about what the owner chose.
--
-- The moderator branch stays above all of it. A member's chapter is not a veto
-- over moderation, any more than their visibility preference is.
--
-- ❗ The same limitation `20261204100100` records applies unchanged and is not
-- closed here: a signed URL already issued goes on working until it expires
-- (one hour), and an image already cached on a device stays cached. So a member
-- who withdraws their openness is exposed to a never-married member who loaded
-- their card in the preceding hour, for the remainder of that hour. What is
-- guaranteed from the moment this applies is that no NEW signature can be
-- minted and the bytes cannot be fetched by a remembered path.

drop policy if exists "Members read approved photos of people they may see" on storage.objects;

create policy "Members read approved photos of people they may see"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'profile-photos'
    and (
      -- Your own, in any state. You have to be able to see what you are
      -- waiting on.
      (storage.foldername(name))[1] = (select auth.uid())::text

      -- A moderator, so the queue can be worked. ❗ Above every member-facing
      -- term deliberately.
      or public.is_moderator()

      or (
        -- From 20261127100100. Reviewed and permitted.
        public.photo_is_publishable(name)
        -- From 20261126110100. The same population.
        and public.may_meet(((storage.foldername(name))[1])::uuid)
        -- From 20261126120100. Not blocked, in either direction.
        and public.not_blocked(((storage.foldername(name))[1])::uuid)

        -- ⬇ THE ONLY NEW CLAUSE. The relationship-eligibility rule, with the
        -- connection override, so a photograph a connection could already see
        -- is never withdrawn by a preference change.
        and public.relationship_eligible_for_me(((storage.foldername(name))[1])::uuid)

        -- From 20261204100100. What the owner chose.
        and public.photos_unlocked_for_me(((storage.foldername(name))[1])::uuid)
      )
    )
  );

-- ---------------------------------------------------------------------------
-- WHAT THIS DOES NOT CHANGE, listed because somebody will ask
-- ---------------------------------------------------------------------------
--
-- `my_conversations` -- not re-declared. It reaches every card through
-- `member_profile` laterally, so it inherits the new term and the override
-- together, which is exactly the behaviour requirement 9 asks for.
--
-- `interests_received` -- not re-declared. Same lateral, same inheritance. It
-- is additionally premium-gated and there is no premium today.
--
-- `member_photos` -- not re-declared. It already gates on
-- `exists (select 1 from public.member_profile(member_id))`.
--
-- `home_summary` -- not re-declared. It counts `discover_members` and
-- `my_conversations`, both of which now apply the rule.
--
-- `revert_last_pass` -- not re-declared. It returns an id rather than a card,
-- and undoing a pass cannot resurrect somebody the eligibility rule excludes
-- because discovery re-applies the rule afterwards.
--
-- `genders_are_compatible`, `discovery_reach`, `photos_are_unlocked`,
-- `accounts_may_meet`, `not_blocked`, every moderation function, every payment
-- function and every notification function -- untouched, and `npm run
-- eligibility:local` asserts the rules they enforce still bite.

-- ---------------------------------------------------------------------------
-- Two older functions in the same position, pinned
-- ---------------------------------------------------------------------------
--
-- Found while measuring the above, by asking Postgres which `language sql`
-- functions in `public` carry neither `security definer` nor a `SET` clause:
--
--   disclosed_religion              revoked from authenticated
--   phone_is_verified               revoked from authenticated
--   genders_are_compatible          granted to authenticated -- not a boundary
--   normalise_for_screening         granted to authenticated -- not a boundary
--
-- The first two are declared as boundaries and were inlinable, so their revoke
-- would not have survived the service role calling them through PostgREST.
--
-- ❗ NEITHER WAS EVER ACTUALLY REACHABLE, and saying so is the honest version:
-- the bypass needs the service role to execute that exact RPC on the pool, and
-- nothing calls either of them as an RPC -- they are only ever called from
-- inside other functions. And both are pure functions of arguments the caller
-- already holds, so reaching them would have disclosed nothing. What was wrong
-- was that the boundary was softer than it read.
--
-- `alter function` rather than `create or replace`: the bodies are not being
-- changed, and `alter` cannot accidentally alter one. Both are already pinned
-- to `public` by every caller's own `set search_path`, so this changes no
-- resolution and no behaviour -- it only makes them un-inlinable.

alter function public.disclosed_religion(public.religion)
  set search_path = public;

alter function public.phone_is_verified(timestamptz, text)
  set search_path = public;
