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
-- 3. ERAYA CANNOT SEE GOOGLE PLAY. There is no Play Console API here and
--    there is not going to be one -- and, more to the point, the Console
--    itself does not hold the fact this programme would most like to know.
--    Testing -> Closed testing -> Testers reports HOW MANY testers are opted
--    in. It does not say which. There is no per-tester opt-in status to read
--    on any screen, with or without an API.
--
--    So the schema keeps FIVE different kinds of knowledge apart and never
--    merges them into one confident "enrolled" boolean:
--
--      invited_at                   an administrator added this address to
--                                   the Play tester list. An act. ❗ Being on
--                                   the list is not being opted in.
--      enrolment_self_reported_at   the participant says they opted in
--      install_self_reported_at     the participant says they installed it
--      evidence_reviewed_at         an administrator looked at evidence the
--                                   PARTICIPANT supplied and judged it good
--      observed activity            read live from `product_events`: days the
--                                   app was opened, split by platform, inside
--                                   the testing window. Evidence of USE --
--                                   never of opt-in, and never of where an
--                                   Android build came from.
--
--    The one Console figure that exists is an aggregate, and it lives on the
--    campaign as `play_optin_count` with the moment it was read. It is never
--    divided across participants. Every screen names the source of every
--    fact. "Remain opted in for 14 consecutive days" is a requirement Eraya
--    asks people to honour and verifies only as far as it honestly can.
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
   * ❗ The ONE number the Play Console actually shows about testers.
   *
   * Google's requirement for production access is twelve testers opted in
   * continuously for fourteen days, and the Console reports that as an
   * AGGREGATE under Testing -> Closed testing -> Testers. It does not tell a
   * developer WHICH addresses are opted in; there is no per-tester status to
   * read, and no API here to read one with.
   *
   * So the campaign stores the aggregate, with the moment it was read and who
   * read it, and the programme never asks an administrator to perform a
   * per-person check the Console cannot support. This number is about the
   * CAMPAIGN. Nothing joins it to a participant row and nothing may: dividing
   * an aggregate across individuals is exactly the invention this schema
   * exists to prevent.
   */
  play_optin_count integer check (play_optin_count is null or play_optin_count >= 0),
  play_optin_count_at timestamptz,
  play_optin_count_by uuid,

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

comment on column public.beta_campaigns.play_optin_count is
  'The AGGREGATE number of opted-in testers the Play Console reported, as read by a moderator. The Console shows no per-tester opt-in status, so this is never divided across participants.';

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
   * Where this person came from, as a CLOSED LIST.
   *
   * `/beta-testers?source=instagram` sets a first-party cookie, and
   * `beta_register` narrows whatever arrives to one of the values below --
   * anything else becomes `unknown` rather than being stored. That narrowing
   * is the whole design: a free-text column fed from a query string is an
   * open write channel into the database from a link anybody can edit, and
   * the thing it would collect is not analytics but whatever somebody typed.
   *
   * Adding a channel is one value in this check and one in the web
   * allowlist. Refusing to add one costs an `unknown`, which is honest.
   */
  recruitment_source text not null default 'unknown'
    check (recruitment_source in (
      'instagram', 'website', 'invite', 'whatsapp', 'email', 'other', 'unknown'
    )),

  /*
   * When their Eraya account was created, snapshot at registration.
   *
   * Copied from `profiles.created_at`, which is written by the
   * `after insert on auth.users` trigger and so is the moment of signup
   * rather than of anything later. Snapshot rather than joined because the
   * classification below is a fact about the registration, and a derived
   * number that silently changes meaning when a campaign's dates are edited
   * is not a fact.
   *
   * ❗ Nothing is written back to `profiles`. The programme records what it
   * observed about an account; it does not annotate the account.
   */
  account_created_at timestamptz not null default now(),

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

  /*
   * What an administrator did: added this address to the Play tester list.
   *
   * ❗ This is NOT evidence that anybody opted in. Google Play's tester list
   * is a list of addresses a developer typed; the person at that address may
   * never open the link. The column is named for the act, not for a state.
   */
  invited_at timestamptz,
  invited_by uuid,

  /*
   * What an administrator reviewed: evidence the PARTICIPANT supplied.
   *
   * ❗ This used to be called `enrolment_confirmed_at`, described as a
   * moderator reading the Play Console and seeing that this person had opted
   * in. The Console does not support that. Testing -> Closed testing ->
   * Testers reports how MANY testers are opted in; it does not say which
   * addresses they are, and there is no API here to ask. A column whose
   * meaning depended on a screen that does not exist would have been the
   * exact failure the rest of this schema is arranged to avoid -- a claim
   * Eraya cannot stand behind, rendered as a confirmation.
   *
   * What it means now: a moderator looked at something the participant sent
   * -- a screenshot of Play's "You're a tester" page, the app's build
   * information, a reply -- and judged it good. A human judgement about
   * supplied evidence, recorded as that and labelled as that on both screens.
   * The campaign's `play_optin_count` carries the only Console figure there
   * is, and it is an aggregate.
   */
  evidence_reviewed_at timestamptz,
  evidence_reviewed_by uuid,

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

  /*
   * Leaving.
   *
   * Set by `beta_withdraw` when a participant stops, and by
   * `admin_beta_set_withdrawn` when a moderator records or reverses one.
   * `withdrawn_source` says which, for the same reason `testing_start_source`
   * exists: a screen must never present an administrator's act as the
   * participant's own decision.
   *
   * ❗ Withdrawing does NOT delete anything and does not touch `beta_rewards`.
   * A reward already approved or activated survives, because it was earned
   * before the person left and taking it back would be a penalty for leaving
   * that the terms do not provide for.
   */
  withdrawn_at timestamptz,
  withdrawn_source text
    check (withdrawn_source in ('participant', 'administrator')),

  /* Operational. Never shown to the participant, and excluded from the
     column-level grant that lets them read their own row. */
  admin_note text check (length(admin_note) <= 4000),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint beta_participants_start_has_source check (
    (testing_started_on is null) = (testing_start_source is null)
  ),

  constraint beta_participants_withdrawal_has_source check (
    (withdrawn_at is null) = (withdrawn_source is null)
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

comment on column public.beta_participants.recruitment_source is
  'Which campaign link brought them, narrowed to a closed list by beta_register. Never free text, and never written back to the profile.';

comment on column public.beta_participants.account_created_at is
  'profiles.created_at, snapshot at registration. The only input to the existing-versus-new classification, which is derived and never stored.';

comment on column public.beta_participants.evidence_reviewed_at is
  'A moderator reviewed evidence the PARTICIPANT supplied. Not a Play Console check: the Console reports an aggregate opted-in count and no per-tester status.';

comment on column public.beta_participants.withdrawn_at is
  'When they left. Rewards already approved or activated are deliberately untouched by withdrawal.';

create index beta_participants_campaign_idx
  on public.beta_participants (campaign_id, registered_at desc);

create index beta_participants_profile_idx
  on public.beta_participants (profile_id);

create index beta_participants_awaiting_invite_idx
  on public.beta_participants (campaign_id, registered_at)
  where invited_at is null and withdrawn_at is null;

/* The admin list filters and groups by source; at campaign scale this is a
   convenience rather than a necessity, and it costs one small index. */
create index beta_participants_source_idx
  on public.beta_participants (campaign_id, recruitment_source);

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
  'Append-only audit of every act in the programme -- administrative, and the two a participant can take (registering, withdrawing). Operations data: RLS on, no policies, no grants -- service role and definer functions only.';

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
 * `play_optin_count` and its two companions are withheld as well.
 *
 * Not secret, and not granted either. It is an operational reading of
 * Google's Console taken on a particular morning, and a stranger finding it
 * on a public page would read it as how many testers Eraya has today -- which
 * is not what it says. `admin_beta_overview` is where it belongs.
 */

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
  invited_at, evidence_reviewed_at,
  testing_started_on, testing_start_source,
  withdrawn_at, withdrawn_source,
  recruitment_source, account_created_at,
  created_at, updated_at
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
-- 11. Observed activity, inside the testing window and nowhere else
-- ---------------------------------------------------------------------------
--
-- Read live from `product_events`, never stored on the participant row.
--
-- This is the weakest of the five kinds of evidence and the schema must not
-- let it look like one of the stronger ones. `session_opened` is written at
-- most once per member per platform per UTC day by whichever client they
-- opened, so a count of them is a count of DAYS THE APP WAS OPENED -- which is
-- evidence of use and says nothing at all about whether somebody is still
-- opted in to the Play track, which build they are running, or where they
-- got it. ❗ In particular an `android` row is NOT evidence of a Google Play
-- installation: the same build opens the same way whether it came from Play
-- or from the APK this website has served since v0.1.4, and nothing in the
-- event distinguishes them.
--
-- It is here because "do not manufacture testing progress" cuts both ways: a
-- dashboard that showed only self-reports would be no more honest than one
-- that invented a number. This is the one real signal Eraya has, labelled as
-- what it is.
--
-- ---------------------------------------------------------------------------
-- Three rules, each of which the first version of this function broke
-- ---------------------------------------------------------------------------
--
-- 1. ❗ NO WINDOW, NO COUNT. `p_from is null` used to mean "count everything",
--    so a member who had been using Eraya since September and registered
--    yesterday was shown ninety days of testing activity against a programme
--    they had not started. Historical use is not programme participation. A
--    null start date now returns zeroes -- the clock has not started, so
--    there is nothing in the window to count.
--
-- 2. ❗ THE WINDOW CLOSES. Activity is bounded above by the participant's own
--    final deadline, so a count read in March does not keep growing against a
--    campaign that ended in January.
--
-- 3. ❗ ONE DAY IS ONE DAY. `days` is DISTINCT CALENDAR DAYS over every
--    platform together, not the sum of the per-platform counts. Somebody who
--    opens the Android app and the website on the same Tuesday has tested on
--    one day, and adding the two buckets would have told them two.
--
-- Platform attribution is reported where the client supplied one. `android`,
-- `ios` and `web` are the three `record_session_open` narrows to; anything
-- else it stores as NULL, which is counted here as `unattributed` rather than
-- quietly folded into one of the named buckets.
--
-- Days are UTC days, because that is what the deduplication index is built on
-- (`product_events_one_session_per_day_idx`, three-argument `date_trunc`).
-- Re-bucketing into Indian days here would produce a number that disagrees
-- with every other engagement figure in the product and, worse, could count
-- one event twice at the boundary.

create or replace function public.beta_observed_activity(
  p_profile uuid,
  p_from date,
  p_to timestamptz
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $fn$
  with window_bounds as (
    select
      case when p_from is null then null
           else (p_from::timestamp at time zone 'Asia/Kolkata') end as starts_at,
      p_to as ends_at
  ),
  inside as (
    select
      (e.occurred_at at time zone 'UTC')::date as on_day,
      e.platform,
      e.occurred_at
    from public.product_events e, window_bounds w
    where w.starts_at is not null
      and e.actor = p_profile
      and e.event = 'session_opened'
      and e.occurred_at >= w.starts_at
      and (w.ends_at is null or e.occurred_at <= w.ends_at)
  )
  select jsonb_build_object(
    /* Rule 3: one row per distinct day, however many platforms made it. */
    'days',          (select count(distinct on_day) from inside),
    'android_days',  (select count(distinct on_day) from inside where platform = 'android'),
    'web_days',      (select count(distinct on_day) from inside where platform = 'web'),
    'ios_days',      (select count(distinct on_day) from inside where platform = 'ios'),
    'unattributed_days',
                     (select count(distinct on_day) from inside where platform is null),
    'last_seen_at',  (select max(occurred_at) from inside),
    'window_from',   (select starts_at from window_bounds),
    'window_to',     (select ends_at from window_bounds)
  );
$fn$;

comment on function public.beta_observed_activity(uuid, date, timestamptz) is
  'Distinct days this member opened Eraya INSIDE the testing window, split by platform. Zero before the clock starts. Evidence of use -- never of Play opt-in, and never of where the Android build came from.';

revoke execute on function public.beta_observed_activity(uuid, date, timestamptz) from public, anon, authenticated;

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
-- dashboard renders that source as words -- "you told us", "we added you to
-- the list", "we looked at what you sent", "we have seen the app open" --
-- because the difference is the whole of promise 3.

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
     *   invited_at            an administrator added this address to the
     *                         Play tester list. An act, not a state, and no
     *                         evidence whatever that the person opted in.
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
  p_terms_version text,
  p_source text default null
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
  joined_at timestamptz;
  /*
   * ❗ NARROWED, never stored as given.
   *
   * `p_source` arrives from a query string by way of a cookie, which is to
   * say from a link anybody can edit. It is matched against the closed list
   * and anything else -- a typo, a tracking blob, a hundred kilobytes of
   * someone's idea of a joke -- becomes `unknown`. Refusing the registration
   * instead would let an edited link lock somebody out of the programme;
   * storing it as given would make the column an open write channel.
   */
  source text := case
    when lower(btrim(coalesce(p_source, ''))) in
      ('instagram', 'website', 'invite', 'whatsapp', 'email', 'other')
    then lower(btrim(p_source))
    else 'unknown'
  end;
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
  select p.account_kind, p.suspended_at, p.created_at
    into kind, suspended, joined_at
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
    agreed_final_feedback, agreed_reward_months, agreed_final_deadline,
    recruitment_source, account_created_at
  )
  values (
    c.id, me, email,
    true, true, true,
    c.terms_version,
    c.min_testing_days, c.min_interim_feedback_days,
    c.final_feedback_required, c.reward_months, c.final_feedback_deadline,
    source, coalesce(joined_at, now())
  )
  returning id into new_id;

  insert into public.beta_events (campaign_id, participant_id, event, actor, note)
  values (c.id, new_id, 'registered', me, 'source=' || source);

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

comment on function public.beta_register(text, boolean, boolean, boolean, text, text) is
  'Registers the caller for the current campaign. Enforces the window, the status, the confirmations, the terms version and the participant limit, all server-side and under a row lock. The recruitment source is narrowed to a closed list.';

revoke execute on function public.beta_register(text, boolean, boolean, boolean, text, text) from public, anon, authenticated;
grant execute on function public.beta_register(text, boolean, boolean, boolean, text, text) to authenticated;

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
-- 14b. Leaving the programme
-- ---------------------------------------------------------------------------
--
-- The terms have always said "you can stop at any time". Until this function
-- there was no way to do it that did not involve deleting an Eraya account,
-- which is a wildly disproportionate exit: somebody who no longer wants to
-- test an app is not somebody who wants to leave the product.
--
-- What withdrawing does and does not do:
--
--   DOES   stop the programme asking anything further. `beta_report_step` and
--          `beta_submit_feedback` already refuse a withdrawn participant, and
--          `ready_for_review` is already false for one, so nothing incomplete
--          can turn into a reward afterwards.
--   DOES   take them out of the uninvited export, so Eraya stops adding them
--          to Google's tester list.
--   DOES   free a place when the campaign has a participant limit -- the
--          count in `beta_register` excludes withdrawals.
--   NOT    delete the registration, the feedback or the screenshots. What
--          they already told Eraya is still useful and is still theirs to
--          remove by deleting the account, which is the existing, tested
--          exit and is unchanged.
--   NOT    touch `beta_rewards`. ❗ A reward already approved or activated
--          survives withdrawal untouched. It was earned before they left;
--          revoking it would be a penalty for leaving that the terms do not
--          provide for, and `admin_beta_review_reward` remains the only way a
--          reward is ever taken back, with a reason, by a person.
--   NOT    remove anybody from the Google Play tester list. Eraya has no API
--          to do that and would not do it silently if it had one -- leaving
--          the closed test happens in the Play store, by the participant, and
--          both the terms and the confirmation screen say so.
--
-- `p_confirm` has to be true. Not ceremony: this is the one destructive thing
-- a participant can do to their own standing in the programme, and a bare
-- no-argument call that any mis-wired button could make is exactly how
-- somebody loses a fortnight's credit to a double tap.

create or replace function public.beta_withdraw(p_confirm boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  me uuid := (select auth.uid());
  pt public.beta_participants%rowtype;
begin
  if me is null then
    raise exception 'beta_not_signed_in';
  end if;
  if p_confirm is not true then
    raise exception 'beta_withdrawal_not_confirmed';
  end if;

  /*
   * The lock first, so two taps -- or a tap and an administrator's correction
   * arriving together -- cannot both decide what `withdrawn_at` means.
   */
  select p.* into pt from public.beta_participants p
    join public.beta_campaigns c on c.id = p.campaign_id
   where p.profile_id = me and c.is_current
   for update of p;

  if not found then
    raise exception 'beta_not_registered';
  end if;

  /* Idempotent. Withdrawing twice is one withdrawal, and the second is not a
     failure worth showing somebody who has already left. */
  if pt.withdrawn_at is not null then
    return public.beta_participant_state(pt.id);
  end if;

  update public.beta_participants
     set withdrawn_at = now(),
         withdrawn_source = 'participant'
   where id = pt.id;

  insert into public.beta_events (campaign_id, participant_id, event, actor, note)
  values (pt.campaign_id, pt.id, 'withdrew', me, 'participant');

  return public.beta_participant_state(pt.id);
end;
$fn$;

comment on function public.beta_withdraw(boolean) is
  'The caller leaves the programme. Requires an explicit confirmation, keeps every reward already approved or activated, deletes nothing, and removes nobody from Google Play.';

revoke execute on function public.beta_withdraw(boolean) from public, anon, authenticated;
grant execute on function public.beta_withdraw(boolean) to authenticated;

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
     *
     * ❗ `testing.complete` is now FULL DAYS ELAPSED from the recorded
     * commencement date -- fourteen of them, by default -- not fourteen
     * calendar days touched. Somebody who started on the 1st cannot file
     * this on the 14th. There is no second copy of that arithmetic anywhere.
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
    select p.id, p.invited_at, p.evidence_reviewed_at, p.withdrawn_at,
           p.install_self_reported_at, p.enrolment_self_reported_at,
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
  p_offset integer default 0,
  p_source text default null
)
returns table (
  id uuid,
  profile_id uuid,
  first_name text,
  play_email text,
  registered_at timestamptz,
  invited_at timestamptz,
  evidence_reviewed_at timestamptz,
  enrolment_self_reported_at timestamptz,
  install_self_reported_at timestamptz,
  testing_started_on date,
  testing_start_source text,
  withdrawn_at timestamptz,
  withdrawn_source text,
  recruitment_source text,
  account_created_at timestamptz,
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
  /* Narrowed the same way `beta_register` narrows it, so a crafted filter
     value cannot become a `like` pattern or an unindexed scan. */
  source text := case
    when lower(btrim(coalesce(p_source, ''))) in
      ('instagram', 'website', 'invite', 'whatsapp', 'email', 'other', 'unknown')
    then lower(btrim(p_source))
    else null
  end;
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
       and (source is null or p.recruitment_source = source)
  ),
  filtered as (
    select * from matched r
     where case coalesce(p_filter, 'all')
       when 'awaiting_invitation' then r.invited_at is null and r.withdrawn_at is null
       when 'invited'             then r.invited_at is not null
       when 'reported_enrolled'   then r.enrolment_self_reported_at is not null
       when 'reported_installed'  then r.install_self_reported_at is not null
       when 'evidence_reviewed'   then r.evidence_reviewed_at is not null
       when 'existing_accounts'   then (r.st -> 'recruitment' ->> 'account_origin') = 'existing'
       when 'new_accounts'        then (r.st -> 'recruitment' ->> 'account_origin')
                                       in ('joined_to_register', 'joined_during_campaign')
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
         f.invited_at, f.evidence_reviewed_at, f.enrolment_self_reported_at,
         f.install_self_reported_at, f.testing_started_on, f.testing_start_source,
         f.withdrawn_at, f.withdrawn_source,
         f.recruitment_source, f.account_created_at,
         f.admin_note, f.st,
         count(*) over () as total_count
    from filtered f
   order by f.registered_at desc
   limit take offset skip;
end;
$fn$;

comment on function public.admin_beta_participants(text, text, integer, integer, text) is
  'Paged, searchable, source-filterable participant list for moderators. Carries a first name and nothing else from the profile -- never a photograph, a city or a message.';

revoke execute on function public.admin_beta_participants(text, text, integer, integer, text) from public, anon, authenticated;
grant execute on function public.admin_beta_participants(text, text, integer, integer, text) to authenticated;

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
-- tester list. ❗ That is all it means. Being on Google's tester list is not
-- being opted in to the test: the list is addresses a developer typed, and
-- the person at the address may never follow the link. Merging the two into
-- one tick would produce a dashboard telling somebody they are enrolled
-- because an email address was typed somewhere, which is precisely the kind
-- of claim promise 3 exists to prevent.
--
-- "Evidence reviewed" is the second act, and it is about something the
-- PARTICIPANT sent -- see the function below for why it is not, and cannot
-- be, a reading of the Play Console.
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

/*
 * ❗ This was `admin_beta_confirm_enrolment`, and what it claimed was wrong.
 *
 * It recorded "a moderator read the Play Console and saw that this person is
 * opted in". The Play Console does not offer that. Testing -> Closed testing
 * -> Testers reports HOW MANY testers are opted in -- the figure Google's own
 * twelve-testers-for-fourteen-days requirement is measured against -- and it
 * does not say which addresses they are. There is no per-tester status to
 * read, and this project has no Console API to ask one of.
 *
 * So the workflow this used to demand was impossible: an administrator was
 * being asked to tick a box against evidence that does not exist, and the
 * only ways to fill it in were to guess or to copy the self-report. Either
 * would have turned the strongest column in the schema into a laundered
 * version of the weakest.
 *
 * What it records now is a real act with real evidence behind it: a moderator
 * looked at something the PARTICIPANT supplied -- a screenshot of Play's
 * "You're a tester" page, the build information from the app, an answer in a
 * feedback thread -- and judged it good. The aggregate Console figure goes on
 * the campaign, through `admin_beta_record_play_optin_count`, where an
 * aggregate belongs.
 */
create or replace function public.admin_beta_review_evidence(
  p_participants uuid[],
  p_reviewed boolean default true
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
       set evidence_reviewed_at = case when p_reviewed then now() else null end,
           evidence_reviewed_by = case when p_reviewed then me else null end
     where p.id = any(p_participants)
       and (p.evidence_reviewed_at is null) = p_reviewed
    returning p.id
  )
  insert into public.beta_events (participant_id, event, actor)
  select c.id, case when p_reviewed then 'evidence_reviewed' else 'evidence_review_withdrawn' end, me
    from changed c;

  get diagnostics touched = row_count;

  return touched;
end;
$fn$;

comment on function public.admin_beta_review_evidence(uuid[], boolean) is
  'Records that a moderator reviewed evidence the participant supplied. NOT a Play Console check -- the Console reports only an aggregate opted-in count.';

revoke execute on function public.admin_beta_review_evidence(uuid[], boolean) from public, anon, authenticated;
grant execute on function public.admin_beta_review_evidence(uuid[], boolean) to authenticated;

/*
 * The aggregate the Console actually shows, written down.
 *
 * One number, the moment it was read, and who read it. This is how Eraya
 * tracks Google's twelve-opted-in-for-fourteen-days requirement without
 * pretending to know anything about an individual: the Console says "9
 * testers", a moderator types 9, and the admin screen can say how far off
 * production access the campaign is.
 *
 * Deliberately NOT derived from anything, and deliberately NOT joined to
 * participants. Every other number on that screen is computed from rows
 * Eraya owns; this one is a reading of somebody else's page and is labelled
 * with when it was taken, because it is stale the moment it is saved.
 */
create or replace function public.admin_beta_record_play_optin_count(p_count integer default null)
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
  if p_count is not null and p_count < 0 then
    raise exception 'beta_optin_count_negative';
  end if;

  select id into c_id from public.beta_campaigns where is_current;
  if c_id is null then
    raise exception 'beta_no_campaign';
  end if;

  update public.beta_campaigns
     set play_optin_count = p_count,
         play_optin_count_at = case when p_count is null then null else now() end,
         play_optin_count_by = case when p_count is null then null else me end
   where id = c_id;

  insert into public.beta_events (campaign_id, event, actor, note)
  values (c_id, 'play_optin_count_recorded', me,
          'Play Console aggregate: ' || coalesce(p_count::text, 'cleared'));

  return (select to_jsonb(x) from public.beta_campaigns x where x.id = c_id);
end;
$fn$;

comment on function public.admin_beta_record_play_optin_count(integer) is
  'Stores the aggregate opted-in tester count a moderator read in the Play Console, with the moment it was read. Never divided across participants.';

revoke execute on function public.admin_beta_record_play_optin_count(integer) from public, anon, authenticated;
grant execute on function public.admin_beta_record_play_optin_count(integer) to authenticated;

/*
 * Recording, or reversing, a withdrawal.
 *
 * Two real cases. Somebody writes in to say they are stopping rather than
 * finding the button; and somebody taps the button, regrets it, and has no
 * way back -- `beta_participants_one_per_member` means they cannot simply
 * register again, so without this a mis-tap would be final.
 *
 * `withdrawn_source` records which of the two happened, and reversing one
 * clears it: a screen must never show an administrator's act as the
 * participant's own decision, in either direction.
 *
 * Like `beta_withdraw`, this leaves `beta_rewards` alone in both directions.
 */
create or replace function public.admin_beta_set_withdrawn(
  p_participant uuid,
  p_withdrawn boolean,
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
begin
  if not public.is_moderator() then
    raise exception 'not_authorised';
  end if;

  select * into pt from public.beta_participants
   where id = p_participant for update;
  if not found then
    raise exception 'beta_participant_not_found';
  end if;

  if (pt.withdrawn_at is not null) = coalesce(p_withdrawn, false) then
    return public.beta_participant_state(p_participant);
  end if;

  update public.beta_participants
     set withdrawn_at = case when p_withdrawn then now() else null end,
         withdrawn_source = case when p_withdrawn then 'administrator' else null end
   where id = p_participant;

  insert into public.beta_events (campaign_id, participant_id, event, actor, note)
  values (pt.campaign_id, p_participant,
          case when p_withdrawn then 'withdrawn_by_administrator' else 'withdrawal_reversed' end,
          me, nullif(btrim(coalesce(p_note, '')), ''));

  return public.beta_participant_state(p_participant);
end;
$fn$;

comment on function public.admin_beta_set_withdrawn(uuid, boolean, text) is
  'A moderator records a withdrawal somebody reported out of band, or reverses one taken by mistake. Rewards already approved or activated are untouched either way.';

revoke execute on function public.admin_beta_set_withdrawn(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.admin_beta_set_withdrawn(uuid, boolean, text) to authenticated;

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
 * ❗ What has to be true before registration can be opened.
 *
 * Returned as a list rather than raised, so the administration screen can
 * show every outstanding item at once and disable the Open button, instead
 * of an operator discovering them one refused click at a time.
 *
 * Each one is a way the campaign would fail the people in it:
 *
 *   play_optin_url / play_install_url
 *     missing  -- the dashboard renders its steps with no links, so somebody
 *     who registers has no way to join the test and the programme asks them
 *     to do something it has not told them how to do. These cannot be
 *     guessed: both come out of the Console for this specific track.
 *
 *   testing_window_too_short
 *     The last person allowed to START testing must still be able to FINISH.
 *     Somebody commencing on `testing_start_deadline` needs
 *     `min_testing_days` full days to elapse and then has to file a final
 *     write-up before `final_feedback_deadline`. If the arithmetic does not
 *     leave room, the campaign is advertising a reward that a late
 *     registrant is mathematically unable to earn -- and they would only
 *     find out on the last day. Compared in Indian days, which is the
 *     calendar `beta_participant_state` counts in.
 *
 *   registration_window_passed
 *     Opening a campaign whose window has already closed produces a `closed`
 *     phase and a public page that says registration has ended, which is not
 *     what the operator who pressed Open meant.
 *
 * This is NOT a table constraint. `timestamptz + interval` is only STABLE --
 * day arithmetic depends on the session TimeZone -- so it cannot appear in a
 * `check`. It is enforced where the decision is taken instead.
 */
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
  'Everything that must be settled before registration may open: both Play URLs, a testing window a last-day registrant can actually finish, and a window that has not already passed.';

revoke execute on function public.beta_open_blockers(uuid) from public, anon, authenticated;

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
 *
 * And `open` is refused outright while `beta_open_blockers` has anything to
 * say. Pausing and closing are never blocked -- stopping is always allowed,
 * whatever state the configuration is in.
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
  blockers text[];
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

  /*
   * Checked inside the lock and against the row just read, so a save that
   * cleared a Play URL a moment ago cannot be raced past this.
   */
  if p_status = 'open' then
    blockers := public.beta_open_blockers(c.id);
    if cardinality(blockers) > 0 then
      raise exception 'beta_cannot_open: %', array_to_string(blockers, ', ')
        using hint = 'Settle these on the campaign before opening registration.';
    end if;
  end if;

  update public.beta_campaigns set status = p_status where id = c.id;

  insert into public.beta_events (campaign_id, event, actor, note)
  values (c.id, 'status_changed', me, c.status || ' -> ' || p_status);

  return (select to_jsonb(x) from public.beta_campaigns x where x.id = c.id);
end;
$fn$;

comment on function public.admin_beta_set_status(text) is
  'Opens, pauses or closes the current campaign. Opening is refused while beta_open_blockers has anything outstanding; pausing and closing never are.';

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
--
-- ---------------------------------------------------------------------------
-- ❗ The member who is ALREADY paying, which the first version of this broke
-- ---------------------------------------------------------------------------
--
-- It inserted a fresh `subscriptions` row unconditionally. Two things were
-- wrong with that, and the first is not subtle:
--
--   1. `subscriptions_one_live_per_profile` is a partial unique index over
--      `status in ('pending','trialing','active','past_due')`. A member with
--      any live subscription would have made that insert raise
--      `unique_violation`, and activation would have failed outright with an
--      opaque constraint name. The one participant most likely to hit it is
--      an enthusiastic existing member who bought Premium the week it opened.
--
--   2. Even had it inserted, `my_membership_for` picks the row with the
--      LATEST `current_period_end`, so a twelve-month complimentary term
--      granted on top of eight paid months would have overlapped them and
--      quietly swallowed four of the twelve. Nobody is shortened, but the
--      reward would not have been the full year it was promised as.
--
-- So the term STACKS, using the same shape `settle_payment` already uses for
-- a renewal: lock the live row, take `greatest(now(), its end)` as the base,
-- add the reward's months. A member with no live subscription gets a new
-- complimentary row; a member with one keeps every day they paid for and
-- gains the full reward on top of it.
--
-- On an existing row the update is deliberately narrow -- the end date, and
-- `status` back to `active` if a cancellation had been scheduled. It does
-- NOT rewrite `provider`, `plan_id`, `is_introductory` or `periods_billed`:
-- those describe a purchase that really happened, and overwriting them with
-- `none` would erase the fact that this member paid Eraya money.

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
  live public.subscriptions%rowtype;
  base timestamptz;
  ends_at timestamptz;
  stacked boolean := false;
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

  /*
   * The reward row is locked first and everything below is decided inside
   * that lock, so two administrators clicking Activate together produce one
   * subscription: the second waits, then reads `activated` and returns it.
   */
  select * into r from public.beta_rewards where id = p_reward for update;
  if not found then
    raise exception 'beta_reward_not_found';
  end if;
  if r.status = 'activated' then
    /* Idempotent, and the guarantee rather than a convenience -- a double
       click must not grant a second twelve months. */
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

  /*
   * The live term, if there is one, locked. Same read and same ordering as
   * `settle_payment`: two grants arriving together cannot both read the
   * same expiry and each add a year to it, which would lose one of them.
   */
  select * into live
    from public.subscriptions
   where profile_id = r.profile_id
     and status in ('pending', 'trialing', 'active', 'past_due')
   order by current_period_end desc nulls last
   limit 1
     for update;

  base := greatest(now(), coalesce(live.current_period_end, now()));
  ends_at := base + make_interval(months => r.months);

  if live.id is null then
    insert into public.subscriptions
      (profile_id, plan_id, status, provider, started_at,
       current_period_start, current_period_end, is_introductory, periods_billed)
    values
      (r.profile_id, plan_id, 'active', 'none', now(),
       now(), ends_at, false, 0)
    returning id into sub_id;
  else
    /*
     * Narrow on purpose. `provider`, `plan_id`, `is_introductory` and
     * `periods_billed` describe a purchase that happened and are not this
     * function's to rewrite. `cancel_at` is cleared because a term that has
     * just been extended by a year is not ending on the date somebody
     * scheduled before it was.
     */
    update public.subscriptions
       set status = 'active',
           current_period_end = ends_at,
           started_at = coalesce(started_at, now()),
           current_period_start = coalesce(current_period_start, now()),
           cancel_at = null,
           cancelled_at = null,
           ended_at = null
     where id = live.id
     returning id into sub_id;
    stacked := true;
  end if;

  update public.beta_rewards
     set status = 'activated', activated_at = now(), subscription_id = sub_id
   where id = r.id
   returning * into r;

  insert into public.beta_events (participant_id, reward_id, campaign_id, event, actor, note)
  values (r.participant_id, r.id, r.campaign_id, 'reward_activated', me,
          r.months || ' months to ' || ends_at::text
          || case when stacked then ', stacked onto an existing term' else ', new complimentary term' end
          || ', subscription ' || sub_id::text);

  return to_jsonb(r);
end;
$fn$;

comment on function public.admin_beta_activate_reward(uuid) is
  'Turns an approved reward into a complimentary term of the promised length, stacked on top of any existing paid term rather than overlapping it. Idempotent, gated on ops_config, and writes no payment row.';

revoke execute on function public.admin_beta_activate_reward(uuid) from public, anon, authenticated;
grant execute on function public.admin_beta_activate_reward(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 24. The first campaign, in draft
-- ---------------------------------------------------------------------------
--
-- Created so the dates can be edited rather than invented, and `draft` so that
-- applying this migration announces nothing. `beta_public_campaign` returns no
-- rows for a draft, so `/beta-testers` renders its "nothing running" state
-- from the moment the migration lands until somebody deliberately opens it.
--
-- It also cannot be opened as it stands: both Play URLs are null, so
-- `beta_open_blockers` has two entries and `admin_beta_set_status('open')`
-- refuses. That is the intended state and not an oversight -- pressing Open
-- becomes possible only after a person has pasted the two addresses out of
-- the Console.
--
-- ❗ The dates satisfy the window check by one day, deliberately. Somebody
-- starting on the last permitted day (12 January IST) completes fourteen
-- FULL days on 26 January, and the final deadline is the end of 26 January.
-- Moving `testing_start_deadline` later, or `final_feedback_deadline`
-- earlier, without moving the other will make the campaign un-openable --
-- which is the check doing its job rather than a configuration bug.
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
