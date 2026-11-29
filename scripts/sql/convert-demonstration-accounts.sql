-- Convert the five fabricated profiles into demonstration accounts.
--
-- ❗ PRODUCTION DATA. Run only with the owner's explicit approval, and only
-- after `20261126110100_demonstration_isolation.sql` has been applied.
--
-- Run with psql and ON_ERROR_STOP=1. Every precondition is checked inside the
-- transaction and every failure is a `raise exception`, so the transaction
-- aborts ITSELF -- the COMMIT on the last line of an aborted transaction
-- performs a ROLLBACK. Nothing here depends on an operator reading a row count,
-- which is the one thing a runbook must never rely on at the end of a long day.
--
-- Each refusal below was proved by breaking it: see the preflight section of
-- `artifacts/ERAYA-LAUNCH-STAGE5B3A-DEMONSTRATION-ISOLATION-REPORT.md` and
-- `docs/19-demonstration-isolation.md`.
--
-- ❗ The `for update` in step 1 is LOAD-BEARING, not belt-and-braces. The three
-- write guards re-check through `accounts_may_meet_now`, which takes
-- `for key share` on these rows; KEY SHARE conflicts with FOR UPDATE and with
-- nothing weaker. A conversion run as a bare UPDATE takes only
-- FOR NO KEY UPDATE, the guards would never wait, and a member's in-flight
-- interest or message would commit across the boundary.

begin;

-- Do not sit on a lock that real members are queued behind. If the five rows
-- cannot be taken within five seconds, abort and try again at a quieter time.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
declare
  -- The five, recorded in the Stage 5B.3A inventory. Provenance selects the
  -- targets; this list is the independent cross-check that the provenance
  -- query found exactly the accounts that were reviewed, and nothing else.
  expected uuid[] := array[
    '31904f6e-5171-4c7d-9dcc-3365198fd92a',  -- Sampa
    '73e713d6-8ab8-4116-99a5-74ad04d3ed5f',  -- Moumita
    'f633d7be-760d-4894-b684-4c0b5ba1609c',  -- Swarnalata
    '6d9fd80c-05f0-4478-9e45-4755cb3e5898',  -- Neha
    '7f51effd-3265-4ef7-824c-b10efa2be189'   -- Jemima
  ]::uuid[];
  expected_sorted uuid[];
  by_provenance   uuid[];
  not_member      integer;
  converted       integer;
  demo_total      integer;
  demo_set        uuid[];
  -- History that must be identical on both sides of this transaction.
  before_interests  bigint; after_interests  bigint;
  before_connections bigint; after_connections bigint;
  before_messages   bigint; after_messages   bigint;
  before_photos     bigint; after_photos     bigint;
  before_payments   bigint; after_payments   bigint;
  before_subs       bigint; after_subs       bigint;
  before_profiles   bigint; after_profiles   bigint;
begin
  select array_agg(x order by x) into expected_sorted from unnest(expected) x;

  -- ---------------------------------------------------------------------
  -- 1. Take the rows first. A locking read, so the set cannot change under
  --    the checks below, and so a member's in-flight interest, connection or
  --    message serialises against this transaction rather than racing it.
  --    `accounts_may_meet_now` takes FOR KEY SHARE on these same rows, and
  --    KEY SHARE conflicts with FOR UPDATE -- which is why this must be
  --    FOR UPDATE and not a bare UPDATE.
  -- ---------------------------------------------------------------------
  perform 1
    from public.profiles p
    join auth.users u on u.id = p.id
   where u.email like '%@seed.eraya.invalid'
     for update;

  -- ---------------------------------------------------------------------
  -- 2. Provenance, read independently of the list above.
  -- ---------------------------------------------------------------------
  select array_agg(p.id order by p.id) into by_provenance
    from public.profiles p
    join auth.users u on u.id = p.id
   where u.email like '%@seed.eraya.invalid';

  if by_provenance is null then
    raise exception
      'ABORT: no account holds an @seed.eraya.invalid address. Nothing to convert.';
  end if;

  if array_length(by_provenance, 1) <> 5 then
    raise exception
      'ABORT: provenance names % account(s), expected exactly 5. Set: %',
      array_length(by_provenance, 1), by_provenance;
  end if;

  if by_provenance <> expected_sorted then
    raise exception
      'ABORT: the provenance set is not the five reviewed accounts. found: % expected: %',
      by_provenance, expected_sorted;
  end if;

  -- ---------------------------------------------------------------------
  -- 3. They must all still be ordinary members. If any is already
  --    'demonstration' this has been run before, and a partial second run is
  --    exactly the state nobody wants to reason about afterwards.
  -- ---------------------------------------------------------------------
  select count(*) into not_member
    from public.profiles p
   where p.id = any (expected) and p.account_kind <> 'member';

  if not_member > 0 then
    raise exception
      'ABORT: % of the five are not account_kind = member already. Refusing a partial re-run.',
      not_member;
  end if;

  -- ---------------------------------------------------------------------
  -- 4. Capture the history this must not touch.
  -- ---------------------------------------------------------------------
  select count(*) into before_interests   from public.member_interests;
  select count(*) into before_connections from public.connections;
  select count(*) into before_messages    from public.messages;
  select count(*) into before_photos      from public.profile_photos;
  select count(*) into before_payments    from public.payments;
  select count(*) into before_subs        from public.subscriptions;
  select count(*) into before_profiles    from public.profiles;

  -- ---------------------------------------------------------------------
  -- 5. Convert. Selected by provenance AND constrained to the reviewed list,
  --    so neither alone can widen the blast radius.
  -- ---------------------------------------------------------------------
  update public.profiles p
     set account_kind = 'demonstration'
   where p.id = any (expected)
     and p.id in (
       select u.id from auth.users u where u.email like '%@seed.eraya.invalid'
     )
     and p.account_kind = 'member';

  get diagnostics converted = row_count;

  if converted <> 5 then
    raise exception 'ABORT: the update changed % row(s), expected exactly 5.', converted;
  end if;

  -- ---------------------------------------------------------------------
  -- 6. Verify the resulting state before committing.
  -- ---------------------------------------------------------------------
  select count(*), array_agg(p.id order by p.id) into demo_total, demo_set
    from public.profiles p where p.account_kind = 'demonstration';

  if demo_total <> 5 or demo_set <> expected_sorted then
    raise exception
      'ABORT: after the update % profile(s) are demonstration accounts. Set: %',
      demo_total, demo_set;
  end if;

  select count(*) into after_interests   from public.member_interests;
  select count(*) into after_connections from public.connections;
  select count(*) into after_messages    from public.messages;
  select count(*) into after_photos      from public.profile_photos;
  select count(*) into after_payments    from public.payments;
  select count(*) into after_subs        from public.subscriptions;
  select count(*) into after_profiles    from public.profiles;

  if (before_interests, before_connections, before_messages, before_photos,
      before_payments, before_subs, before_profiles)
     is distinct from
     (after_interests, after_connections, after_messages, after_photos,
      after_payments, after_subs, after_profiles) then
    raise exception
      'ABORT: a history count moved. interests %->%, connections %->%, messages %->%, photos %->%, payments %->%, subscriptions %->%, profiles %->%',
      before_interests, after_interests, before_connections, after_connections,
      before_messages, after_messages, before_photos, after_photos,
      before_payments, after_payments, before_subs, after_subs,
      before_profiles, after_profiles;
  end if;

  raise notice 'OK: 5 accounts converted; % interests, % connections, % messages, % photographs, % payments, % subscriptions all unchanged.',
    after_interests, after_connections, after_messages, after_photos,
    after_payments, after_subs;
end;
$$;

commit;
