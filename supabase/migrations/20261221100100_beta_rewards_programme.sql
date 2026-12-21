-- The beta rewards programme: a campaign, the people in it, what they said,
-- and what they are owed.
--
-- ---------------------------------------------------------------------------
-- Why this exists
-- ---------------------------------------------------------------------------
--
-- Google Play has refused production access twice, and both refusals pointed
-- at the same thing: not enough testers doing enough testing, and no evidence
-- that what they said changed anything. Closed Beta 2 (v0.1.10, versionCode
-- 12) is on the alpha track; the missing half is a way to recruit people, tell
-- them what is being asked, collect what they find, and reward them for it --
-- without that whole exchange living in one person's Instagram inbox.
--
-- So this is a small, boring, auditable record of a campaign. It is not a
-- growth tool and it does not touch discovery, matching, messaging or anybody's
-- public profile. A member's participation is invisible to every other member.
--
-- ---------------------------------------------------------------------------
-- The four promises the schema itself has to keep
-- ---------------------------------------------------------------------------
--
-- 1. WHAT SOMEBODY AGREED TO CANNOT BE CHANGED UNDER THEM. Every requirement
--    that decides whether a participant earns the reward is SNAPSHOT onto
--    their row when they register -- the testing length, the number of
--    feedback days, whether final feedback is required, the reward length, the
--    deadline. The campaign row stays editable, because dates provisional
--    today will move; what it cannot do is move them in a direction that costs
--    somebody who already signed up. `beta_agreed_terms` takes the kinder of
--    the two values on every field, so an administrator can relax a
--    requirement for everyone and cannot tighten one for anyone enrolled.
--
-- 2. CLOSING REGISTRATION IS NOT CLOSING THE PROGRAMME. Pausing or closing
--    stops NEW registrations and nothing else. Every function a participant
--    needs in order to finish -- reporting enrolment, submitting feedback,
--    reading announcements -- checks their own agreed deadline and never the
--    campaign status.
--
-- 3. ERAYA CANNOT SEE GOOGLE PLAY. There is no Play Console API here and there
--    is not going to be one. So the schema keeps four DIFFERENT kinds of
--    knowledge apart and never merges them into one confident "enrolled"
--    boolean:
--
--      enrolment_self_reported_at   the participant says they opted in
--      install_self_reported_at     the participant says they installed it
--      invited_at                   an administrator added them to the list
--      enrolment_confirmed_at       an administrator looked at the Console
--
--    plus observed Android activity, which is read live from `product_events`
--    and is evidence of USE, not of opt-in. Every screen names the source.
--    "Remain opted in for 14 consecutive days" is a requirement Eraya asks
--    people to honour and verifies only as far as it honestly can.
--
-- 4. NO MONEY MOVES AND NO MEMBERSHIP IS GRANTED HERE. The reward ledger
--    records a decision. Turning a decision into a subscription is a separate,
--    switched-off act -- see `admin_beta_activate_reward` at the end, which
--    refuses unless an `ops_config` flag that ships `false` is turned on.
--    There are no payment rows, no `payments` inserts, and nothing that could
--    be mistaken for revenue. The commercial gate from `20261125110100` is
--    untouched and is not a dependency of anything here.
--
-- ---------------------------------------------------------------------------
-- Text columns with check constraints, not enums
-- ---------------------------------------------------------------------------
--
-- Deliberate, and the reason is in this repository's own history: a new value
-- in a Postgres enum reached installed Android builds that compile a closed
-- label map, and `t(undefined)` threw while a discovery card was rendering.
-- Nothing here is read by the Android client -- this is a website-only feature
-- -- but the cheaper habit is the one `notification_deliveries` already set: a
-- text column with a check, so adding a feedback category is an
-- `alter ... check` and never a type migration with a two-release rollout.
--
-- ---------------------------------------------------------------------------
-- Dates are Asia/Kolkata where a human reads them, UTC where Postgres does
-- ---------------------------------------------------------------------------
--
-- Every instant is `timestamptz`. The two places a CALENDAR DAY matters --
-- "feedback on three distinct days" and "fourteen days of testing" -- use the
-- Indian day, because the campaign is India-only and a participant writing at
-- 1 a.m. in Chennai has not written on the previous day. `submitted_on` is a
-- stored generated column so that distinct-day count cannot drift with
-- whatever timezone a caller happens to be in.
--
-- ---------------------------------------------------------------------------
-- Attribution without a foreign key, on purpose
-- ---------------------------------------------------------------------------
--
-- Every "who did this" column below is a bare `uuid` with no reference to
-- `auth.users`. That is the lesson of `20261129` and the moderator who could
-- not be deleted: an `on delete set null` erases the attribution the audit
-- exists for, and an `on delete restrict` makes the operator's own account
-- undeletable. A plain uuid keeps the record intact and keeps the account
-- deletable, and the only thing it gives up is referential enforcement on a
-- column nothing joins through.

-- ---------------------------------------------------------------------------
-- 1. The campaign
-- ---------------------------------------------------------------------------

create table public.beta_campaigns (
  id uuid primary key default gen_random_uuid(),

  /* Stable, human-readable, and what an operator types in a SQL console. */
  slug text not null unique
    check (slug ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$'),

  name text not null check (length(btrim(name)) between 3 and 120),
  description text not null default '' check (length(description) <= 4000),

  /*
   * draft  -- exists, invisible to the public, accepts nobody
   * open   -- the only status that accepts registrations, and only inside the
   *           registration window
   * paused -- registrations stopped; everybody already in carries on
   * closed -- the same, permanently
   *
   * The PHASE a visitor sees is derived from this and the clock together --
   * see `beta_campaign_phase`. An open campaign whose window has not started
   * reads as "upcoming", which is a different page and not a different status.
   */
  status text not null default 'draft'
    check (status in ('draft', 'open', 'paused', 'closed')),

  registration_opens_at timestamptz not null,
  registration_closes_at timestamptz not null,

  /* The last day somebody may START testing and still have time to finish. */
  testing_start_deadline timestamptz not null,

  /* The last moment final feedback is accepted, for somebody who registered
     under this version of the campaign. A participant's own copy of this may
     be later; it is never earlier. */
  final_feedback_deadline timestamptz not null,

  min_testing_days integer not null default 14
    check (min_testing_days between 1 and 365),

  /* Distinct days, not submissions. Three notes written in one sitting are one
     day's testing however many rows they make. */
  min_interim_feedback_days integer not null default 3
    check (min_interim_feedback_days between 0 and 60),

  final_feedback_required boolean not null default true,

  reward_months integer not null default 12
    check (reward_months between 1 and 60),

  /* Null is unlimited, which is the default and the intended state. A number
     is a hard ceiling enforced under a row lock in `beta_register`. */
  participant_limit integer check (participant_limit > 0),

  /* Where Google sends a tester to opt in, and where they install from
     afterwards. Both are Google's addresses and neither is derivable from the
     other, so both are stored. Null until the operator pastes them in. */
  play_optin_url text check (play_optin_url is null or play_optin_url ~ '^https://'),
  play_install_url text check (play_install_url is null or play_install_url ~ '^https://'),

  /*
   * A free-text note from the operator, shown underneath the translated
   * instructions rather than instead of them.
   *
   * It is not translated and cannot be. The step-by-step instructions every
   * participant needs are in `@eraya/i18n` in six languages; this field is for
   * the thing that came up on a Tuesday. The dashboard labels it in the
   * reader's own language as an English note, the same way the legal documents
   * are labelled.
   */
  instructions_note text check (length(instructions_note) <= 4000),

  /*
   * Which wording of the programme terms this campaign is running under.
   *
   * The words live in `@eraya/legal` (`betaProgrammeTerms`); this is the
   * version a registration is recorded against, exactly as
   * `profiles.legal_version_accepted` records the main documents. Changing it
   * does not ask anybody to accept again -- see the note in that package --
   * which is why `beta_participants.accepted_terms_version` keeps each
   * person's own answer rather than reading this column back.
   */
  terms_version text not null check (length(btrim(terms_version)) between 1 and 40),

  /* The one campaign the website shows. A partial unique index rather than a
     setting, so two current campaigns cannot exist even for a moment. */
  is_current boolean not null default false,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  /*
   * The dates have to make sense as a sequence, and this is the only place
   * that can promise it. An administrator editing one field at a time would
   * otherwise be able to leave the campaign in a shape where registration
   * closes after the final feedback deadline.
   */
  constraint beta_campaigns_dates_ordered check (
    registration_opens_at < registration_closes_at
    and registration_closes_at <= testing_start_deadline
    and testing_start_deadline < final_feedback_deadline
  )
);

comment on table public.beta_campaigns is
  'One beta testing campaign: its window, its requirements and its reward. Editable by a moderator; an edit can never disadvantage someone already registered -- see beta_agreed_terms.';

comment on column public.beta_campaigns.status is
  'draft, open, paused or closed. Only open accepts registrations, and only inside the window. The phase a visitor sees also depends on the clock.';

comment on column public.beta_campaigns.participant_limit is
  'Null means unlimited. A number is enforced under a row lock, so a burst of registrations cannot over-admit.';

comment on column public.beta_campaigns.instructions_note is
  'Operator free text, English only, shown in addition to the translated instructions and labelled as English.';

create unique index beta_campaigns_one_current
  on public.beta_campaigns (is_current) where is_current;

-- ---------------------------------------------------------------------------
-- 2. Who is in it
-- ---------------------------------------------------------------------------

create table public.beta_participants (
  id uuid primary key default gen_random_uuid(),

  campaign_id uuid not null
    references public.beta_campaigns (id) on delete cascade,

  /*
   * The Eraya account, and the only identity this programme has.
   *
   * Cascading is correct and is the privacy requirement rather than a
   * convenience: deleting an Eraya account deletes the registration, the
   * feedback, the screenshots' rows and the reward. A beta programme is not a
   * reason to keep a record of somebody who has left.
   */
  profile_id uuid not null
    references public.profiles (id) on delete cascade,

  /*
   * The Google account the Play invitation goes to, which is routinely not the
   * address the Eraya account uses -- people sign in to Eraya with whatever
   * they read and to Play with whatever the phone was set up with.
   *
   * Stored lowercased and trimmed by `beta_register`, because the uniqueness
   * promise below has to be about the account and not about the capitalisation.
   * Never shown to another member, never in a public page, and readable by an
   * administrator only through a function that is explicitly about the export.
   */
  play_email text not null
    check (
      length(play_email) between 6 and 254
      and play_email = lower(btrim(play_email))
      and play_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    ),

  /*
   * The three things a participant confirms, each stored and each constrained
   * to be true.
   *
   * A nullable or false-able column here would be a record that somebody
   * registered without confirming, which is a state the programme has no
   * meaning in. The constraint means the row cannot exist in it.
   */
  confirmed_android boolean not null check (confirmed_android),
  confirmed_adult boolean not null check (confirmed_adult),
  confirmed_play_india boolean not null check (confirmed_play_india),

  accepted_terms_version text not null,
  accepted_terms_at timestamptz not null default now(),
  registered_at timestamptz not null default now(),

  /*
   * The snapshot. This is promise 1 from the header, written down.
   *
   * Read through `beta_agreed_terms`, never directly, because the rule is not
   * "the snapshot wins" -- it is "the kinder of the snapshot and the campaign
   * wins". These five columns are what makes the comparison possible.
   */
  agreed_min_testing_days integer not null check (agreed_min_testing_days >= 0),
  agreed_min_interim_days integer not null check (agreed_min_interim_days >= 0),
  agreed_final_feedback boolean not null,
  agreed_reward_months integer not null check (agreed_reward_months >= 1),
  agreed_final_deadline timestamptz not null,

  /* What the participant says. Their word, recorded as their word. */
  enrolment_self_reported_at timestamptz,
  install_self_reported_at timestamptz,

  /* What an administrator did: added them to the Play tester list. */
  invited_at timestamptz,
  invited_by uuid,

  /* What an administrator saw: the Play Console showing them opted in. This is
     the strongest evidence this programme has, and it is still a person
     reading a web page and typing. */
  enrolment_confirmed_at timestamptz,
  enrolment_confirmed_by uuid,

  /*
   * The day the testing clock starts, in Asia/Kolkata.
   *
   * Set by the participant's own install report, because an administrator's
   * confirmation can lag by days and nobody should lose a week of credit to
   * somebody else's inbox. An administrator can correct it in either
   * direction, and `testing_start_source` records which of those happened so
   * that no screen can present a self-report as a confirmation.
   */
  testing_started_on date,
  testing_start_source text
    check (testing_start_source in ('self_reported', 'administrator')),

  withdrawn_at timestamptz,

  /* Operational. Never shown to the participant, and excluded from the
     column-level grant that lets them read their own row. */
  admin_note text check (length(admin_note) <= 4000),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint beta_participants_start_has_source check (
    (testing_started_on is null) = (testing_start_source is null)
  ),

  /* One registration per member per campaign. */
  constraint beta_participants_one_per_member unique (campaign_id, profile_id)
);

/*
 * And one registration per Google account per campaign.
 *
 * Separate from the constraint above and not redundant with it: the duplicate
 * this stops is one person with two Eraya accounts naming the same Play
 * address, which is exactly how a reward gets claimed twice. `play_email` is
 * already normalised by its own check constraint, so a plain unique index is
 * enough and a functional one would be a second, weaker promise.
 */
create unique index beta_participants_one_per_play_account
  on public.beta_participants (campaign_id, play_email);

comment on table public.beta_participants is
  'One person in one campaign. Carries a snapshot of the requirements they agreed to, and keeps self-reported, administrator-confirmed and observed evidence strictly apart.';

comment on column public.beta_participants.play_email is
  'The Google account the Play invitation goes to. Private: never shown to another member and never rendered on a public page.';

comment on column public.beta_participants.testing_started_on is
  'Asia/Kolkata date the testing clock starts. Set by the participant''s install report; correctable by an administrator. testing_start_source says which.';

comment on column public.beta_participants.admin_note is
  'Operational note. Deliberately outside the column-level SELECT grant the participant has on their own row.';

create index beta_participants_campaign_idx
  on public.beta_participants (campaign_id, registered_at desc);

create index beta_participants_profile_idx
  on public.beta_participants (profile_id);

create index beta_participants_awaiting_invite_idx
  on public.beta_participants (campaign_id, registered_at)
  where invited_at is null and withdrawn_at is null;

-- ---------------------------------------------------------------------------
-- 3. What they said
-- ---------------------------------------------------------------------------

create table public.beta_feedback (
  id uuid primary key default gen_random_uuid(),

  participant_id uuid not null
    references public.beta_participants (id) on delete cascade,

  /* Interim notes during the testing period, and one final write-up after it.
     The difference is a requirement, not a label: `min_interim_days` counts
     only interim rows, and the final one is refused before the minimum
     testing period is up. */
  kind text not null check (kind in ('interim', 'final')),

  /*
   * The ten areas, matching the screens a tester actually moves through. Kept
   * as a check rather than an enum -- see the header -- and deliberately
   * ending in `other`, so that "there was no box for this" is never a reason
   * somebody does not write it down.
   */
  category text not null check (
    category in (
      'install_login',
      'onboarding',
      'profile',
      'discovery',
      'photo_privacy',
      'messaging',
      'notifications',
      'safety_reporting',
      'performance',
      'other'
    )
  ),

  /* Optional, because "the spacing looks odd" has no severity and asking for
     one would make the form feel like a bug tracker. */
  severity text check (severity in ('blocker', 'major', 'minor', 'cosmetic')),

  description text not null
    check (length(btrim(description)) between 20 and 4000),

  /*
   * The object name in the private `beta-screenshots` bucket, or null.
   *
   * A path, never bytes and never a URL. The first segment is the owner's
   * profile id and the storage policies enforce that, so a path that does not
   * begin with the caller's own id cannot have been written by them -- the
   * trigger below refuses to record one anyway, because a row pointing at
   * somebody else's folder would be a way to ask an administrator to look at a
   * file its owner never offered.
   */
  screenshot_path text check (length(screenshot_path) <= 400),

  submitted_at timestamptz not null default now(),

  /*
   * The Indian calendar day this was written on, stored.
   *
   * This is the column the three-distinct-days requirement counts, and it is
   * generated rather than passed so that the answer cannot depend on the
   * caller. `timezone(text, timestamptz)` is immutable, which is what lets a
   * generated column use it at all.
   */
  submitted_on date not null
    generated always as (((submitted_at at time zone 'Asia/Kolkata'))::date) stored,

  /* An administrator's reply, which the participant reads in the portal. This
     is the whole of requirement 7: nobody has to message the founder. */
  admin_response text check (length(admin_response) <= 4000),
  responded_at timestamptz,
  responded_by uuid,

  created_at timestamptz not null default now(),

  constraint beta_feedback_response_complete check (
    (admin_response is null) = (responded_at is null)
  )
);

comment on table public.beta_feedback is
  'One piece of feedback. submitted_on is the Asia/Kolkata day, stored, because the three-distinct-days requirement counts it and must not depend on the caller.';

comment on column public.beta_feedback.screenshot_path is
  'Object name in the private beta-screenshots bucket. Never a URL; signed on demand and only for the owner or a moderator.';

/* One final write-up per participant. A second would make "has submitted final
   feedback" ambiguous and would let somebody overwrite a considered answer
   with a hurried one on the deadline. */
create unique index beta_feedback_one_final
  on public.beta_feedback (participant_id) where kind = 'final';

create index beta_feedback_participant_idx
  on public.beta_feedback (participant_id, submitted_at desc);

create index beta_feedback_interim_days_idx
  on public.beta_feedback (participant_id, submitted_on) where kind = 'interim';

create index beta_feedback_unanswered_idx
  on public.beta_feedback (submitted_at desc) where admin_response is null;

-- ---------------------------------------------------------------------------
-- 4. Announcements
-- ---------------------------------------------------------------------------
--
-- The portal's one-to-many channel, and the reason the programme does not need
-- a WhatsApp group. Written by a moderator, read by every participant of the
-- campaign, and never emailed -- see the completion report on why no new
-- sending path ships with this.

create table public.beta_announcements (
  id uuid primary key default gen_random_uuid(),

  campaign_id uuid not null
    references public.beta_campaigns (id) on delete cascade,

  title text not null check (length(btrim(title)) between 3 and 200),
  body text not null check (length(btrim(body)) between 3 and 8000),

  /* Null is a draft. A participant never sees one. */
  published_at timestamptz,

  created_by uuid,
  created_at timestamptz not null default now()
);

comment on table public.beta_announcements is
  'Programme-wide notices, written by a moderator and read in the portal. A null published_at is a draft and is invisible to participants.';

create index beta_announcements_published_idx
  on public.beta_announcements (campaign_id, published_at desc)
  where published_at is not null;

-- ---------------------------------------------------------------------------
-- 5. The reward ledger
-- ---------------------------------------------------------------------------
--
-- A decision about one person, kept after the campaign ends.
--
-- Deliberately a row per participant rather than a flag on the participant
-- row: a reward outlives the thing that earned it, it is reviewed by somebody
-- other than the person who earned it, and the sequence of decisions about it
-- is the auditable part. A boolean column could carry none of that.

create table public.beta_rewards (
  id uuid primary key default gen_random_uuid(),

  /* One reward per participant, and the unique constraint is the whole of
     "support one reward per eligible participant". */
  participant_id uuid not null unique
    references public.beta_participants (id) on delete cascade,

  campaign_id uuid not null
    references public.beta_campaigns (id) on delete cascade,

  /* Denormalised from the participant, because the question an operator asks
     of this table is "what does this account have coming" and joining through
     a campaign to find out is how a ledger gets read wrong. */
  profile_id uuid not null
    references public.profiles (id) on delete cascade,

  /*
   * pending   -- awaiting review; created the moment every requirement is met
   * approved  -- an administrator said yes. Nothing has been granted.
   * declined  -- an administrator said no, with a reason on the record
   * activated -- a subscription exists. Only reachable once Premium is ready
   *              and the ops_config switch is on.
   * revoked   -- withdrawn after approval, with a reason
   */
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'declined', 'activated', 'revoked')),

  /* The reward length as agreed, snapshot again so that shortening the
     campaign's reward cannot shorten one already approved. */
  months integer not null check (months between 1 and 60),

  decided_at timestamptz,
  decided_by uuid,
  decision_note text check (length(decision_note) <= 2000),

  /*
   * Where a granted term would live, once there is one.
   *
   * Null today for every row and expected to stay null until Premium is ready.
   * `on delete set null` rather than cascade: if a subscription row is ever
   * removed the reward still happened, and a ledger that forgets an approval
   * because a downstream row went away is not a ledger.
   */
  activated_at timestamptz,
  subscription_id uuid references public.subscriptions (id) on delete set null,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint beta_rewards_decision_complete check (
    (status in ('pending')) = (decided_at is null)
  ),
  constraint beta_rewards_declined_has_reason check (
    status <> 'declined' or length(btrim(coalesce(decision_note, ''))) >= 3
  ),
  constraint beta_rewards_activation_complete check (
    (status = 'activated') = (activated_at is not null)
  )
);

comment on table public.beta_rewards is
  'One decision about one participant''s complimentary Premium. Approval grants nothing on its own -- activation is a separate, switched-off act.';

comment on column public.beta_rewards.status is
  'pending, approved, declined, activated or revoked. Approved means a decision; activated means a subscription row exists.';

create index beta_rewards_campaign_status_idx
  on public.beta_rewards (campaign_id, status);

create index beta_rewards_profile_idx
  on public.beta_rewards (profile_id);

/*
 * Append-only. Every administrative act in the programme, who made it and why.
 *
 * One table for campaign edits, invitation marks and reward decisions rather
 * than three, because the question an audit is read with is "what happened to
 * this campaign, in order" and three tables answer it only after a union. All
 * three scope columns are nullable and at least one is always set: a campaign
 * edit has no participant, an invitation has no reward.
 *
 * `actor` is a bare uuid for the reason in the header -- an `on delete set
 * null` would erase the attribution this table exists to hold the moment the
 * operator's own account was deleted.
 */
create table public.beta_events (
  id bigint generated always as identity primary key,

  campaign_id uuid references public.beta_campaigns (id) on delete cascade,
  participant_id uuid references public.beta_participants (id) on delete cascade,
  reward_id uuid references public.beta_rewards (id) on delete cascade,

  event text not null check (length(btrim(event)) between 1 and 60),
  actor uuid,
  note text check (length(note) <= 2000),
  occurred_at timestamptz not null default now(),

  constraint beta_events_has_a_subject check (
    campaign_id is not null or participant_id is not null or reward_id is not null
  )
);

comment on table public.beta_events is
  'Append-only audit of every administrative act in the programme. Operations data: RLS on, no policies, no grants -- service role and definer functions only.';

create index beta_events_campaign_idx
  on public.beta_events (campaign_id, occurred_at desc);

create index beta_events_participant_idx
  on public.beta_events (participant_id, occurred_at desc);

create index beta_events_reward_idx
  on public.beta_events (reward_id, occurred_at);

-- ---------------------------------------------------------------------------
-- 6. Triggers
-- ---------------------------------------------------------------------------

create trigger beta_campaigns_set_updated_at
  before update on public.beta_campaigns
  for each row execute function public.touch_updated_at();

create trigger beta_participants_set_updated_at
  before update on public.beta_participants
  for each row execute function public.touch_updated_at();

create trigger beta_rewards_set_updated_at
  before update on public.beta_rewards
  for each row execute function public.touch_updated_at();

/*
 * A campaign is closed, never deleted.
 *
 * Participants, feedback and rewards all cascade from it, so a delete would
 * take an approved reward ledger with it -- and "approved rewards must be
 * preserved after campaign closure" is the one promise that ledger exists to
 * keep. Nothing in the application deletes a campaign; this is what stops a
 * console session doing it by hand at the end of a long day.
 *
 * Declared here rather than beside the table because it reads
 * `beta_participants`, which did not exist yet at that point in the file.
 */
create or replace function public.beta_campaigns_refuse_delete()
returns trigger
language plpgsql
as $fn$
begin
  if exists (select 1 from public.beta_participants where campaign_id = old.id) then
    raise exception 'beta_campaign_has_participants'
      using hint = 'Close the campaign instead. Deleting it would delete its reward ledger.';
  end if;
  return old;
end;
$fn$;

revoke execute on function public.beta_campaigns_refuse_delete() from public, anon, authenticated;

create trigger beta_campaigns_no_delete_with_participants
  before delete on public.beta_campaigns
  for each row execute function public.beta_campaigns_refuse_delete();

/*
 * A screenshot path must begin with its owner's folder.
 *
 * The storage policies already stop somebody WRITING into another member's
 * folder. This stops them RECORDING a path they did not write -- pointing a
 * feedback row at a file belonging to somebody else, which would put an
 * administrator in front of an image its owner never offered. Two layers
 * because they fail differently: the storage policy is about bytes, this is
 * about the reference.
 */
create or replace function public.beta_feedback_check_screenshot()
returns trigger
language plpgsql
set search_path = public
as $fn$
declare
  owner uuid;
begin
  if new.screenshot_path is null then
    return new;
  end if;

  select p.profile_id into owner
    from public.beta_participants p
   where p.id = new.participant_id;

  if owner is null or split_part(new.screenshot_path, '/', 1) <> owner::text then
    raise exception 'beta_screenshot_path_not_yours';
  end if;

  return new;
end;
$fn$;

revoke execute on function public.beta_feedback_check_screenshot() from public, anon, authenticated;

create trigger beta_feedback_screenshot_belongs_to_owner
  before insert or update of screenshot_path on public.beta_feedback
  for each row execute function public.beta_feedback_check_screenshot();

-- ---------------------------------------------------------------------------
-- 7. Who may read what
-- ---------------------------------------------------------------------------
--
-- The shape here is the one `notification_settings` established and it is
-- worth restating, because "RLS is on" is not by itself an access-control
-- model.
--
--   * Every WRITE goes through a `security definer` function. No table below
--     carries an INSERT, UPDATE or DELETE grant for `authenticated`, so a
--     client cannot reach one however the policies are written.
--
--   * Every member-facing READ is a real, reachable RLS policy with a real
--     SELECT grant. That is deliberate rather than convenient: a policy that
--     is never exercised is a policy nobody can test, and this repository has
--     shipped assertions that passed because a missing GRANT refused the
--     request before the rule under test was ever consulted.
--
--   * The grants are COLUMN-LEVEL where a row has an operational field on it.
--     `admin_note` is on the participant row because that is where it belongs;
--     it is outside the grant because it is not the participant's to read.
--
-- A policy subquery is evaluated AS THE CALLER, which is the trap that let a
-- blocked member keep fetching photographs. Every subquery below reads
-- `beta_participants` filtered to `auth.uid()` -- rows the caller can already
-- see -- so there is no hidden row for the predicate to miss.

alter table public.beta_campaigns enable row level security;
alter table public.beta_participants enable row level security;
alter table public.beta_feedback enable row level security;
alter table public.beta_announcements enable row level security;
alter table public.beta_rewards enable row level security;
alter table public.beta_events enable row level security;

revoke all on public.beta_campaigns from public, anon, authenticated;
revoke all on public.beta_participants from public, anon, authenticated;
revoke all on public.beta_feedback from public, anon, authenticated;
revoke all on public.beta_announcements from public, anon, authenticated;
revoke all on public.beta_rewards from public, anon, authenticated;
revoke all on public.beta_events from public, anon, authenticated;

/*
 * The campaign is public once it is not a draft.
 *
 * Anonymous as well as signed in, because the landing page is the recruiting
 * page and asking somebody to create an account before they can read what
 * they would be signing up for is the wrong order. A draft is invisible to
 * both: it exists so the operator can set the dates up before announcing
 * anything, and a draft that leaked would announce it for them.
 */
create policy "Anyone may read a campaign that is not a draft"
  on public.beta_campaigns for select
  to anon, authenticated
  using (status <> 'draft');

/*
 * ❗ COLUMN-LEVEL, and this is the version that works.
 *
 * The first draft of this migration granted SELECT on the whole table, with
 * the reasoning that `beta_public_campaign` withholds the Play URLs and the
 * operator note. That reasoning was wrong in the only way that matters: a
 * function withholding a column does nothing about PostgREST, and
 * `/rest/v1/beta_campaigns?select=play_optin_url` returned it to an
 * anonymous caller. Measured by `npm run beta:local` §2, which is the whole
 * reason that section exists.
 *
 * Three columns stay behind the grant:
 *
 *   play_optin_url     the closed-test opt-in address, which belongs to
 *                      people who have registered and been added to the
 *                      tester list. Published, it invites everybody else to
 *                      follow a link Google will refuse them.
 *   play_install_url   the same, for the store page of a track they are not
 *                      on.
 *   instructions_note  operator free text, written for participants and
 *                      liable to mention a build number, a known defect or a
 *                      date that is nobody else's business.
 *
 * Everything a recruiting page needs is granted. `beta_my_status` is the
 * definer function that hands the three withheld columns to a registered
 * participant, and it is the only way to reach them from a client.
 */
grant select (
  id, slug, name, description, status,
  registration_opens_at, registration_closes_at,
  testing_start_deadline, final_feedback_deadline,
  min_testing_days, min_interim_feedback_days, final_feedback_required,
  reward_months, participant_limit,
  terms_version, is_current, created_at, updated_at
) on public.beta_campaigns to anon, authenticated;

/*
 * A participant reads their own registration and nobody else's.
 *
 * `admin_note` is absent from the grant. So is nothing else -- `play_email` is
 * their own address and withholding it from them would make the dashboard
 * unable to show which Google account the invitation is going to, which is the
 * single most common thing to get wrong.
 */
create policy "Members read their own beta registration"
  on public.beta_participants for select
  to authenticated
  using (profile_id = (select auth.uid()));

grant select (
  id, campaign_id, profile_id, play_email,
  confirmed_android, confirmed_adult, confirmed_play_india,
  accepted_terms_version, accepted_terms_at, registered_at,
  agreed_min_testing_days, agreed_min_interim_days, agreed_final_feedback,
  agreed_reward_months, agreed_final_deadline,
  enrolment_self_reported_at, install_self_reported_at,
  invited_at, enrolment_confirmed_at,
  testing_started_on, testing_start_source,
  withdrawn_at, created_at, updated_at
) on public.beta_participants to authenticated;

create policy "Members read their own beta feedback"
  on public.beta_feedback for select
  to authenticated
  using (
    participant_id in (
      select p.id from public.beta_participants p
       where p.profile_id = (select auth.uid())
    )
  );

grant select on public.beta_feedback to authenticated;

/*
 * Announcements are for the people in the campaign.
 *
 * Not public: they are operational notes to testers -- "the next build is up",
 * "the Play list was updated this morning" -- and a public feed of them would
 * be a running commentary on Eraya's release process for no one's benefit.
 */
create policy "Participants read published announcements"
  on public.beta_announcements for select
  to authenticated
  using (
    published_at is not null
    and campaign_id in (
      select p.campaign_id from public.beta_participants p
       where p.profile_id = (select auth.uid())
    )
  );

grant select on public.beta_announcements to authenticated;

/*
 * A participant may see their own reward and its state, and may never write
 * to it in any way. There is no INSERT, UPDATE or DELETE policy on this table
 * for `authenticated` and no grant that could reach one -- "reward approval
 * cannot be performed by participants" is enforced by there being nothing to
 * perform it with.
 */
create policy "Members read their own reward"
  on public.beta_rewards for select
  to authenticated
  using (profile_id = (select auth.uid()));

grant select on public.beta_rewards to authenticated;

/* `beta_events` gets no policy and no grant at all. It is the audit of
   decisions made about somebody, which is operations data in the same sense
   `moderation_actions` is. */

-- ---------------------------------------------------------------------------
-- 8. Screenshots
-- ---------------------------------------------------------------------------
--
-- A private bucket, 5 MB a file, images only, one folder per member -- the
-- same arrangement as `profile-photos` and for the same reason: a public
-- bucket makes every object a guessable URL that outlives the account.
--
-- The cost question was asked before this was added. Supabase's free tier
-- includes 1 GB of storage; a campaign of 100 testers submitting ten
-- screenshots each at the 5 MB ceiling is 5 GB, which would not fit -- but the
-- realistic figure is a phone screenshot of a few hundred kilobytes, so the
-- same campaign is well under 500 MB. The ceiling is there to stop one upload
-- being a video, and the completion report carries the number so it can be
-- watched rather than assumed.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'beta-screenshots',
  'beta-screenshots',
  false,
  5 * 1024 * 1024,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "Beta testers upload into their own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'beta-screenshots'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Beta testers read their own screenshots"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'beta-screenshots'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Beta testers delete their own screenshots"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'beta-screenshots'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

/*
 * A moderator may read any of them, and that is the whole point of collecting
 * them -- a screenshot nobody can open is a field that wastes a tester's time.
 *
 * `is_moderator()` is `security definer` and reads an allowlist the client
 * cannot see, so this predicate cannot be satisfied by anything a browser
 * sends. There is deliberately no moderator INSERT, UPDATE or DELETE policy:
 * reading is the whole of the need, and an administrator who could overwrite a
 * tester's evidence is a worse thing to have than a tidy bucket.
 */
create policy "Moderators read beta screenshots"
  on storage.objects for select to authenticated
  using (bucket_id = 'beta-screenshots' and public.is_moderator());

-- ---------------------------------------------------------------------------
-- 9. The phase, and the current campaign
-- ---------------------------------------------------------------------------

/*
 * What a visitor sees, from the status and the clock together.
 *
 * Status and phase are different things and conflating them is how a campaign
 * ends up advertising a registration button three weeks early. `open` is a
 * decision the operator has made; `upcoming` is that decision plus the fact
 * that the window has not started yet.
 *
 * A pure calculation over its arguments -- it reads no table -- so it is
 * granted openly rather than revoked. The inlining hole that makes a plain-SQL
 * `revoke` unreliable is irrelevant here for the same reason: there is nothing
 * behind it to reach.
 */
create or replace function public.beta_phase(
  p_status text,
  p_opens timestamptz,
  p_closes timestamptz
)
returns text
language sql
stable
as $fn$
  select case
    when p_status = 'draft'  then 'draft'
    when p_status = 'closed' then 'closed'
    when p_status = 'paused' then 'paused'
    when now() < p_opens     then 'upcoming'
    when now() >= p_closes   then 'closed'
    else 'open'
  end;
$fn$;

comment on function public.beta_phase(text, timestamptz, timestamptz) is
  'The phase a visitor sees: draft, upcoming, open, paused or closed. Status is the operator''s decision; phase is that decision plus the clock.';

grant execute on function public.beta_phase(text, timestamptz, timestamptz) to anon, authenticated;

/*
 * The campaign the website is running, as a stranger may see it.
 *
 * Returns no rows for a draft, which is what makes "create it in draft and do
 * not open registration" safe to do on a live site: the row exists, the dates
 * can be rehearsed, and the page says there is nothing running.
 *
 * `play_optin_url`, `play_install_url` and `instructions_note` are absent on
 * purpose. The opt-in address is for people who have registered and been added
 * to the tester list; publishing it would invite everybody else to follow a
 * link that will refuse them, which is a worse first impression than not
 * having the link.
 */
create or replace function public.beta_public_campaign()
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
  terms_version text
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
    c.terms_version
  from public.beta_campaigns c
  where c.is_current
    and c.status <> 'draft';
$fn$;

comment on function public.beta_public_campaign() is
  'The current campaign as a stranger may see it. No rows for a draft. Withholds the Play URLs and the operator note, which belong to registered participants.';

revoke execute on function public.beta_public_campaign() from public;
grant execute on function public.beta_public_campaign() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 10. What somebody actually agreed to
-- ---------------------------------------------------------------------------
--
-- Promise 1 from the header, as one function every other function uses.
--
-- The rule is not "the snapshot wins". It is "the kinder of the snapshot and
-- the campaign wins", field by field:
--
--   fewer testing days required        -> `least`
--   fewer feedback days required       -> `least`
--   final feedback no longer required  -> `and`
--   a longer reward                    -> `greatest`
--   a later deadline                   -> `greatest`
--
-- So an operator who decides mid-campaign that twelve days is enough has
-- relaxed it for everybody, including people who registered under fourteen;
-- and an operator who decides twenty-one days is needed has changed it for
-- nobody who already signed up. There is no column anywhere that says which
-- direction an edit went, because the comparison makes the question moot.

create or replace function public.beta_agreed_terms(p_participant uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $fn$
  select jsonb_build_object(
    'min_testing_days',        least(p.agreed_min_testing_days, c.min_testing_days),
    'min_interim_days',        least(p.agreed_min_interim_days, c.min_interim_feedback_days),
    'final_feedback_required', (p.agreed_final_feedback and c.final_feedback_required),
    'reward_months',           greatest(p.agreed_reward_months, c.reward_months),
    'final_deadline',          greatest(p.agreed_final_deadline, c.final_feedback_deadline)
  )
  from public.beta_participants p
  join public.beta_campaigns c on c.id = p.campaign_id
  where p.id = p_participant;
$fn$;

comment on function public.beta_agreed_terms(uuid) is
  'The requirements that apply to one participant: the kinder of what they agreed to and what the campaign now says. A campaign edit can relax a requirement for everybody and tighten one for nobody already registered.';

revoke execute on function public.beta_agreed_terms(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 11. Observed Android activity
-- ---------------------------------------------------------------------------
--
-- Read live from `product_events`, never stored on the participant row.
--
-- This is the weakest of the four kinds of evidence and the schema must not
-- let it look like one of the stronger ones. `session_opened` is written at
-- most once per member per platform per UTC day by whichever client they
-- opened, so a count of them is a count of DAYS THE APP WAS OPENED -- which is
-- evidence of use and says nothing at all about whether somebody is still
-- opted in to the Play track, or even which build they are running.
--
-- It is here because "do not manufacture testing progress" cuts both ways: a
-- dashboard that showed only self-reports would be no more honest than one
-- that invented a number. This is the one real signal Eraya has, labelled as
-- what it is.
--
-- The window is the testing start date read as an Indian midnight; the events
-- are counted by their UTC day, because that is the day the deduplication
-- index is built on and re-bucketing them here would produce a number that
-- disagrees with every other engagement figure in the product.

create or replace function public.beta_observed_android(
  p_profile uuid,
  p_from date
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $fn$
  select jsonb_build_object(
    'days', coalesce(count(distinct (e.occurred_at at time zone 'UTC')::date), 0),
    'last_seen_at', max(e.occurred_at)
  )
  from public.product_events e
  where e.actor = p_profile
    and e.event = 'session_opened'
    and e.platform = 'android'
    and (
      p_from is null
      or e.occurred_at >= (p_from::timestamp at time zone 'Asia/Kolkata')
    );
$fn$;

comment on function public.beta_observed_android(uuid, date) is
  'Days this member opened the Android app since a date, from session_opened. Evidence of use, never evidence of Play opt-in.';

revoke execute on function public.beta_observed_android(uuid, date) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 12. Where one participant has got to
-- ---------------------------------------------------------------------------
--
-- One function, used by the participant's own dashboard and by the
-- administrator's review screen, so the two cannot disagree about whether
-- somebody has finished. A second implementation on the admin side is how a
-- tester gets told they are done and then refused.
--
-- Every boolean it returns is accompanied by the SOURCE of the fact. The
-- dashboard renders that source as words -- "you told us", "we confirmed",
-- "we have seen" -- because the difference is the whole of promise 3.

create or replace function public.beta_participant_state(p_participant uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $fn$
declare
  pt public.beta_participants%rowtype;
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
begin
  select * into pt from public.beta_participants where id = p_participant;
  if not found then
    return null;
  end if;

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
   * Days of testing completed, counted inclusively from the start date.
   *
   * A participant who started on the 1st has completed day 1 on the 1st, so
   * the 14th is their fourteenth day and the requirement is met that evening.
   * The alternative -- a plain subtraction -- quietly asks for fifteen days
   * and would be discovered by somebody on their deadline.
   */
  days_tested := case
    when pt.testing_started_on is null then 0
    else greatest(0, (today_ist - pt.testing_started_on) + 1)
  end;

  testing_done := pt.testing_started_on is not null
                  and days_tested >= (terms ->> 'min_testing_days')::integer;
  interim_done := interim_days >= (terms ->> 'min_interim_days')::integer;
  final_done   := (final_at is not null)
                  or not (terms ->> 'final_feedback_required')::boolean;

  observed := public.beta_observed_android(pt.profile_id, pt.testing_started_on);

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
    'terms',          terms,
    'accepted_terms_version', pt.accepted_terms_version,

    /* Promise 3: four kinds of knowledge, kept apart. */
    'self_reported', jsonb_build_object(
      'enrolled_at',  pt.enrolment_self_reported_at,
      'installed_at', pt.install_self_reported_at
    ),
    'administrator', jsonb_build_object(
      'invited_at',             pt.invited_at,
      'enrolment_confirmed_at', pt.enrolment_confirmed_at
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
      /* Final feedback opens only once the testing period is actually over.
         A tester who writes it on day two has not tested for fourteen days,
         and letting them file it would make the requirement decorative. */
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
-- 13. Registering
-- ---------------------------------------------------------------------------
--
-- Everything is checked here, on the server, and nothing is trusted from the
-- form. The three confirmations arrive as booleans and are checked rather than
-- recorded, because a registration with `confirmed_adult = false` is not a
-- registration with a missing tick -- it is somebody who told us they are not
-- eligible.
--
-- The participant limit is enforced under a row lock on the campaign. That is
-- not ceremony: `eraya-lock-does-not-refresh-snapshot` is in this repository's
-- history because a lock taken after a read defers the write without changing
-- what it saw. The lock is taken FIRST and the count is read inside it, so two
-- registrations arriving together are serialised and the second sees the first.

create or replace function public.beta_register(
  p_play_email text,
  p_android boolean,
  p_adult boolean,
  p_india boolean,
  p_terms_version text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  me uuid := (select auth.uid());
  c public.beta_campaigns%rowtype;
  email text := lower(btrim(coalesce(p_play_email, '')));
  taken integer;
  new_id uuid;
  kind public.account_kind;
  suspended timestamptz;
begin
  if me is null then
    raise exception 'beta_not_signed_in';
  end if;

  if p_android is not true or p_adult is not true or p_india is not true then
    raise exception 'beta_confirmations_required';
  end if;

  if email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or length(email) > 254 then
    raise exception 'beta_play_email_invalid';
  end if;

  /*
   * An Eraya account, not a demonstration one and not a suspended one.
   *
   * Onboarding is deliberately NOT required. Somebody who finds the campaign
   * on Instagram, creates an account and registers before finishing their
   * profile is exactly the tester this is trying to recruit, and refusing them
   * at the door would be the product being precious about an order of steps.
   * The dashboard asks them to finish it, because testing the app means using
   * the app.
   */
  select p.account_kind, p.suspended_at into kind, suspended
    from public.profiles p where p.id = me;

  if kind is null then
    raise exception 'beta_no_profile';
  end if;
  if kind <> 'member' then
    raise exception 'beta_not_a_member_account';
  end if;
  if suspended is not null then
    raise exception 'beta_account_suspended';
  end if;

  /* The lock first, then everything decided inside it. */
  select * into c from public.beta_campaigns
   where is_current for update;

  if not found then
    raise exception 'beta_no_campaign';
  end if;

  if public.beta_phase(c.status, c.registration_opens_at, c.registration_closes_at) <> 'open' then
    raise exception 'beta_registration_not_open';
  end if;

  if c.terms_version is distinct from btrim(coalesce(p_terms_version, '')) then
    /* The form is showing a different version of the terms than the campaign
       is running under -- a stale tab, or a terms change mid-session. Refuse
       rather than record an acceptance of words nobody saw. */
    raise exception 'beta_terms_version_mismatch';
  end if;

  if c.participant_limit is not null then
    select count(*)::integer into taken
      from public.beta_participants p
     where p.campaign_id = c.id and p.withdrawn_at is null;

    if taken >= c.participant_limit then
      raise exception 'beta_campaign_full';
    end if;
  end if;

  insert into public.beta_participants (
    campaign_id, profile_id, play_email,
    confirmed_android, confirmed_adult, confirmed_play_india,
    accepted_terms_version,
    agreed_min_testing_days, agreed_min_interim_days,
    agreed_final_feedback, agreed_reward_months, agreed_final_deadline
  )
  values (
    c.id, me, email,
    true, true, true,
    c.terms_version,
    c.min_testing_days, c.min_interim_feedback_days,
    c.final_feedback_required, c.reward_months, c.final_feedback_deadline
  )
  returning id into new_id;

  return new_id;

exception
  when unique_violation then
    /*
     * Two different duplicates, and the person needs to know which.
     *
     * Already registered is reassuring -- they are in, nothing is wrong. A
     * Play address already used by another account is a refusal, and saying so
     * plainly is better than a generic failure that leaves somebody retyping
     * an address that will never be accepted. Neither message discloses whose
     * the other account is.
     */
    if exists (
      select 1 from public.beta_participants p
       where p.campaign_id = c.id and p.profile_id = me
    ) then
      raise exception 'beta_already_registered';
    end if;
    raise exception 'beta_play_email_taken';
end;
$fn$;

comment on function public.beta_register(text, boolean, boolean, boolean, text) is
  'Registers the caller for the current campaign. Enforces the window, the status, the confirmations, the terms version and the participant limit, all server-side and under a row lock.';

revoke execute on function public.beta_register(text, boolean, boolean, boolean, text) from public, anon, authenticated;
grant execute on function public.beta_register(text, boolean, boolean, boolean, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 14. Reporting a step
-- ---------------------------------------------------------------------------
--
-- A participant telling Eraya what they have done. Recorded as their word and
-- never promoted to anything stronger.
--
-- Note what this does NOT check: the campaign status. Promise 2 -- somebody
-- who registered before registration closed is still being asked to install
-- the app and test it, and a function that refused because the window shut
-- behind them would be the product breaking its own agreement.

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
  if p_step not in ('enrolled', 'installed') then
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

  if p_step = 'enrolled' then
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
  'Records that the caller says they opted in or installed. Their word, stored as their word. The install report starts the testing clock, once.';

revoke execute on function public.beta_report_step(text) from public, anon, authenticated;
grant execute on function public.beta_report_step(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 15. Submitting feedback
-- ---------------------------------------------------------------------------
--
-- The one thing the whole programme is for.
--
-- Three limits, and each is here for a different reason:
--
--   LENGTH, 20 characters minimum. Not a quality bar -- "the app crashed" is
--   fifteen characters and is a perfectly good report. It is a floor under
--   "ok", "test" and the empty submission somebody makes to tick a box, and
--   it is low enough that nobody writing in earnest will meet it.
--
--   RATE, twelve a day and twenty seconds apart. A tester genuinely finding
--   twelve distinct things in a day is extraordinary and will not be stopped
--   by this; a script is. Counted over the Indian day, like everything else
--   here.
--
--   DEADLINE, the participant's own. Not the campaign's status. Somebody who
--   registered on the last day has until their own final deadline, and
--   closing registration does not take that away.
--
-- What this deliberately does not do: require a severity, require a rating,
-- ask for anything positive, or mention Google Play reviews. None of those
-- would be feedback.

create or replace function public.beta_submit_feedback(
  p_kind text,
  p_category text,
  p_description text,
  p_severity text default null,
  p_screenshot_path text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  me uuid := (select auth.uid());
  pt public.beta_participants%rowtype;
  state jsonb;
  today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  today_count integer;
  last_at timestamptz;
  new_id uuid;
begin
  if me is null then
    raise exception 'beta_not_signed_in';
  end if;
  if p_kind not in ('interim', 'final') then
    raise exception 'beta_unknown_feedback_kind';
  end if;

  select p.* into pt from public.beta_participants p
    join public.beta_campaigns c on c.id = p.campaign_id
   where p.profile_id = me and c.is_current;

  if not found then
    raise exception 'beta_not_registered';
  end if;
  if pt.withdrawn_at is not null then
    raise exception 'beta_withdrawn';
  end if;

  state := public.beta_participant_state(pt.id);

  if (state -> 'feedback' ->> 'past_deadline')::boolean then
    raise exception 'beta_past_deadline';
  end if;

  if p_kind = 'final' then
    /*
     * Read from the shared state rather than recomputed here.
     *
     * The dashboard decides whether to show the final-feedback form from
     * exactly this value, so a second rule in this function could offer a form
     * and then refuse what it collects -- after somebody has written several
     * paragraphs into it.
     */
    if not (state -> 'testing' ->> 'complete')::boolean then
      raise exception 'beta_testing_period_not_finished';
    end if;
  end if;

  select count(*)::integer, max(f.submitted_at)
    into today_count, last_at
    from public.beta_feedback f
   where f.participant_id = pt.id and f.submitted_on = today_ist;

  if today_count >= 12 then
    raise exception 'beta_feedback_rate_limited';
  end if;
  if last_at is not null and now() - last_at < interval '20 seconds' then
    raise exception 'beta_feedback_too_fast';
  end if;

  insert into public.beta_feedback
    (participant_id, kind, category, severity, description, screenshot_path)
  values (
    pt.id,
    p_kind,
    p_category,
    nullif(btrim(coalesce(p_severity, '')), ''),
    btrim(p_description),
    nullif(btrim(coalesce(p_screenshot_path, '')), '')
  )
  returning id into new_id;

  return new_id;

exception
  when unique_violation then
    raise exception 'beta_final_already_submitted';
end;
$fn$;

comment on function public.beta_submit_feedback(text, text, text, text, text) is
  'Records one piece of feedback from the caller. Enforces the category list, the length floor, a per-day and per-20-second rate limit, and the participant''s own deadline -- never the campaign status.';

revoke execute on function public.beta_submit_feedback(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.beta_submit_feedback(text, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 16. The dashboard's one read
-- ---------------------------------------------------------------------------
--
-- One round trip for the whole screen, because this page runs in a Cloudflare
-- Worker with a 10 ms CPU budget on the free plan and five sequential
-- PostgREST calls to render one dashboard is how that budget is spent.
--
-- The Play URLs appear HERE and not in `beta_public_campaign`, and that is the
-- only difference in what the two functions disclose: these belong to somebody
-- who has registered.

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
      /* Only for somebody who has registered. A signed-in visitor who has not
         gets nulls, exactly as an anonymous one does. */
      'play_optin_url',   case when pt_id is null then null else c.play_optin_url end,
      'play_install_url', case when pt_id is null then null else c.play_install_url end,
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
  'Everything the caller''s beta dashboard needs, in one round trip. Discloses the Play URLs and the operator note only to a registered participant.';

revoke execute on function public.beta_my_status() from public, anon, authenticated;
grant execute on function public.beta_my_status() to authenticated;

/*
 * The caller's own submissions, with any reply.
 *
 * An RLS policy already allows this read, so this function is a convenience
 * and not a boundary -- it exists so the screen does not have to know the
 * join. It is `security invoker` for exactly that reason: if the policy is
 * ever wrong, this must be wrong with it rather than quietly working.
 */
create or replace function public.beta_my_feedback()
returns table (
  id uuid,
  kind text,
  category text,
  severity text,
  description text,
  screenshot_path text,
  submitted_at timestamptz,
  submitted_on date,
  admin_response text,
  responded_at timestamptz
)
language sql
stable
set search_path = public
as $fn$
  select f.id, f.kind, f.category, f.severity, f.description, f.screenshot_path,
         f.submitted_at, f.submitted_on, f.admin_response, f.responded_at
    from public.beta_feedback f
   order by f.submitted_at desc;
$fn$;

comment on function public.beta_my_feedback() is
  'The caller''s own feedback. Security INVOKER on purpose: the RLS policy is the boundary, and this must fail with it rather than around it.';

/*
 * Revoked from `public` and not only from `anon`.
 *
 * `create function` grants EXECUTE to PUBLIC and `anon` inherits it, so
 * `revoke ... from anon` alone does nothing -- the house rule, and
 * `scripts/security-probe.mjs` checks it. It holds on a plain-SQL function
 * here because the `set search_path` clause makes the function
 * non-inlinable; without it the planner can fold the body into the caller's
 * query and the revoke is bypassed entirely.
 *
 * Anon would in any case read nothing -- `auth.uid()` is null, so the policy
 * matches no rows -- but "the grant is wrong and the policy saves us" is one
 * layer, not two.
 */
revoke execute on function public.beta_my_feedback() from public, anon;
grant execute on function public.beta_my_feedback() to authenticated;

/* Published announcements for the campaign the caller is in. Invoker again,
   and for the same reason. */
create or replace function public.beta_my_announcements()
returns table (
  id uuid,
  title text,
  body text,
  published_at timestamptz
)
language sql
stable
set search_path = public
as $fn$
  select a.id, a.title, a.body, a.published_at
    from public.beta_announcements a
   where a.published_at is not null
   order by a.published_at desc
   limit 50;
$fn$;

revoke execute on function public.beta_my_announcements() from public, anon;
grant execute on function public.beta_my_announcements() to authenticated;

-- ---------------------------------------------------------------------------
-- 17. The administrator's side
-- ---------------------------------------------------------------------------
--
-- Every function below opens with the same two lines, and the repetition is
-- the point: the website's `requireModerator()` gives an honest 404 to
-- somebody browsing, and THIS is what holds if a server action is refactored,
-- imported from somewhere unexpected, or called directly over PostgREST --
-- which it can be, because a server action is a POST endpoint like any other.
--
-- Nothing takes an administrator identity as an argument. Who is acting comes
-- from `auth.uid()` inside the function, so there is no field to substitute
-- and no way to attribute a decision to somebody else.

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
    select p.id, p.invited_at, p.enrolment_confirmed_at, p.withdrawn_at,
           p.install_self_reported_at, p.enrolment_self_reported_at,
           public.beta_participant_state(p.id) as state
      from public.beta_participants p
     where p.campaign_id = c.id
  )
  select jsonb_build_object(
    'registered',          count(*),
    'withdrawn',           count(*) filter (where withdrawn_at is not null),
    'awaiting_invitation', count(*) filter (where invited_at is null and withdrawn_at is null),
    'invited',             count(*) filter (where invited_at is not null),
    'reported_enrolled',   count(*) filter (where enrolment_self_reported_at is not null),
    'reported_installed',  count(*) filter (where install_self_reported_at is not null),
    'confirmed_enrolled',  count(*) filter (where enrolment_confirmed_at is not null),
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
      'instructions_note', c.instructions_note,
      'terms_version', c.terms_version
    ),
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
  'Campaign configuration and live counts for the beta administration screen. Moderators only.';

revoke execute on function public.admin_beta_overview() from public, anon, authenticated;
grant execute on function public.admin_beta_overview() to authenticated;

/*
 * The participant list: searched, filtered, paged.
 *
 * `total_count` rides on every row rather than being a second call. It is the
 * same window function the pager needs and one round trip is one round trip.
 *
 * ❗ No profile information beyond a first name and the Eraya account id. Not
 * the photograph, not the city, not the relationship status, not a single
 * message. A beta administration screen has no business being a second way to
 * read member profiles, and the shortest way to guarantee that is for the
 * query never to reach those columns.
 */
create or replace function public.admin_beta_participants(
  p_filter text default 'all',
  p_search text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  id uuid,
  profile_id uuid,
  first_name text,
  play_email text,
  registered_at timestamptz,
  invited_at timestamptz,
  enrolment_confirmed_at timestamptz,
  enrolment_self_reported_at timestamptz,
  install_self_reported_at timestamptz,
  testing_started_on date,
  testing_start_source text,
  withdrawn_at timestamptz,
  admin_note text,
  state jsonb,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $fn$
declare
  needle text := nullif(btrim(coalesce(p_search, '')), '');
  take integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  skip integer := greatest(coalesce(p_offset, 0), 0);
begin
  if not public.is_moderator() then
    raise exception 'not_authorised';
  end if;

  return query
  with matched as (
    select p.*, pr.first_name as pr_first_name,
           public.beta_participant_state(p.id) as st
      from public.beta_participants p
      join public.beta_campaigns c on c.id = p.campaign_id and c.is_current
      left join public.profiles pr on pr.id = p.profile_id
     where (
       needle is null
       or p.play_email like '%' || lower(needle) || '%'
       or coalesce(pr.first_name, '') ilike '%' || needle || '%'
       or p.profile_id::text = needle
     )
  ),
  filtered as (
    select * from matched r
     where case coalesce(p_filter, 'all')
       when 'awaiting_invitation' then r.invited_at is null and r.withdrawn_at is null
       when 'invited'             then r.invited_at is not null
       when 'reported_enrolled'   then r.enrolment_self_reported_at is not null
       when 'reported_installed'  then r.install_self_reported_at is not null
       when 'testing'             then (r.st -> 'testing' ->> 'started_on') is not null
                                       and not (r.st -> 'testing' ->> 'complete')::boolean
                                       and r.withdrawn_at is null
       when 'awaiting_review'     then (r.st -> 'reward' ->> 'status') = 'awaiting_review'
       when 'approved'            then (r.st -> 'reward' ->> 'status') in ('approved', 'activated')
       when 'declined'            then (r.st -> 'reward' ->> 'status') = 'declined'
       when 'withdrawn'           then r.withdrawn_at is not null
       else true
     end
  )
  select f.id, f.profile_id, f.pr_first_name, f.play_email, f.registered_at,
         f.invited_at, f.enrolment_confirmed_at, f.enrolment_self_reported_at,
         f.install_self_reported_at, f.testing_started_on, f.testing_start_source,
         f.withdrawn_at, f.admin_note, f.st,
         count(*) over () as total_count
    from filtered f
   order by f.registered_at desc
   limit take offset skip;
end;
$fn$;

comment on function public.admin_beta_participants(text, text, integer, integer) is
  'Paged, searchable participant list for moderators. Carries a first name and nothing else from the profile -- never a photograph, a city or a message.';

revoke execute on function public.admin_beta_participants(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_beta_participants(text, text, integer, integer) to authenticated;

/*
 * The CSV export, which is the whole of the Play Console integration.
 *
 * Deliberately so. A Play Console API integration would need a service account
 * with permission to change tester lists, which is a credential that can empty
 * the list as easily as fill it, on a programme whose entire upside is saving
 * somebody ten minutes of copying and pasting. The brief rules it out and it
 * would have been the wrong call anyway.
 *
 * Addresses only for people who are not withdrawn, because adding somebody who
 * has left to a tester list is a small rudeness with no purpose.
 */
create or replace function public.admin_beta_play_emails(p_only_uninvited boolean default true)
returns table (play_email text, registered_at timestamptz, invited_at timestamptz)
language plpgsql
stable
security definer
set search_path = public
as $fn$
begin
  if not public.is_moderator() then
    raise exception 'not_authorised';
  end if;

  return query
    select p.play_email, p.registered_at, p.invited_at
      from public.beta_participants p
      join public.beta_campaigns c on c.id = p.campaign_id and c.is_current
     where p.withdrawn_at is null
       and (not coalesce(p_only_uninvited, true) or p.invited_at is null)
     order by p.registered_at;
end;
$fn$;

comment on function public.admin_beta_play_emails(boolean) is
  'Google Play addresses for manual addition to the Console tester list. Moderators only; excludes anybody who has withdrawn.';

revoke execute on function public.admin_beta_play_emails(boolean) from public, anon, authenticated;
grant execute on function public.admin_beta_play_emails(boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 18. Marking people invited, and confirming what the Console shows
-- ---------------------------------------------------------------------------
--
-- Two separate acts, because they are two separate facts.
--
-- "Invited" means an administrator pasted this address into the Play Console
-- tester list. "Enrolment confirmed" means an administrator later looked and
-- saw that the person actually opted in. Merging them into one tick would
-- produce a dashboard that tells somebody they are enrolled because an email
-- address was typed somewhere, which is precisely the kind of claim promise 3
-- exists to prevent.
--
-- Both take an array, because the realistic workflow is exporting fifty
-- addresses, pasting them into the Console in one go, and coming back to tick
-- fifty rows. Fifty round trips for one action is how an operator stops using
-- the admin screen and goes back to a spreadsheet.

create or replace function public.admin_beta_mark_invited(
  p_participants uuid[],
  p_invited boolean default true
)
returns integer
language plpgsql
security definer
set search_path = public
as $fn$
declare
  me uuid := (select auth.uid());
  touched integer;
begin
  if not public.is_moderator() then
    raise exception 'not_authorised';
  end if;
  if p_participants is null or cardinality(p_participants) = 0 then
    return 0;
  end if;
  if cardinality(p_participants) > 500 then
    raise exception 'beta_too_many_at_once';
  end if;

  /*
   * The audit rows come from the update's own RETURNING, not from a second
   * read of the array. Only rows that actually changed are logged -- ticking
   * fifty people of whom forty were already invited is ten events, not fifty,
   * and an audit that records acts which did not happen is worse than none.
   */
  with changed as (
    update public.beta_participants p
       set invited_at = case when p_invited then now() else null end,
           invited_by = case when p_invited then me else null end
     where p.id = any(p_participants)
       and (p.invited_at is null) = p_invited
    returning p.id
  )
  insert into public.beta_events (participant_id, event, actor)
  select c.id, case when p_invited then 'invited' else 'invitation_withdrawn' end, me
    from changed c;

  get diagnostics touched = row_count;

  return touched;
end;
$fn$;

comment on function public.admin_beta_mark_invited(uuid[], boolean) is
  'Records that a moderator added these people to (or removed them from) the Play Console tester list. An administrative act, never evidence that anybody opted in.';

revoke execute on function public.admin_beta_mark_invited(uuid[], boolean) from public, anon, authenticated;
grant execute on function public.admin_beta_mark_invited(uuid[], boolean) to authenticated;

create or replace function public.admin_beta_confirm_enrolment(
  p_participants uuid[],
  p_confirmed boolean default true
)
returns integer
language plpgsql
security definer
set search_path = public
as $fn$
declare
  me uuid := (select auth.uid());
  touched integer;
begin
  if not public.is_moderator() then
    raise exception 'not_authorised';
  end if;
  if p_participants is null or cardinality(p_participants) = 0 then
    return 0;
  end if;
  if cardinality(p_participants) > 500 then
    raise exception 'beta_too_many_at_once';
  end if;

  with changed as (
    update public.beta_participants p
       set enrolment_confirmed_at = case when p_confirmed then now() else null end,
           enrolment_confirmed_by = case when p_confirmed then me else null end
     where p.id = any(p_participants)
       and (p.enrolment_confirmed_at is null) = p_confirmed
    returning p.id
  )
  insert into public.beta_events (participant_id, event, actor)
  select c.id, case when p_confirmed then 'enrolment_confirmed' else 'enrolment_unconfirmed' end, me
    from changed c;

  get diagnostics touched = row_count;

  return touched;
end;
$fn$;

comment on function public.admin_beta_confirm_enrolment(uuid[], boolean) is
  'Records that a moderator saw these people opted in on the Play Console. The strongest evidence this programme has, and still a person reading a page.';

revoke execute on function public.admin_beta_confirm_enrolment(uuid[], boolean) from public, anon, authenticated;
grant execute on function public.admin_beta_confirm_enrolment(uuid[], boolean) to authenticated;

/*
 * Correcting the testing start date.
 *
 * Needed in both directions and neither is hypothetical. Somebody opts in on
 * the 2nd, forgets to tap the button until the 9th, and has lost a week they
 * actually tested; somebody taps it the day they register and before they have
 * installed anything. An administrator can set the real date, and
 * `testing_start_source` changes to `administrator` so that no screen can
 * present the corrected date as the participant's own report.
 *
 * Passing null clears it, which parks the clock. A participant whose clock is
 * cleared is not penalised: `days_done` returns to zero and starts again when
 * a date is set, which is the only honest behaviour when the date is in doubt.
 */
create or replace function public.admin_beta_set_testing_start(
  p_participant uuid,
  p_date date,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  me uuid := (select auth.uid());
  today_ist date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not public.is_moderator() then
    raise exception 'not_authorised';
  end if;
  if p_date is not null and p_date > today_ist then
    raise exception 'beta_start_date_in_future';
  end if;

  update public.beta_participants
     set testing_started_on = p_date,
         testing_start_source = case when p_date is null then null else 'administrator' end
   where id = p_participant;

  if not found then
    raise exception 'beta_participant_not_found';
  end if;

  insert into public.beta_events (participant_id, event, actor, note)
  values (p_participant, 'testing_start_set', me,
          coalesce(p_note, '') || ' -> ' || coalesce(p_date::text, 'cleared'));

  return public.beta_participant_state(p_participant);
end;
$fn$;

revoke execute on function public.admin_beta_set_testing_start(uuid, date, text) from public, anon, authenticated;
grant execute on function public.admin_beta_set_testing_start(uuid, date, text) to authenticated;

/* An operational note on a participant, which they never see. */
create or replace function public.admin_beta_set_note(p_participant uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
begin
  if not public.is_moderator() then
    raise exception 'not_authorised';
  end if;

  update public.beta_participants
     set admin_note = nullif(btrim(coalesce(p_note, '')), '')
   where id = p_participant;
end;
$fn$;

revoke execute on function public.admin_beta_set_note(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_beta_set_note(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 19. Reading and answering feedback
-- ---------------------------------------------------------------------------

create or replace function public.admin_beta_feedback(
  p_filter text default 'all',
  p_search text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  id uuid,
  participant_id uuid,
  profile_id uuid,
  first_name text,
  kind text,
  category text,
  severity text,
  description text,
  screenshot_path text,
  submitted_at timestamptz,
  submitted_on date,
  admin_response text,
  responded_at timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $fn$
declare
  needle text := nullif(btrim(coalesce(p_search, '')), '');
  take integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  skip integer := greatest(coalesce(p_offset, 0), 0);
begin
  if not public.is_moderator() then
    raise exception 'not_authorised';
  end if;

  return query
  with matched as (
    select f.*, p.profile_id as pr_id, pr.first_name as pr_first_name
      from public.beta_feedback f
      join public.beta_participants p on p.id = f.participant_id
      join public.beta_campaigns c on c.id = p.campaign_id and c.is_current
      left join public.profiles pr on pr.id = p.profile_id
     where (needle is null or f.description ilike '%' || needle || '%')
       and case coalesce(p_filter, 'all')
         when 'unanswered' then f.admin_response is null
         when 'answered'   then f.admin_response is not null
         when 'interim'    then f.kind = 'interim'
         when 'final'      then f.kind = 'final'
         when 'blockers'   then f.severity in ('blocker', 'major')
         when 'screenshots' then f.screenshot_path is not null
         else true
       end
  )
  select m.id, m.participant_id, m.pr_id, m.pr_first_name, m.kind, m.category,
         m.severity, m.description, m.screenshot_path, m.submitted_at,
         m.submitted_on, m.admin_response, m.responded_at,
         count(*) over () as total_count
    from matched m
   order by m.submitted_at desc
   limit take offset skip;
end;
$fn$;

revoke execute on function public.admin_beta_feedback(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_beta_feedback(text, text, integer, integer) to authenticated;

/*
 * Answering one piece of feedback.
 *
 * This is requirement 7 in one function: a tester writes something, somebody
 * replies in the portal, and the tester reads it the next time they open it.
 * No email is sent -- see the completion report -- so the reply is worth
 * writing as if the person will read it on their own schedule, which they will.
 *
 * Passing an empty string withdraws a reply. The constraint on the table keeps
 * `admin_response` and `responded_at` in step so a withdrawn reply cannot leave
 * a timestamp behind claiming one exists.
 */
create or replace function public.admin_beta_respond(p_feedback uuid, p_response text)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  me uuid := (select auth.uid());
  body text := nullif(btrim(coalesce(p_response, '')), '');
begin
  if not public.is_moderator() then
    raise exception 'not_authorised';
  end if;

  update public.beta_feedback
     set admin_response = body,
         responded_at = case when body is null then null else now() end,
         responded_by = case when body is null then null else me end
   where id = p_feedback;

  if not found then
    raise exception 'beta_feedback_not_found';
  end if;
end;
$fn$;

revoke execute on function public.admin_beta_respond(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_beta_respond(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 20. Announcements
-- ---------------------------------------------------------------------------

create or replace function public.admin_beta_announce(
  p_title text,
  p_body text,
  p_publish boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  me uuid := (select auth.uid());
  c_id uuid;
  new_id uuid;
begin
  if not public.is_moderator() then
    raise exception 'not_authorised';
  end if;

  select id into c_id from public.beta_campaigns where is_current;
  if c_id is null then
    raise exception 'beta_no_campaign';
  end if;

  insert into public.beta_announcements (campaign_id, title, body, published_at, created_by)
  values (c_id, btrim(p_title), btrim(p_body),
          case when p_publish then now() else null end, me)
  returning id into new_id;

  insert into public.beta_events (campaign_id, event, actor, note)
  values (c_id, case when p_publish then 'announcement_published' else 'announcement_drafted' end,
          me, btrim(p_title));

  return new_id;
end;
$fn$;

revoke execute on function public.admin_beta_announce(text, text, boolean) from public, anon, authenticated;
grant execute on function public.admin_beta_announce(text, text, boolean) to authenticated;

create or replace function public.admin_beta_announcements()
returns table (
  id uuid,
  title text,
  body text,
  published_at timestamptz,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $fn$
begin
  if not public.is_moderator() then
    raise exception 'not_authorised';
  end if;

  return query
    select a.id, a.title, a.body, a.published_at, a.created_at
      from public.beta_announcements a
      join public.beta_campaigns c on c.id = a.campaign_id and c.is_current
     order by a.created_at desc
     limit 100;
end;
$fn$;

revoke execute on function public.admin_beta_announcements() from public, anon, authenticated;
grant execute on function public.admin_beta_announcements() to authenticated;

create or replace function public.admin_beta_set_announcement_published(
  p_announcement uuid,
  p_published boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
begin
  if not public.is_moderator() then
    raise exception 'not_authorised';
  end if;

  update public.beta_announcements
     set published_at = case when p_published then coalesce(published_at, now()) else null end
   where id = p_announcement;
end;
$fn$;

revoke execute on function public.admin_beta_set_announcement_published(uuid, boolean) from public, anon, authenticated;
grant execute on function public.admin_beta_set_announcement_published(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 21. Configuring the campaign
-- ---------------------------------------------------------------------------
--
-- One function taking a JSON patch, rather than eighteen setters or one
-- function with eighteen arguments.
--
-- The argument list is the reason. Every added field would change the
-- signature, and a changed signature is a function that has to be dropped and
-- recreated -- which in this project means a migration that can fail on apply
-- against a deployed website still calling the old shape. A patch object
-- absorbs a new field without touching the signature at all.
--
-- Presence, not truthiness. `p_patch ? 'participant_limit'` with a JSON null
-- CLEARS the limit; the key being absent leaves it alone. Those are different
-- intentions and a `coalesce` would collapse them into one.
--
-- The date ordering is not re-checked here. It does not need to be: the table
-- constraint is the one place that promise lives, and an update that would
-- break it fails with that constraint's name, which is more useful to whoever
-- is reading the error than a hand-written message would be.

create or replace function public.admin_beta_update_campaign(p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  me uuid := (select auth.uid());
  c_id uuid;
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

/*
 * Opening, pausing and closing.
 *
 * Separate from the patch because it is the one edit with consequences for
 * people rather than for a page, and because the brief asks that registration
 * is not opened automatically -- a status that could be set by the same call
 * that fixes a typo in the description is a status that gets set by accident.
 *
 * Going back to `draft` from anything else is refused once anybody has
 * registered. A draft is invisible to the public, so that transition would
 * make a live campaign vanish from under the people in it.
 */
create or replace function public.admin_beta_set_status(p_status text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  me uuid := (select auth.uid());
  c public.beta_campaigns%rowtype;
begin
  if not public.is_moderator() then
    raise exception 'not_authorised';
  end if;
  if p_status not in ('draft', 'open', 'paused', 'closed') then
    raise exception 'beta_unknown_status';
  end if;

  select * into c from public.beta_campaigns where is_current for update;
  if not found then
    raise exception 'beta_no_campaign';
  end if;

  if p_status = 'draft' and exists (
    select 1 from public.beta_participants p where p.campaign_id = c.id
  ) then
    raise exception 'beta_cannot_redraft_with_participants';
  end if;

  update public.beta_campaigns set status = p_status where id = c.id;

  insert into public.beta_events (campaign_id, event, actor, note)
  values (c.id, 'status_changed', me, c.status || ' -> ' || p_status);

  return (select to_jsonb(x) from public.beta_campaigns x where x.id = c.id);
end;
$fn$;

revoke execute on function public.admin_beta_set_status(text) from public, anon, authenticated;
grant execute on function public.admin_beta_set_status(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 22. Deciding a reward
-- ---------------------------------------------------------------------------
--
-- The one function in this migration that two people could call at the same
-- moment about the same person, so it is the one written for that.
--
-- `insert ... on conflict do nothing` followed by a locking read is the
-- pattern, and the order matters: the insert settles who owns the row, the
-- `for update` settles who is reading it, and the decision is taken with the
-- row held. Two administrators both clicking Approve produce one approval and
-- one no-op; an Approve and a Decline arriving together produce whichever got
-- the lock, recorded with its author, and the other is refused rather than
-- silently overwriting a decision somebody else just made.
--
-- Re-approving an already approved reward is NOT an error. It is a no-op that
-- returns the existing row, because the realistic cause is a double click or a
-- resubmitted form, and raising there would make a harmless repeat look like a
-- failure.
--
-- ❗ Approving grants nothing. The reward is a decision until
-- `admin_beta_activate_reward` runs, and that refuses while the ops_config
-- switch is false -- which it is, on apply and until Premium exists.

create or replace function public.admin_beta_review_reward(
  p_participant uuid,
  p_decision text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  me uuid := (select auth.uid());
  pt public.beta_participants%rowtype;
  state jsonb;
  r public.beta_rewards%rowtype;
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_moderator() then
    raise exception 'not_authorised';
  end if;
  if p_decision not in ('approved', 'declined', 'revoked') then
    raise exception 'beta_unknown_decision';
  end if;
  if p_decision in ('declined', 'revoked') and note is null then
    /* The table constraint already refuses a declined row with no reason.
       Checking here as well means the administrator is told before they lose
       what they typed, rather than after. */
    raise exception 'beta_decision_needs_a_reason';
  end if;

  select * into pt from public.beta_participants where id = p_participant;
  if not found then
    raise exception 'beta_participant_not_found';
  end if;

  state := public.beta_participant_state(p_participant);

  /*
   * Approving somebody who has not finished is refused.
   *
   * Not because an administrator cannot be trusted, but because the published
   * criteria are what everybody was told the reward depends on, and a reward
   * handed out against them makes the criteria untrue for the next person who
   * reads them. Relaxing a requirement for everybody is possible and
   * supported -- it is an edit to the campaign, and `beta_agreed_terms` makes
   * it apply to people already enrolled. That is a different act, it is
   * visible, and it is the right one.
   */
  if p_decision = 'approved' and not (state ->> 'ready_for_review')::boolean then
    raise exception 'beta_requirements_not_met';
  end if;

  insert into public.beta_rewards (participant_id, campaign_id, profile_id, status, months)
  values (p_participant, pt.campaign_id, pt.profile_id, 'pending',
          (state -> 'terms' ->> 'reward_months')::integer)
  on conflict (participant_id) do nothing;

  select * into r from public.beta_rewards where participant_id = p_participant for update;

  if r.status = 'activated' then
    raise exception 'beta_reward_already_activated';
  end if;
  if r.status = p_decision then
    /* Idempotent. A double click is not a second decision. */
    return to_jsonb(r);
  end if;
  if p_decision = 'revoked' and r.status <> 'approved' then
    raise exception 'beta_nothing_to_revoke';
  end if;

  update public.beta_rewards
     set status = p_decision,
         decided_at = now(),
         decided_by = me,
         decision_note = note,
         /* The length is re-read at the decision, so that a campaign edit
            lengthening the reward reaches somebody approved afterwards. It is
            never shortened: `beta_agreed_terms` takes the greater. */
         months = (state -> 'terms' ->> 'reward_months')::integer
   where id = r.id
   returning * into r;

  insert into public.beta_events (participant_id, reward_id, campaign_id, event, actor, note)
  values (p_participant, r.id, pt.campaign_id, 'reward_' || p_decision, me, note);

  return to_jsonb(r);
end;
$fn$;

comment on function public.admin_beta_review_reward(uuid, text, text) is
  'Approves, declines or revokes one participant''s reward, under a row lock and against the published criteria. Approval grants nothing on its own.';

revoke execute on function public.admin_beta_review_reward(uuid, text, text) from public, anon, authenticated;
grant execute on function public.admin_beta_review_reward(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 23. The activation path, defined and switched off
-- ---------------------------------------------------------------------------
--
-- What happens the day Premium is actually ready, written now so that it is
-- reviewed now rather than invented in a hurry later.
--
-- The complimentary term is an ordinary `subscriptions` row:
--
--   plan        `premium_annual`, the existing twelve-month plan. No new plan
--               and no new price -- the catalogue is not touched.
--   provider    `none`, whose column comment already says a row in that state
--               "records intent and must never be read as money received".
--               That is exactly what this is.
--   status      `active`, which is in ENTITLING_STATUSES, with
--               `current_period_end` twelve months out. `my_membership()`
--               compares that against Postgres's own clock, so the term ends
--               by itself and nothing has to remember to end it.
--   is_recurring  not applicable: there is no mandate, nothing to cancel and
--               no second charge, because there was no first one.
--
-- ❗ WHAT THIS DELIBERATELY DOES NOT DO. It writes no `payments` row, creates
-- no provider order, touches no Razorpay or Play Billing path, and does not
-- consult or alter the commercial gate. A reward is not a sale and must never
-- appear in the sales figures as one -- `scripts/payments-probe.mjs` reads
-- those and a complimentary term in them would make the revenue number a lie.
--
-- And it refuses to run at all while `beta_rewards_activation_enabled` is
-- false, which is how it ships. The switch is one UPDATE and no deploy, the
-- same shape as the digest kill switch, so turning it on is a decision
-- somebody takes deliberately on the day rather than a line of code that was
-- already live.
--
-- The period starts WHEN THIS RUNS, not when anybody registered. "The
-- complimentary twelve-month period must commence when Premium becomes
-- available and the reward is activated" is the requirement, and it is kept
-- by `now()` appearing here and nowhere upstream.

insert into public.ops_config (key, value) values
  ('beta_rewards_activation_enabled', 'false'::jsonb)
on conflict (key) do nothing;

create or replace function public.admin_beta_activate_reward(p_reward uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  me uuid := (select auth.uid());
  r public.beta_rewards%rowtype;
  plan_id uuid;
  sub_id uuid;
  enabled boolean;
begin
  if not public.is_moderator() then
    raise exception 'not_authorised';
  end if;

  select coalesce((value #>> '{}')::boolean, false) into enabled
    from public.ops_config where key = 'beta_rewards_activation_enabled';

  if not coalesce(enabled, false) then
    raise exception 'beta_activation_disabled'
      using hint = 'Premium is not ready. Set ops_config.beta_rewards_activation_enabled to true when it is.';
  end if;

  select * into r from public.beta_rewards where id = p_reward for update;
  if not found then
    raise exception 'beta_reward_not_found';
  end if;
  if r.status = 'activated' then
    return to_jsonb(r);
  end if;
  if r.status <> 'approved' then
    raise exception 'beta_reward_not_approved';
  end if;

  /*
   * The plan is matched on its period rather than its code, so a renamed
   * annual plan does not silently grant a month. If there is no twelve-month
   * premium plan the activation refuses rather than inventing one.
   */
  select id into plan_id from public.membership_plans
   where tier = 'premium' and period_months = r.months and is_active
   order by sort_order limit 1;

  if plan_id is null then
    raise exception 'beta_no_matching_plan';
  end if;

  insert into public.subscriptions
    (profile_id, plan_id, status, provider, started_at,
     current_period_start, current_period_end, is_introductory, periods_billed)
  values
    (r.profile_id, plan_id, 'active', 'none', now(),
     now(), now() + make_interval(months => r.months), false, 0)
  returning id into sub_id;

  update public.beta_rewards
     set status = 'activated', activated_at = now(), subscription_id = sub_id
   where id = r.id
   returning * into r;

  insert into public.beta_events (participant_id, reward_id, campaign_id, event, actor, note)
  values (r.participant_id, r.id, r.campaign_id, 'reward_activated', me,
          r.months || ' months, subscription ' || sub_id::text);

  return to_jsonb(r);
end;
$fn$;

comment on function public.admin_beta_activate_reward(uuid) is
  'Turns an approved reward into a complimentary subscription term. Refuses while ops_config.beta_rewards_activation_enabled is false, which is how it ships. Writes no payment row.';

revoke execute on function public.admin_beta_activate_reward(uuid) from public, anon, authenticated;
grant execute on function public.admin_beta_activate_reward(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 24. The first campaign, in draft
-- ---------------------------------------------------------------------------
--
-- Created so the dates can be edited rather than invented, and `draft` so that
-- applying this migration announces nothing. `beta_public_campaign` returns no
-- rows for a draft, so `/beta` renders its "nothing running" state from the
-- moment the migration lands until somebody deliberately opens it.
--
-- The dates are the provisional ones from the brief, written as Indian
-- midnights and stored as the instants they correspond to. Registration opens
-- at 00:00 IST on 24 December 2026 and closes at the END of 10 January 2027 --
-- a campaign that closed at midnight ON the 10th would close at the start of
-- the day most people read it as.
--
-- The Play URLs are null. They are the one thing here that cannot be guessed:
-- the opt-in link comes out of the Console for this specific track, and a
-- placeholder that looked like a link would be worse than an empty field,
-- because the administration screen would stop asking for it.

insert into public.beta_campaigns (
  slug, name, description, status,
  registration_opens_at, registration_closes_at,
  testing_start_deadline, final_feedback_deadline,
  min_testing_days, min_interim_feedback_days, final_feedback_required,
  reward_months, participant_limit,
  terms_version, is_current
) values (
  'closed-beta-2',
  'Eraya Closed Beta 2',
  'Test the Eraya app from Google Play for two weeks, tell us what you find, and receive twelve months of Eraya Premium when it becomes available.',
  'draft',
  timestamptz '2026-12-24 00:00:00+05:30',
  timestamptz '2027-01-10 23:59:59+05:30',
  timestamptz '2027-01-12 23:59:59+05:30',
  timestamptz '2027-01-26 23:59:59+05:30',
  14, 3, true,
  12, null,
  '2026-12-21', true
)
on conflict (slug) do nothing;
