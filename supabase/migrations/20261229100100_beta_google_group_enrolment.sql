-- ---------------------------------------------------------------------------
-- Self-service enrolment through a Google Group
-- ---------------------------------------------------------------------------
--
-- Google Play's closed tracks accept a tester list in two shapes: a list of
-- individual email addresses, which somebody has to paste in, or a Google
-- Group, which people join themselves. The Console for `app.eraya.mobile` has
-- been switched to the group, so the step that used to require an
-- administrator -- export a CSV, paste it into the Console, come back and tick
-- "invited" -- no longer exists for this campaign.
--
-- This migration teaches the schema that enrolment has two shapes, adds the
-- one new thing a participant can tell us, and makes the open-blocker check
-- know about it.
--
-- ---------------------------------------------------------------------------
-- ❗ Why a mode column and not simply "a group URL is set"
-- ---------------------------------------------------------------------------
-- Inferring the mode from `group_url is not null` reads well and is wrong in
-- the direction that matters: an operator who clears the URL by accident
-- would silently convert a running group campaign back to a manual one, and
-- the first evidence would be a participant seeing "wait for your invitation"
-- on day three of a programme that never invites anybody. The mode is a
-- decision about how a campaign is run, so it is stored as one, and
-- `beta_open_blockers` refuses to open a group campaign that has no group.
--
-- ---------------------------------------------------------------------------
-- Promise 7 of the brief: nothing historical changes
-- ---------------------------------------------------------------------------
-- `enrolment_mode` defaults to `email_list`, which is exactly what every
-- campaign written before today was. `invited_at`, `invited_by`,
-- `admin_beta_mark_invited` and `admin_beta_play_emails` are all untouched and
-- all still work: a past campaign reads back exactly as it did, and the
-- invitation columns on a group campaign simply stay null.
--
-- ---------------------------------------------------------------------------
-- ❗ What this does NOT do, and cannot
-- ---------------------------------------------------------------------------
-- It does not verify that anybody joined the group. There is no Google Groups
-- API here, there is not going to be a paid one, and the Play Console still
-- reports only HOW MANY testers are opted in and never WHICH -- the finding
-- the whole of promise 3 is built around. So `group_join_self_reported_at`
-- joins `enrolment_self_reported_at` and `install_self_reported_at` under
-- `self_reported`, where the participant's word is kept as the participant's
-- word, and nothing in this file moves a self-report into the
-- `administrator` object where observed fact lives.
--
-- Self-service makes the journey shorter. It does not make Eraya better
-- informed, and the dashboard goes on saying so.

-- ---------------------------------------------------------------------------
-- 1. The campaign learns how it enrols people
-- ---------------------------------------------------------------------------

alter table public.beta_campaigns
  add column if not exists enrolment_mode text not null default 'email_list'
    check (enrolment_mode in ('email_list', 'google_group'));

/*
 * Where somebody joins the group that Google Play reads its tester list from.
 *
 * Constrained to a real Google Groups address rather than merely to https.
 * The two Play URLs take any https URL because the Console hands them over
 * verbatim and the shapes have changed before; this one is pasted from a
 * browser bar and a typo here is a campaign whose only door leads nowhere.
 *
 * ❗ Checked with `~` and a literal prefix, not with a general URL pattern.
 * `groups.google.com` is the only host that serves a Google Group, so a check
 * that accepted anything else would be documentation rather than a check.
 */
alter table public.beta_campaigns
  add column if not exists group_url text
    check (group_url is null or group_url ~ '^https://groups\.google\.com/');

comment on column public.beta_campaigns.enrolment_mode is
  'How testers reach Google Play''s tester list. email_list: an administrator pastes addresses into the Console (the original behaviour, and the default, so every historical campaign is unchanged). google_group: participants join a Google Group themselves and the Console reads it.';

comment on column public.beta_campaigns.group_url is
  'The Google Group a participant joins to be on the Play tester list. Required before a google_group campaign may open -- see beta_open_blockers. Withheld from anonymous callers for the same reason as the Play URLs: it is the door to a closed test.';

/* -------------------------------------------------------------------------
 * ❗ The grant, and why `group_url` is not in it
 * ----------------------------------------------------------------------
 * `grant select` on `beta_campaigns` is column-by-column, and the original
 * migration learned that the hard way: a function that withheld
 * `play_optin_url` looked correct while PostgREST handed the column to any
 * anonymous caller through `/rest/v1/beta_campaigns?select=play_optin_url`.
 *
 * `group_url` is exactly that kind of column. Anybody holding it can join the
 * group, and joining the group is what puts an address on Google's tester
 * list -- so publishing it opens the closed test to the public. It stays
 * behind the grant and reaches a registered participant only through
 * `beta_my_status`.
 *
 * `enrolment_mode` is granted. It is not a secret, it is a sentence about how
 * the programme works, and the recruiting page needs it to describe the
 * journey correctly to somebody deciding whether to register.
 * ---------------------------------------------------------------------- */
grant select (enrolment_mode) on public.beta_campaigns to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. The participant learns one new thing they can tell us
-- ---------------------------------------------------------------------------

/*
 * "I joined the group."
 *
 * Their word, stored as their word, in the same shape and with the same
 * weight as the two self-reports beside it. Eraya cannot see the group's
 * membership and does not pretend to.
 *
 * Null on every existing row and on every `email_list` registration, which is
 * correct rather than missing: on a manual campaign there is no group to
 * join, and the dashboard does not render the step.
 */
alter table public.beta_participants
  add column if not exists group_join_self_reported_at timestamptz;

comment on column public.beta_participants.group_join_self_reported_at is
  'The participant says they joined the campaign''s Google Group. ❗A self-report, never verified: there is no Google Groups API here and the Play Console reports only an aggregate opted-in count, never which testers. Null on email_list campaigns, where there is no group.';

/*
 * A participant reads their own new column, exactly as they read the rest of
 * their own row. Added to the existing narrow grant rather than replacing it,
 * because `admin_note` is deliberately absent from that list and a rewritten
 * grant is how it would come back.
 */
grant select (group_join_self_reported_at)
  on public.beta_participants to authenticated;

-- ---------------------------------------------------------------------------
-- 3. The recruiting page needs to know which journey it is describing
-- ---------------------------------------------------------------------------
--
-- ❗ `drop` before `create`, not `create or replace`.
--
-- This function `returns table (...)`, and adding a column to that list
-- changes its return type. `create or replace function` cannot change a
-- return type: it fails ON APPLY with 42P13, which on this project means it
-- fails against production having passed every local check that did not
-- actually run it. The repository has been bitten by precisely this.
--
-- Dropping is safe here because nothing holds a dependency on it -- it is
-- called by name from the web layer and from no other function.

drop function if exists public.beta_public_campaign();

create function public.beta_public_campaign()
returns table (
  id uuid,
  slug text,
  name text,
  description text,
  status text,
  phase text,
  registration_opens_at timestamptz,
  registration_closes_at timestamptz,
  testing_start_deadline timestamptz,
  final_feedback_deadline timestamptz,
  min_testing_days integer,
  min_interim_feedback_days integer,
  final_feedback_required boolean,
  reward_months integer,
  participant_limit integer,
  spaces_left integer,
  terms_version text,
  /* New. Not the URL -- see the grant note above -- only which of the two
     journeys this campaign runs, so the page can list the right steps. */
  enrolment_mode text
)
language sql
stable
security definer
set search_path = public
as $fn$
  select
    c.id,
    c.slug,
    c.name,
    c.description,
    c.status,
    public.beta_phase(c.status, c.registration_opens_at, c.registration_closes_at),
    c.registration_opens_at,
    c.registration_closes_at,
    c.testing_start_deadline,
    c.final_feedback_deadline,
    c.min_testing_days,
    c.min_interim_feedback_days,
    c.final_feedback_required,
    c.reward_months,
    c.participant_limit,
    /* Only meaningful when there is a limit. Null is unlimited, and a page
       that rendered "unlimited spaces left" would be noise. */
    case
      when c.participant_limit is null then null
      else greatest(
        0,
        c.participant_limit - (
          select count(*)::integer from public.beta_participants p
           where p.campaign_id = c.id and p.withdrawn_at is null
        )
      )
    end,
    c.terms_version,
    c.enrolment_mode
  from public.beta_campaigns c
  where c.is_current
    and c.status <> 'draft';
$fn$;

comment on function public.beta_public_campaign() is
  'The current campaign as a stranger may see it. Never returns a draft, and never returns the Play URLs, the group URL or the operator note.';

/* Re-stated because the drop above took the old grants with it. `revoke from
   public` then `grant to anon, authenticated` is the shape the original used
   and the shape `security-probe` checks for: `create function` grants EXECUTE
   to PUBLIC, and revoking from `anon` alone does nothing because `anon`
   inherits it. */
revoke execute on function public.beta_public_campaign() from public;
grant execute on function public.beta_public_campaign() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. The participant's own view carries the group URL and the new self-report
-- ---------------------------------------------------------------------------

create or replace function public.beta_my_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $fn$
declare
  me uuid := (select auth.uid());
  c public.beta_campaigns%rowtype;
  pt_id uuid;
begin
  if me is null then
    return null;
  end if;

  select * into c from public.beta_campaigns where is_current;
  if not found then
    return jsonb_build_object('campaign', null, 'participant', null);
  end if;

  select p.id into pt_id
    from public.beta_participants p
   where p.campaign_id = c.id and p.profile_id = me;

  return jsonb_build_object(
    'campaign', jsonb_build_object(
      'id', c.id,
      'slug', c.slug,
      'name', c.name,
      'status', c.status,
      'phase', public.beta_phase(c.status, c.registration_opens_at, c.registration_closes_at),
      'registration_opens_at', c.registration_opens_at,
      'registration_closes_at', c.registration_closes_at,
      'testing_start_deadline', c.testing_start_deadline,
      'final_feedback_deadline', c.final_feedback_deadline,
      'reward_months', c.reward_months,
      'terms_version', c.terms_version,
      /* Public, so it is disclosed to a signed-in visitor who has not
         registered, exactly as `beta_public_campaign` discloses it. */
      'enrolment_mode', c.enrolment_mode,
      /* Only for somebody who has registered. A signed-in visitor who has not
         gets nulls, exactly as an anonymous one does. `group_url` joins the
         two Play URLs here for the same reason: it is the door to a closed
         test, not a public address. */
      'play_optin_url',   case when pt_id is null then null else c.play_optin_url end,
      'play_install_url', case when pt_id is null then null else c.play_install_url end,
      'group_url',        case when pt_id is null then null else c.group_url end,
      'instructions_note', case when pt_id is null then null else c.instructions_note end
    ),
    'participant', case
      when pt_id is null then null
      else public.beta_participant_state(pt_id)
    end
  );
end;
$fn$;

comment on function public.beta_my_status() is
  'Everything the caller''s beta dashboard needs, in one round trip. Discloses the Play URLs, the group URL and the operator note only to a registered participant.';

revoke execute on function public.beta_my_status() from public, anon, authenticated;
grant execute on function public.beta_my_status() to authenticated;

-- ---------------------------------------------------------------------------
-- 5. `group_joined` becomes a step a participant can report
-- ---------------------------------------------------------------------------
--
-- The third self-report, and the only one of the three that is genuinely new
-- work for the person: on a manual campaign they waited, and waiting is not a
-- step anybody performs.
--
-- ❗ It is NOT a precondition for the two steps after it. A participant who
-- joined the group days ago on a different device, or who was already in the
-- group from an earlier campaign, can report opting in without this row ever
-- being written -- and refusing them would be the server inventing a fact
-- about Google's membership list that it cannot see. The order is advice on a
-- page, not an invariant in a table.

create or replace function public.beta_report_step(p_step text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  me uuid := (select auth.uid());
  pt public.beta_participants%rowtype;
  today_ist date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if me is null then
    raise exception 'beta_not_signed_in';
  end if;
  if p_step not in ('group_joined', 'enrolled', 'installed') then
    raise exception 'beta_unknown_step';
  end if;

  select p.* into pt from public.beta_participants p
    join public.beta_campaigns c on c.id = p.campaign_id
   where p.profile_id = me and c.is_current
   for update of p;

  if not found then
    raise exception 'beta_not_registered';
  end if;
  if pt.withdrawn_at is not null then
    raise exception 'beta_withdrawn';
  end if;

  if p_step = 'group_joined' then
    /*
     * `coalesce`, like the other two: the first report is the one that
     * counts. A participant who leaves and rejoins the group has not undone
     * the day they first joined it, and nothing downstream reads this as a
     * current membership -- because it is not one, and cannot be.
     */
    update public.beta_participants
       set group_join_self_reported_at = coalesce(group_join_self_reported_at, now())
     where id = pt.id;
  elsif p_step = 'enrolled' then
    update public.beta_participants
       set enrolment_self_reported_at = coalesce(enrolment_self_reported_at, now())
     where id = pt.id;
  else
    /*
     * Installing is what starts the clock, and only the first report does.
     *
     * `coalesce` rather than an overwrite, because a participant who taps the
     * button again a week later must not restart their own fourteen days --
     * which is the shape of mistake that is invisible until somebody is told
     * on day twenty that they have five days to go.
     */
    update public.beta_participants
       set install_self_reported_at = coalesce(install_self_reported_at, now()),
           testing_started_on  = coalesce(testing_started_on, today_ist),
           testing_start_source = coalesce(testing_start_source, 'self_reported')
     where id = pt.id;
  end if;

  return public.beta_participant_state(pt.id);
end;
$fn$;

comment on function public.beta_report_step(text) is
  'Records that the caller says they joined the group, opted in, or installed. Their word, stored as their word. The install report starts the testing clock, once.';

revoke execute on function public.beta_report_step(text) from public, anon, authenticated;
grant execute on function public.beta_report_step(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. The participant's state reports the group step beside the other two
-- ---------------------------------------------------------------------------
--
-- Only two things change in this function and both are additive: a
-- `group_joined_at` key inside `self_reported`, and `enrolment_mode` on the
-- state so that one screen cannot render the group journey while another
-- renders the manual one.
--
-- ❗ `ready_for_review` is deliberately NOT changed. It already does not gate
-- on `invited_at` -- the original migration reasoned that an administrator
-- who forgot to tick a box must not be able to withhold a reward from
-- somebody who did everything asked of them -- and adding the group join as a
-- gate would reintroduce exactly that failure with a different actor. What
-- earns the reward is unchanged: installed, tested, interim feedback, final
-- write-up. Promise: "preserve existing feedback and reward eligibility
-- requirements".

create or replace function public.beta_participant_state(p_participant uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $fn$
declare
  pt public.beta_participants%rowtype;
  camp public.beta_campaigns%rowtype;
  terms jsonb;
  today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  interim_days integer;
  final_at timestamptz;
  days_tested integer;
  testing_done boolean;
  interim_done boolean;
  final_done boolean;
  observed jsonb;
  reward_row public.beta_rewards%rowtype;
  ready boolean;
  account_age_hours numeric;
  account_origin text;
begin
  select * into pt from public.beta_participants where id = p_participant;
  if not found then
    return null;
  end if;

  select * into camp from public.beta_campaigns where id = pt.campaign_id;

  terms := public.beta_agreed_terms(p_participant);

  select count(distinct f.submitted_on)::integer
    into interim_days
    from public.beta_feedback f
   where f.participant_id = p_participant and f.kind = 'interim';

  select f.submitted_at into final_at
    from public.beta_feedback f
   where f.participant_id = p_participant and f.kind = 'final'
   limit 1;

  /*
   * ❗ FULL DAYS ELAPSED since the recorded commencement, not calendar days
   * touched.
   *
   * The first version counted inclusively -- start on the 1st, and the 14th
   * was "day 14" -- which let somebody file their final write-up after
   * thirteen days and a few hours. Google's own requirement is phrased as
   * fourteen days opted in, and a programme that asks for fourteen and
   * accepts thirteen has made its own stated requirement decorative.
   *
   * So this is a plain subtraction: start on the 1st, and the 14th full day
   * has elapsed on the 15th. `beta_submit_feedback` reads the SAME value
   * through `testing.complete`, so the form cannot open before the floor the
   * reward is judged against.
   */
  days_tested := case
    when pt.testing_started_on is null then 0
    else greatest(0, today_ist - pt.testing_started_on)
  end;

  testing_done := pt.testing_started_on is not null
                  and days_tested >= (terms ->> 'min_testing_days')::integer;
  interim_done := interim_days >= (terms ->> 'min_interim_days')::integer;
  final_done   := (final_at is not null)
                  or not (terms ->> 'final_feedback_required')::boolean;

  /*
   * Bounded at both ends: nothing before the clock started, nothing after
   * this participant's own final deadline. A member who has been using Eraya
   * for months contributes zero until they report an install.
   */
  observed := public.beta_observed_activity(
    pt.profile_id,
    pt.testing_started_on,
    (terms ->> 'final_deadline')::timestamptz
  );

  /*
   * Did they already have an Eraya account, or did the campaign bring them?
   *
   * One input -- `account_created_at`, snapshot from `profiles.created_at`
   * at registration -- and three rules, stated here and nowhere else:
   *
   *   existing               the account predates the campaign's registration
   *                          window opening. They were already a member when
   *                          the campaign went out.
   *   joined_to_register     created within 24 hours before they registered,
   *                          and after the window opened. The campaign is why
   *                          they are on Eraya at all.
   *   joined_during_campaign created after the window opened but more than a
   *                          day before registering. They arrived while the
   *                          campaign was running and joined it later, which
   *                          is neither of the above and should not be filed
   *                          as either.
   *
   * ❗ This is a classification OF THE REGISTRATION, not a property of the
   * member. Nothing is written to `profiles`, and the programme's own terms
   * already say that being an existing member earns nothing.
   */
  account_age_hours := extract(epoch from (pt.registered_at - pt.account_created_at)) / 3600.0;
  account_origin := case
    when camp.id is null then 'unknown'
    when pt.account_created_at < camp.registration_opens_at then 'existing'
    when account_age_hours <= 24 then 'joined_to_register'
    else 'joined_during_campaign'
  end;

  select * into reward_row from public.beta_rewards where participant_id = p_participant;

  /*
   * Everything a participant can do, done.
   *
   * Being invited is deliberately NOT one of the gates. It is a prerequisite
   * in practice -- nobody can opt in to a track they were not added to -- but
   * making it a gate would mean an administrator who forgot to tick a box
   * could withhold a reward from somebody who did every single thing asked of
   * them. The install report is the step that can only happen downstream of a
   * real invitation, so it carries that weight honestly.
   *
   * ❗ The group join is not a gate either, for the same reason pointed the
   * other way: it is a claim Eraya cannot check, so gating a reward on it
   * would make the reward turn on an unverifiable self-report. What earns it
   * is unchanged by self-service enrolment -- installed, tested, interim
   * feedback, final write-up.
   */
  ready := pt.withdrawn_at is null
           and pt.install_self_reported_at is not null
           and testing_done
           and interim_done
           and final_done;

  return jsonb_build_object(
    'participant_id', pt.id,
    'campaign_id',    pt.campaign_id,
    'registered_at',  pt.registered_at,
    'play_email',     pt.play_email,
    'withdrawn_at',   pt.withdrawn_at,
    'withdrawn_source', pt.withdrawn_source,
    'terms',          terms,
    'accepted_terms_version', pt.accepted_terms_version,

    /* Which enrolment journey this participant is on, read from their own
       campaign so the dashboard and the admin screen cannot disagree about
       it. `coalesce` because a participant whose campaign row has somehow
       gone is better served by the manual journey, which tells them to wait
       for a person, than by a group journey with no group behind it. */
    'enrolment_mode', coalesce(camp.enrolment_mode, 'email_list'),

    /* Where they came from, and whether the campaign brought them. */
    'recruitment', jsonb_build_object(
      'source',             pt.recruitment_source,
      'account_created_at', pt.account_created_at,
      'account_origin',     account_origin,
      'prior_account',      account_origin = 'existing'
    ),

    /*
     * Promise 3: FIVE kinds of knowledge about Google Play, kept apart.
     *
     *   group_joined_at       the participant says they joined the campaign's
     *                         Google Group. ❗Unverifiable here, exactly like
     *                         the two below it.
     *   invited_at            an administrator added this address to the
     *                         Play tester list. An act, not a state, and no
     *                         evidence whatever that the person opted in.
     *                         Always null on a google_group campaign, where
     *                         nobody is added by hand.
     *   enrolled_at           the participant says they opted in.
     *   installed_at          the participant says they installed it.
     *   evidence_reviewed_at  an administrator looked at evidence the
     *                         participant supplied and judged it good.
     *   observed              Eraya saw the app open. Use, not opt-in, and
     *                         not proof the build came from Play.
     *
     * The Play Console contributes none of these per person -- it reports an
     * aggregate opted-in count and nothing addressable. That number lives on
     * the campaign and is never divided across these rows.
     */
    'self_reported', jsonb_build_object(
      /* New. ❗Eraya cannot see a Google Group's membership and there is no
         API here that could, so this sits with the other two claims rather
         than anywhere near `administrator`. */
      'group_joined_at', pt.group_join_self_reported_at,
      'enrolled_at',  pt.enrolment_self_reported_at,
      'installed_at', pt.install_self_reported_at
    ),
    'administrator', jsonb_build_object(
      'invited_at',           pt.invited_at,
      'evidence_reviewed_at', pt.evidence_reviewed_at
    ),
    'observed', observed,

    'testing', jsonb_build_object(
      'started_on',   pt.testing_started_on,
      'start_source', pt.testing_start_source,
      'days_done',    days_tested,
      'days_needed',  (terms ->> 'min_testing_days')::integer,
      'complete',     testing_done
    ),
    'feedback', jsonb_build_object(
      'interim_days',   interim_days,
      'interim_needed', (terms ->> 'min_interim_days')::integer,
      'interim_complete', interim_done,
      'final_required', (terms ->> 'final_feedback_required')::boolean,
      'final_at',       final_at,
      'final_complete', final_done,
      /* Final feedback opens only once the full testing period has ELAPSED.
         `testing_done` is fourteen full days from the recorded start, and
         `beta_submit_feedback` reads this same value -- so a form that opens
         and a submission that is accepted cannot disagree. */
      'final_open',     testing_done and final_at is null
                        and now() <= (terms ->> 'final_deadline')::timestamptz,
      'deadline',       (terms ->> 'final_deadline')::timestamptz,
      'past_deadline',  now() > (terms ->> 'final_deadline')::timestamptz
    ),

    'ready_for_review', ready,
    'reward', case
      when reward_row.id is null then
        jsonb_build_object('status', case when ready then 'awaiting_review' else 'not_yet' end,
                           'months', (terms ->> 'reward_months')::integer)
      else
        jsonb_build_object('status', reward_row.status,
                           'months', reward_row.months,
                           'decided_at', reward_row.decided_at,
                           'note', reward_row.decision_note,
                           'activated_at', reward_row.activated_at)
    end
  );
end;
$fn$;

comment on function public.beta_participant_state(uuid) is
  'Everything known about one participant''s progress, with the source of each fact kept separate. Used by both the participant dashboard and the admin review screen so the two cannot disagree.';

revoke execute on function public.beta_participant_state(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7. A group campaign cannot open without a group
-- ---------------------------------------------------------------------------
--
-- The fifth blocker, and the same kind as the two Play URLs: a campaign that
-- asks somebody to join a group and cannot tell them which one has asked them
-- to do something it has not explained.
--
-- It is conditional on the mode rather than unconditional, because an
-- `email_list` campaign has no group and never will, and a blocker that fired
-- on one would make every historical campaign unopenable.

create or replace function public.beta_open_blockers(p_campaign uuid)
returns text[]
language sql
stable
security definer
set search_path = public
as $fn$
  select coalesce(
    array_remove(array[
      case when c.play_optin_url is null then 'play_optin_url' end,
      case when c.play_install_url is null then 'play_install_url' end,
      /* A group campaign with no group. Checked against the column rather
         than against the mode alone, so pasting a blank clears the URL AND
         re-raises the blocker rather than quietly leaving a dead journey. */
      case when c.enrolment_mode = 'google_group' and c.group_url is null
           then 'group_url' end,
      case
        when ((c.testing_start_deadline at time zone 'Asia/Kolkata')::date
              + c.min_testing_days)
             > (c.final_feedback_deadline at time zone 'Asia/Kolkata')::date
        then 'testing_window_too_short'
      end,
      case when c.registration_closes_at <= now() then 'registration_window_passed' end
    ], null),
    array[]::text[]
  )
  from public.beta_campaigns c
  where c.id = p_campaign;
$fn$;

comment on function public.beta_open_blockers(uuid) is
  'Everything that must be settled before registration may open: both Play URLs, a Google Group for a google_group campaign, a testing window a last-day registrant can actually finish, and a window that has not already passed.';

revoke execute on function public.beta_open_blockers(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 8. The administration screen can set both new fields
-- ---------------------------------------------------------------------------
--
-- Same patch shape as every other field: key presence decides, a JSON null
-- clears a nullable column, an absent key leaves it alone.
--
-- ❗ `enrolment_mode` is validated here as well as by the check constraint.
-- The constraint would refuse a bad value with `23514`, which reaches the
-- operator as an unreadable Postgres error; this raises a named one the
-- screen already knows how to render.

create or replace function public.admin_beta_update_campaign(p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  me uuid := (select auth.uid());
  c_id uuid;
  new_mode text;
begin
  if not public.is_moderator() then
    raise exception 'not_authorised';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'beta_patch_not_an_object';
  end if;

  select id into c_id from public.beta_campaigns where is_current;
  if c_id is null then
    raise exception 'beta_no_campaign';
  end if;

  if p_patch ? 'enrolment_mode' then
    new_mode := btrim(coalesce(p_patch ->> 'enrolment_mode', ''));
    if new_mode not in ('email_list', 'google_group') then
      raise exception 'beta_unknown_enrolment_mode';
    end if;
  end if;

  update public.beta_campaigns c set
    name = case when p_patch ? 'name'
                then btrim(p_patch ->> 'name') else c.name end,
    description = case when p_patch ? 'description'
                then coalesce(btrim(p_patch ->> 'description'), '') else c.description end,
    registration_opens_at = case when p_patch ? 'registration_opens_at'
                then (p_patch ->> 'registration_opens_at')::timestamptz else c.registration_opens_at end,
    registration_closes_at = case when p_patch ? 'registration_closes_at'
                then (p_patch ->> 'registration_closes_at')::timestamptz else c.registration_closes_at end,
    testing_start_deadline = case when p_patch ? 'testing_start_deadline'
                then (p_patch ->> 'testing_start_deadline')::timestamptz else c.testing_start_deadline end,
    final_feedback_deadline = case when p_patch ? 'final_feedback_deadline'
                then (p_patch ->> 'final_feedback_deadline')::timestamptz else c.final_feedback_deadline end,
    min_testing_days = case when p_patch ? 'min_testing_days'
                then (p_patch ->> 'min_testing_days')::integer else c.min_testing_days end,
    min_interim_feedback_days = case when p_patch ? 'min_interim_feedback_days'
                then (p_patch ->> 'min_interim_feedback_days')::integer else c.min_interim_feedback_days end,
    final_feedback_required = case when p_patch ? 'final_feedback_required'
                then (p_patch ->> 'final_feedback_required')::boolean else c.final_feedback_required end,
    reward_months = case when p_patch ? 'reward_months'
                then (p_patch ->> 'reward_months')::integer else c.reward_months end,
    participant_limit = case when p_patch ? 'participant_limit'
                then (p_patch ->> 'participant_limit')::integer else c.participant_limit end,
    play_optin_url = case when p_patch ? 'play_optin_url'
                then nullif(btrim(coalesce(p_patch ->> 'play_optin_url', '')), '') else c.play_optin_url end,
    play_install_url = case when p_patch ? 'play_install_url'
                then nullif(btrim(coalesce(p_patch ->> 'play_install_url', '')), '') else c.play_install_url end,
    enrolment_mode = case when p_patch ? 'enrolment_mode'
                then new_mode else c.enrolment_mode end,
    group_url = case when p_patch ? 'group_url'
                then nullif(btrim(coalesce(p_patch ->> 'group_url', '')), '') else c.group_url end,
    instructions_note = case when p_patch ? 'instructions_note'
                then nullif(btrim(coalesce(p_patch ->> 'instructions_note', '')), '') else c.instructions_note end,
    terms_version = case when p_patch ? 'terms_version'
                then btrim(p_patch ->> 'terms_version') else c.terms_version end
  where c.id = c_id;

  insert into public.beta_events (campaign_id, event, actor, note)
  values (c_id, 'campaign_updated', me, left(p_patch::text, 2000));

  return (select to_jsonb(c) from public.beta_campaigns c where c.id = c_id);
end;
$fn$;

comment on function public.admin_beta_update_campaign(jsonb) is
  'Applies a JSON patch to the current campaign. Key presence decides: a JSON null clears a nullable field, an absent key leaves it alone.';

revoke execute on function public.admin_beta_update_campaign(jsonb) from public, anon, authenticated;
grant execute on function public.admin_beta_update_campaign(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. The overview counts the group step, and says which journey it is counting
-- ---------------------------------------------------------------------------
--
-- `awaiting_invitation` and `invited` are KEPT. They are meaningless on a
-- group campaign -- they will read 0 and 0 forever -- and they are the only
-- record of what happened on a campaign that ran the other way. The screen
-- decides which to show; the function goes on answering both.

create or replace function public.admin_beta_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $fn$
declare
  c public.beta_campaigns%rowtype;
  result jsonb;
begin
  if not public.is_moderator() then
    raise exception 'not_authorised';
  end if;

  select * into c from public.beta_campaigns where is_current;
  if not found then
    return jsonb_build_object('campaign', null);
  end if;

  with live as (
    select p.id, p.invited_at, p.evidence_reviewed_at, p.withdrawn_at,
           p.install_self_reported_at, p.enrolment_self_reported_at,
           /* New: the third self-report. */
           p.group_join_self_reported_at,
           p.recruitment_source,
           public.beta_participant_state(p.id) as state
      from public.beta_participants p
     where p.campaign_id = c.id
  )
  select jsonb_build_object(
    'registered',          count(*),
    'withdrawn',           count(*) filter (where withdrawn_at is not null),
    'awaiting_invitation', count(*) filter (where invited_at is null and withdrawn_at is null),
    'invited',             count(*) filter (where invited_at is not null),
    /* ❗ Self-reported, like the two below it. Eraya cannot see a Google
       Group's membership, so this counts claims and not members. */
    'reported_group_joined', count(*) filter (where group_join_self_reported_at is not null),
    'reported_enrolled',   count(*) filter (where enrolment_self_reported_at is not null),
    'reported_installed',  count(*) filter (where install_self_reported_at is not null),
    'evidence_reviewed',   count(*) filter (where evidence_reviewed_at is not null),
    /* Where they came from, and whether the campaign brought them to Eraya
       at all. Both read off the same rows the counts above do, so the
       breakdown and the totals cannot disagree. */
    'by_source', (
      select coalesce(jsonb_object_agg(s.recruitment_source, s.n), '{}'::jsonb)
        from (select l.recruitment_source, count(*) as n
                from live l group by l.recruitment_source) s
    ),
    'existing_accounts',  count(*) filter (
                            where (state -> 'recruitment' ->> 'account_origin') = 'existing'),
    'new_accounts',       count(*) filter (
                            where (state -> 'recruitment' ->> 'account_origin')
                                  in ('joined_to_register', 'joined_during_campaign')),
    /* "Currently testing" is a live state and not a stored one: the clock has
       started and the testing period has not yet been completed. */
    'testing_now',         count(*) filter (
                             where (state -> 'testing' ->> 'started_on') is not null
                               and not (state -> 'testing' ->> 'complete')::boolean
                               and withdrawn_at is null
                           ),
    'observed_active',     count(*) filter (where (state -> 'observed' ->> 'days')::integer > 0),
    'awaiting_review',     count(*) filter (
                             where (state ->> 'ready_for_review')::boolean
                               and (state -> 'reward' ->> 'status') = 'awaiting_review'
                           ),
    'approved',            count(*) filter (where (state -> 'reward' ->> 'status') in ('approved', 'activated')),
    'declined',            count(*) filter (where (state -> 'reward' ->> 'status') = 'declined')
  ) into result
  from live;

  return jsonb_build_object(
    'campaign', jsonb_build_object(
      'id', c.id,
      'slug', c.slug,
      'name', c.name,
      'description', c.description,
      'status', c.status,
      'phase', public.beta_phase(c.status, c.registration_opens_at, c.registration_closes_at),
      'registration_opens_at', c.registration_opens_at,
      'registration_closes_at', c.registration_closes_at,
      'testing_start_deadline', c.testing_start_deadline,
      'final_feedback_deadline', c.final_feedback_deadline,
      'min_testing_days', c.min_testing_days,
      'min_interim_feedback_days', c.min_interim_feedback_days,
      'final_feedback_required', c.final_feedback_required,
      'reward_months', c.reward_months,
      'participant_limit', c.participant_limit,
      'play_optin_url', c.play_optin_url,
      'play_install_url', c.play_install_url,
      /* New, and listed explicitly like every other column rather than swept
         in by `to_jsonb`. An administrator needs both to configure the
         campaign, and this function is already the only reader that is shown
         the columns withheld from everybody else. */
      'enrolment_mode', c.enrolment_mode,
      'group_url', c.group_url,
      'instructions_note', c.instructions_note,
      'terms_version', c.terms_version,
      /* The Play Console's own aggregate, and when it was read. Google asks
         for twelve opted in for fourteen days; this is the only figure that
         speaks to it, and it is a reading rather than a measurement. */
      'play_optin_count', c.play_optin_count,
      'play_optin_count_at', c.play_optin_count_at
    ),
    /* Everything standing between this campaign and an open registration.
       Empty means the Open button is safe to offer. */
    'open_blockers', to_jsonb(public.beta_open_blockers(c.id)),
    'counts', result,
    'feedback', (
      select jsonb_build_object(
        'total', count(*),
        'interim', count(*) filter (where f.kind = 'interim'),
        'final', count(*) filter (where f.kind = 'final'),
        'unanswered', count(*) filter (where f.admin_response is null),
        'with_screenshot', count(*) filter (where f.screenshot_path is not null)
      )
      from public.beta_feedback f
      join public.beta_participants p on p.id = f.participant_id
      where p.campaign_id = c.id
    ),
    /* Switched off, and the administration screen says so rather than
       offering an Activate button that would fail. */
    'activation_enabled', coalesce(
      (select (value #>> '{}')::boolean from public.ops_config
        where key = 'beta_rewards_activation_enabled'),
      false
    )
  );
end;
$fn$;

comment on function public.admin_beta_overview() is
  'Campaign configuration and live counts for the beta administration screen. Moderators only. Keeps the invitation counts for historical email_list campaigns and adds the group-join count for google_group ones.';

revoke execute on function public.admin_beta_overview() from public, anon, authenticated;
grant execute on function public.admin_beta_overview() to authenticated;

-- ---------------------------------------------------------------------------
-- 10. This campaign runs on the group
-- ---------------------------------------------------------------------------
--
-- Addressed by slug, conditionally, so this migration is safe to apply to a
-- database where `closed-beta-2` was never seeded or has since been replaced.
--
-- ❗ It sets the mode and the URL and NOTHING else. `status` stays `draft`,
-- every date is untouched, and `ops_config.beta_rewards_activation_enabled`
-- stays false. Opening registration remains one deliberate human act in
-- `/admin/beta`, which is the whole point of `admin_beta_set_status` being
-- separate from the patch function.

update public.beta_campaigns
   set enrolment_mode = 'google_group',
       group_url = 'https://groups.google.com/g/eraya-beta-testers'
 where slug = 'closed-beta-2';
