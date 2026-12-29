/**
 * Prove `npm run beta:local` is measuring something.
 *
 *   npm run beta:local:mutations
 *
 * A green probe is evidence only if a red probe is reachable. This reinstates
 * the defect each control exists to prevent, one at a time, and requires the
 * probe to notice -- and to notice by failing the assertion that NAMES the
 * thing, not merely by failing somewhere. A mutation that breaks registration
 * outright fails sixty assertions and proves nothing about the rule it broke.
 *
 * ❗ Three of these are the reason the file exists, because they are the
 * defects that would be invisible:
 *
 *   * Counting the participants BEFORE taking the row lock. It reads
 *     identically, passes every static check, and over-admits only when two
 *     people register in the same instant -- which on an Instagram campaign is
 *     the normal case, not the edge.
 *
 *   * `beta_agreed_terms` returning the campaign's values instead of the
 *     kinder of the two. The snapshot columns would still be written, still be
 *     readable, and mean nothing, and the way it would show is somebody being
 *     told on day fifteen that the requirement is now twenty-one days.
 *
 *   * Granting SELECT on `beta_campaigns` rather than on its columns. The
 *     function still withholds the Play URLs, the page still looks right, and
 *     PostgREST hands them to anybody who asks. This is not hypothetical: it
 *     is what the first draft of the migration did, and §2 of the probe is
 *     what found it.
 *
 * Each mutation is applied, graded, and then the real definitions are replayed
 * from the migration itself. The probe is re-run at the end to prove the
 * restore worked, because a mutation harness that leaves the database broken
 * has turned every later run into a lie.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { isLocalTarget } from "./lib/probe-target.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIGRATION = path.join(
  root,
  "supabase/migrations/20261221100100_beta_rewards_programme.sql",
);

/*
 * The Google Group enrolment migration, replayed after the original.
 *
 * ❗ The restore has to reproduce the schema as it is NOW, not as the first
 * migration left it. Replaying only the original puts the 17-column
 * `beta_public_campaign` back over the 18-column one this migration
 * installed, and Postgres refuses that outright:
 *
 *   ERROR: cannot change return type of existing function
 *
 * which fails the restore, leaves the database half-mutated, and reports it
 * as a missed mutation. Measured here before it was fixed.
 */
const MIGRATION_GROUP = path.join(
  root,
  "supabase/migrations/20261229100100_beta_google_group_enrolment.sql",
);

/*
 * Where the group migration stops being schema and starts being data.
 *
 * Everything above this marker is `alter table ... if not exists`, `create or
 * replace function` and grants -- all safely replayable. Below it is the one
 * `update` that points the live campaign at the Google Group, and replaying
 * THAT would overwrite campaign fields a mutation is deliberately holding,
 * which is not what a function restore is for.
 */
const GROUP_DATA_FROM = "-- 10. This campaign runs on the group";

function die(...lines) {
  console.error("");
  for (const line of lines) console.error(line);
  console.error("");
  process.exit(2);
}

function childEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  delete env.ERAYA_PROBE_ALLOW_REMOTE;
  return env;
}

const npx = process.platform === "win32" ? "npx.cmd" : "npx";

const status = spawnSync(npx, ["supabase", "status", "-o", "env"], {
  cwd: root,
  encoding: "utf8",
  env: childEnv(),
  shell: process.platform === "win32",
});
if (status.status !== 0) die("The local Supabase stack is not running. `npx supabase start`.");

const parsed = {};
for (const line of (status.stdout ?? "").split(/\r?\n/)) {
  const m = /^([A-Z_0-9]+)="?([^"]*)"?$/.exec(line.trim());
  if (m) parsed[m[1]] = m[2];
}
const API_URL = parsed.API_URL;
if (!API_URL) die("Could not read API_URL from `supabase status`.");
if (!isLocalTarget(API_URL)) {
  die(`REFUSING: ${API_URL} is not localhost. This file rewrites database functions.`);
}

console.log(`local stack: ${API_URL}\n`);

function dbContainer() {
  const ps = spawnSync("docker", ["ps", "--format", "{{.Names}}"], {
    encoding: "utf8",
    env: childEnv(),
  });
  if (ps.status !== 0) die("Docker is not answering; the local stack cannot be reached.");
  const name = (ps.stdout ?? "")
    .split(/\r?\n/)
    .map((n) => n.trim())
    .find((n) => n.startsWith("supabase_db_"));
  if (!name) die("No running supabase_db_* container. `npx supabase start`.");
  return name;
}

const CONTAINER = dbContainer();

/**
 * ❗ Through `psql` inside the container, over stdin.
 *
 * `supabase db query --local -f` sends a file as a single prepared statement
 * and answers `cannot insert multiple commands into a prepared statement`,
 * which every replay below would hit.
 */
function sql(text, label) {
  const result = spawnSync(
    "docker",
    [
      "exec", "-i", CONTAINER, "psql", "-U", "postgres", "-d", "postgres",
      "-v", "ON_ERROR_STOP=1", "-q",
    ],
    { input: text, encoding: "utf8", env: childEnv() },
  );
  if (result.status !== 0) {
    die(`${label} failed to apply:`, (result.stderr || result.stdout || "").trim());
  }
}

/**
 * The real definitions, replayed from the migration itself.
 *
 * Sliced at the first function rather than regex-stripped, because everything
 * above it -- the `create table`s, the check constraints, the indexes -- is
 * not idempotent and is not what any mutation here touches.
 *
 * Two rewrites on the way through, both because Postgres has no
 * `create ... or replace` for the object in question:
 *
 *   `create trigger`  -> `create or replace trigger` (PG14+, and both this
 *                        stack and production are 17)
 *   `create policy X` -> preceded by `drop policy if exists X`
 *
 * Slicing those out instead would mean a mutation that broke a policy could
 * never be restored, which is the one thing a restore has to be able to do.
 */
const FUNCTIONS_FROM = "create or replace function public.beta_campaigns_refuse_delete";

function restore() {
  const text = fs.readFileSync(MIGRATION, "utf8");
  const at = text.indexOf(FUNCTIONS_FROM);
  if (at === -1) die(`Could not find "${FUNCTIONS_FROM}" in the migration.`);

  const replayable = text
    .slice(at)
    .replace(/\ncreate trigger /g, "\ncreate or replace trigger ")
    .replace(
      /\ncreate policy "([^"]+)"\s*\n\s*on ([A-Za-z_.]+)/g,
      (_whole, name, table) =>
        `\ndrop policy if exists "${name}" on ${table};\ncreate policy "${name}"\n  on ${table}`,
    )
    /*
     * ❗ The third rewrite, and the reason is the same as the other two:
     * Postgres has no in-place replacement for the thing being restored.
     *
     * `beta_public_campaign` RETURNS TABLE, and the group enrolment migration
     * added a column to that list. Replaying the original's 17-column
     * `create or replace` over the 18-column live version is refused with
     * 42P13 -- so the restore fails, the database is left half-mutated, and
     * the harness grades a real mutation as missed. Dropping first is safe:
     * nothing holds a dependency on this function, and the group migration
     * replayed immediately afterwards puts the current form back.
     */
    .replace(
      /\ncreate or replace function public\.beta_public_campaign\(\)/g,
      "\ndrop function if exists public.beta_public_campaign();" +
        "\ncreate function public.beta_public_campaign()",
    );

  sql(replayable, "restore");

  /*
   * Then the Google Group migration, schema only.
   *
   * A third rewrite is needed on the way through for the same class of
   * reason as the two above: the original defines `beta_public_campaign`
   * with `create or replace`, and the replay above has just reinstated its
   * 17-column form. This migration's own `drop function if exists` handles
   * that, so the slice below is replayed verbatim -- but it is sliced, to
   * stop before the campaign `update`.
   */
  const groupText = fs.readFileSync(MIGRATION_GROUP, "utf8");
  const dataAt = groupText.indexOf(GROUP_DATA_FROM);
  if (dataAt === -1) {
    die(`Could not find "${GROUP_DATA_FROM}" in the group migration.`);
  }

  sql(groupText.slice(0, dataAt), "restore (google group)");
}

/**
 * Run the probe and return its tally plus the assertions that failed.
 *
 * The probe prints `N of M assertions hold.`; a run that prints no tally
 * crashed, and a crash proves nothing either way. It must never be graded as
 * a probe that noticed -- `20261204100100` wrote that lesson down.
 */
function runProbeOnce() {
  const result = spawnSync(process.execPath, [path.join(root, "scripts/local-beta.mjs")], {
    cwd: root,
    encoding: "utf8",
    env: childEnv(),
  });
  const out = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  const tally = /(\d+) of (\d+) assertions hold\./.exec(out);
  if (!tally) return { crashed: true, failed: 0, names: [], out };

  const names = [...out.matchAll(/^ {2}FAIL {2}(.+?)(?: {2}--|$)/gm)].map((m) => m[1].trim());
  return {
    crashed: false,
    failed: Number(tally[2]) - Number(tally[1]),
    names,
    out,
  };
}

/**
 * One retry when the probe dies without a tally.
 *
 * The rule stands -- a crash proves nothing and never counts as noticing.
 * This only changes how often that verdict is reached on a run where the
 * control IS being measured: the probe is started sixteen times here, and a
 * transient local-stack fault at even one percent per start makes an
 * unreadable verdict likely over a full run. A mutation that genuinely breaks
 * the probe every time still reports CRASHED, twice, and says why.
 */
function runProbe() {
  const first = runProbeOnce();
  if (!first.crashed) return first;

  console.log("  note  the probe died without a tally; asking once more");
  const second = runProbeOnce();
  if (!second.crashed) return second;

  for (const line of second.out
    .split(/\r?\n/)
    .filter((l) => /stopped|Error|REFUS|not running/i.test(l))
    .slice(0, 3)) {
    console.log(`        ${line.trim()}`);
  }
  return second;
}

/* ------------------------------------------------------------------------ */
/* The mutations                                                             */
/* ------------------------------------------------------------------------ */
//
// Each carries the assertions it must break, by name. Matching on the name is
// the whole point: a mutation that makes the probe fail somewhere else has
// broken something other than the rule under test, and grading it as a pass
// would be the harness fooling itself.

const MUTATIONS = [
  {
    name: "the participant limit is counted before the row lock is taken",
    why: "two people registering in the same instant both see a free place, and the campaign over-admits — invisible to every static check and to any test that registers one at a time",
    expect: [
      "exactly one of the six is accepted, every time",
      "❗ the table never holds more rows than the limit allows",
    ],
    sql: `
      create or replace function public.beta_register(
        p_play_email text, p_android boolean, p_adult boolean,
        p_india boolean, p_terms_version text, p_source text default null)
      returns uuid language plpgsql security definer set search_path = public as $fn$
      declare
        me uuid := (select auth.uid());
        c public.beta_campaigns%rowtype;
        email text := lower(btrim(coalesce(p_play_email, '')));
        taken integer;
        new_id uuid;
        kind public.account_kind;
        suspended timestamptz;
      begin
        if me is null then raise exception 'beta_not_signed_in'; end if;
        if p_android is not true or p_adult is not true or p_india is not true then
          raise exception 'beta_confirmations_required';
        end if;
        if email !~ '^[^@[:space:]]+@[^@[:space:]]+\\.[^@[:space:]]+$' or length(email) > 254 then
          raise exception 'beta_play_email_invalid';
        end if;
        select p.account_kind, p.suspended_at into kind, suspended
          from public.profiles p where p.id = me;
        if kind is null then raise exception 'beta_no_profile'; end if;
        if kind <> 'member' then raise exception 'beta_not_a_member_account'; end if;
        if suspended is not null then raise exception 'beta_account_suspended'; end if;

        -- ❗ THE MUTATION: read without the lock, count, THEN lock.
        select * into c from public.beta_campaigns where is_current;
        if not found then raise exception 'beta_no_campaign'; end if;
        if public.beta_phase(c.status, c.registration_opens_at, c.registration_closes_at) <> 'open' then
          raise exception 'beta_registration_not_open';
        end if;
        if c.terms_version is distinct from btrim(coalesce(p_terms_version, '')) then
          raise exception 'beta_terms_version_mismatch';
        end if;
        if c.participant_limit is not null then
          select count(*)::integer into taken from public.beta_participants p
           where p.campaign_id = c.id and p.withdrawn_at is null;
          perform 1 from public.beta_campaigns where id = c.id for update;
          if taken >= c.participant_limit then raise exception 'beta_campaign_full'; end if;
        end if;

        insert into public.beta_participants (
          campaign_id, profile_id, play_email,
          confirmed_android, confirmed_adult, confirmed_play_india,
          accepted_terms_version,
          agreed_min_testing_days, agreed_min_interim_days,
          agreed_final_feedback, agreed_reward_months, agreed_final_deadline,
          recruitment_source, account_created_at)
        values (c.id, me, email, true, true, true, c.terms_version,
          c.min_testing_days, c.min_interim_feedback_days,
          c.final_feedback_required, c.reward_months, c.final_feedback_deadline,
          case when lower(btrim(coalesce(p_source, ''))) in
                 ('instagram','website','invite','whatsapp','email','other')
               then lower(btrim(p_source)) else 'unknown' end,
          coalesce((select pr.created_at from public.profiles pr where pr.id = me), now()))
        returning id into new_id;
        return new_id;
      exception
        when unique_violation then
          if exists (select 1 from public.beta_participants p
                      where p.campaign_id = c.id and p.profile_id = me) then
            raise exception 'beta_already_registered';
          end if;
          raise exception 'beta_play_email_taken';
      end;
      $fn$;`,
  },

  {
    name: "agreed terms come from the campaign, so a tightening reaches everybody",
    why: "the snapshot columns are still written and mean nothing; somebody is told on day fifteen that the requirement is now twenty-one days",
    expect: [
      "❗ tightening the testing and feedback requirements reaches nobody already registered",
      "❗ shortening the reward cannot shorten one already agreed",
    ],
    sql: `
      create or replace function public.beta_agreed_terms(p_participant uuid)
      returns jsonb language sql stable security definer set search_path = public as $fn$
        select jsonb_build_object(
          'min_testing_days', c.min_testing_days,
          'min_interim_days', c.min_interim_feedback_days,
          'final_feedback_required', c.final_feedback_required,
          'reward_months', c.reward_months,
          'final_deadline', c.final_feedback_deadline)
        from public.beta_participants p
        join public.beta_campaigns c on c.id = p.campaign_id
        where p.id = p_participant;
      $fn$;`,
  },

  {
    name: "agreed terms come from the snapshot alone, so a relaxation reaches nobody",
    why: "the other half of the promise: an operator who decides seven days is enough cannot give that to the people already testing, and has no way to find out",
    expect: [
      "relaxing them reaches everybody, including people who registered earlier",
      "lengthening it reaches everybody",
      "dropping the final write-up relaxes it for everybody",
    ],
    sql: `
      create or replace function public.beta_agreed_terms(p_participant uuid)
      returns jsonb language sql stable security definer set search_path = public as $fn$
        select jsonb_build_object(
          'min_testing_days', p.agreed_min_testing_days,
          'min_interim_days', p.agreed_min_interim_days,
          'final_feedback_required', p.agreed_final_feedback,
          'reward_months', p.agreed_reward_months,
          'final_deadline', p.agreed_final_deadline)
        from public.beta_participants p
        where p.id = p_participant;
      $fn$;`,
  },

  {
    name: "the terms version submitted with a registration is not checked",
    why: "a tab left open across a terms change records an acceptance of words nobody ever saw",
    expect: ["❗ a stale tab cannot record an acceptance of terms nobody saw"],
    sql: `
      create or replace function public.beta_register(
        p_play_email text, p_android boolean, p_adult boolean,
        p_india boolean, p_terms_version text, p_source text default null)
      returns uuid language plpgsql security definer set search_path = public as $fn$
      declare
        me uuid := (select auth.uid());
        c public.beta_campaigns%rowtype;
        email text := lower(btrim(coalesce(p_play_email, '')));
        taken integer;
        new_id uuid;
        kind public.account_kind;
        suspended timestamptz;
      begin
        if me is null then raise exception 'beta_not_signed_in'; end if;
        if p_android is not true or p_adult is not true or p_india is not true then
          raise exception 'beta_confirmations_required';
        end if;
        if email !~ '^[^@[:space:]]+@[^@[:space:]]+\\.[^@[:space:]]+$' or length(email) > 254 then
          raise exception 'beta_play_email_invalid';
        end if;
        select p.account_kind, p.suspended_at into kind, suspended
          from public.profiles p where p.id = me;
        if kind is null then raise exception 'beta_no_profile'; end if;
        if kind <> 'member' then raise exception 'beta_not_a_member_account'; end if;
        if suspended is not null then raise exception 'beta_account_suspended'; end if;
        select * into c from public.beta_campaigns where is_current for update;
        if not found then raise exception 'beta_no_campaign'; end if;
        if public.beta_phase(c.status, c.registration_opens_at, c.registration_closes_at) <> 'open' then
          raise exception 'beta_registration_not_open';
        end if;
        -- ❗ THE MUTATION: the terms version is accepted, whatever it says.
        if c.participant_limit is not null then
          select count(*)::integer into taken from public.beta_participants p
           where p.campaign_id = c.id and p.withdrawn_at is null;
          if taken >= c.participant_limit then raise exception 'beta_campaign_full'; end if;
        end if;
        insert into public.beta_participants (
          campaign_id, profile_id, play_email,
          confirmed_android, confirmed_adult, confirmed_play_india,
          accepted_terms_version,
          agreed_min_testing_days, agreed_min_interim_days,
          agreed_final_feedback, agreed_reward_months, agreed_final_deadline,
          recruitment_source, account_created_at)
        values (c.id, me, email, true, true, true, c.terms_version,
          c.min_testing_days, c.min_interim_feedback_days,
          c.final_feedback_required, c.reward_months, c.final_feedback_deadline,
          case when lower(btrim(coalesce(p_source, ''))) in
                 ('instagram','website','invite','whatsapp','email','other')
               then lower(btrim(p_source)) else 'unknown' end,
          coalesce((select pr.created_at from public.profiles pr where pr.id = me), now()))
        returning id into new_id;
        return new_id;
      exception
        when unique_violation then
          if exists (select 1 from public.beta_participants p
                      where p.campaign_id = c.id and p.profile_id = me) then
            raise exception 'beta_already_registered';
          end if;
          raise exception 'beta_play_email_taken';
      end;
      $fn$;`,
  },

  {
    name: "reporting an install overwrites the testing start date instead of keeping it",
    why: "a second press of the button restarts somebody's fourteen days, and nothing tells them until the deadline",
    expect: ["❗ a second install report does not restart the fourteen days"],
    sql: `
      create or replace function public.beta_report_step(p_step text)
      returns jsonb language plpgsql security definer set search_path = public as $fn$
      declare
        me uuid := (select auth.uid());
        pt public.beta_participants%rowtype;
        today_ist date := (now() at time zone 'Asia/Kolkata')::date;
      begin
        if me is null then raise exception 'beta_not_signed_in'; end if;
        if p_step not in ('enrolled', 'installed') then raise exception 'beta_unknown_step'; end if;
        select p.* into pt from public.beta_participants p
          join public.beta_campaigns c on c.id = p.campaign_id
         where p.profile_id = me and c.is_current for update of p;
        if not found then raise exception 'beta_not_registered'; end if;
        if pt.withdrawn_at is not null then raise exception 'beta_withdrawn'; end if;
        if p_step = 'enrolled' then
          update public.beta_participants
             set enrolment_self_reported_at = coalesce(enrolment_self_reported_at, now())
           where id = pt.id;
        else
          -- ❗ THE MUTATION: no coalesce. Every report restarts the clock.
          update public.beta_participants
             set install_self_reported_at = now(),
                 testing_started_on = today_ist,
                 testing_start_source = 'self_reported'
           where id = pt.id;
        end if;
        return public.beta_participant_state(pt.id);
      end;
      $fn$;`,
  },

  {
    name: "interim feedback is counted by submission rather than by distinct day",
    why: "three notes written in one sitting satisfy a three-day requirement, and the requirement stops meaning anything",
    expect: ["❗ three submissions across two days count as two days, not three"],
    sql: `
      create or replace function public.beta_participant_state(p_participant uuid)
      returns jsonb language plpgsql stable security definer set search_path = public as $fn$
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
        if not found then return null; end if;
        select * into camp from public.beta_campaigns where id = pt.campaign_id;
        terms := public.beta_agreed_terms(p_participant);
        -- ❗ THE MUTATION: count(*) rather than count(distinct submitted_on).
        select count(*)::integer into interim_days from public.beta_feedback f
         where f.participant_id = p_participant and f.kind = 'interim';
        select f.submitted_at into final_at from public.beta_feedback f
         where f.participant_id = p_participant and f.kind = 'final' limit 1;
        days_tested := case when pt.testing_started_on is null then 0
          else greatest(0, today_ist - pt.testing_started_on) end;
        testing_done := pt.testing_started_on is not null
                        and days_tested >= (terms ->> 'min_testing_days')::integer;
        interim_done := interim_days >= (terms ->> 'min_interim_days')::integer;
        final_done   := (final_at is not null)
                        or not (terms ->> 'final_feedback_required')::boolean;
        observed := public.beta_observed_activity(pt.profile_id, pt.testing_started_on,
                      (terms ->> 'final_deadline')::timestamptz);
        account_age_hours := extract(epoch from (pt.registered_at - pt.account_created_at)) / 3600.0;
        account_origin := case
          when camp.id is null then 'unknown'
          when pt.account_created_at < camp.registration_opens_at then 'existing'
          when account_age_hours <= 24 then 'joined_to_register'
          else 'joined_during_campaign' end;
        select * into reward_row from public.beta_rewards where participant_id = p_participant;
        ready := pt.withdrawn_at is null
                 and pt.install_self_reported_at is not null
                 and testing_done and interim_done and final_done;
        return jsonb_build_object(
          'participant_id', pt.id, 'campaign_id', pt.campaign_id,
          'registered_at', pt.registered_at, 'play_email', pt.play_email,
          'withdrawn_at', pt.withdrawn_at, 'withdrawn_source', pt.withdrawn_source,
          'terms', terms, 'accepted_terms_version', pt.accepted_terms_version,
          'recruitment', jsonb_build_object(
            'source', pt.recruitment_source,
            'account_created_at', pt.account_created_at,
            'account_origin', account_origin,
            'prior_account', account_origin = 'existing'),
          'self_reported', jsonb_build_object(
            'enrolled_at', pt.enrolment_self_reported_at,
            'installed_at', pt.install_self_reported_at),
          'administrator', jsonb_build_object(
            'invited_at', pt.invited_at,
            'evidence_reviewed_at', pt.evidence_reviewed_at),
          'observed', observed,
          'testing', jsonb_build_object(
            'started_on', pt.testing_started_on,
            'start_source', pt.testing_start_source,
            'days_done', days_tested,
            'days_needed', (terms ->> 'min_testing_days')::integer,
            'complete', testing_done),
          'feedback', jsonb_build_object(
            'interim_days', interim_days,
            'interim_needed', (terms ->> 'min_interim_days')::integer,
            'interim_complete', interim_done,
            'final_required', (terms ->> 'final_feedback_required')::boolean,
            'final_at', final_at,
            'final_complete', final_done,
            'final_open', testing_done and final_at is null
                          and now() <= (terms ->> 'final_deadline')::timestamptz,
            'deadline', (terms ->> 'final_deadline')::timestamptz,
            'past_deadline', now() > (terms ->> 'final_deadline')::timestamptz),
          'ready_for_review', ready,
          'reward', case when reward_row.id is null then
            jsonb_build_object('status', case when ready then 'awaiting_review' else 'not_yet' end,
                               'months', (terms ->> 'reward_months')::integer)
            else jsonb_build_object('status', reward_row.status, 'months', reward_row.months,
                               'decided_at', reward_row.decided_at, 'note', reward_row.decision_note,
                               'activated_at', reward_row.activated_at) end);
      end;
      $fn$;`,
  },

  {
    name: "a reward can be approved without the published requirements being met",
    why: "the criteria everybody was shown stop being the criteria, and the next person who reads them is being told something untrue",
    expect: ["❗ approving somebody who has not finished is refused against the published criteria"],
    sql: `
      create or replace function public.admin_beta_review_reward(
        p_participant uuid, p_decision text, p_note text default null)
      returns jsonb language plpgsql security definer set search_path = public as $fn$
      declare
        me uuid := (select auth.uid());
        pt public.beta_participants%rowtype;
        state jsonb;
        r public.beta_rewards%rowtype;
        note text := nullif(btrim(coalesce(p_note, '')), '');
      begin
        if not public.is_moderator() then raise exception 'not_authorised'; end if;
        if p_decision not in ('approved', 'declined', 'revoked') then
          raise exception 'beta_unknown_decision';
        end if;
        if p_decision in ('declined', 'revoked') and note is null then
          raise exception 'beta_decision_needs_a_reason';
        end if;
        select * into pt from public.beta_participants where id = p_participant;
        if not found then raise exception 'beta_participant_not_found'; end if;
        state := public.beta_participant_state(p_participant);
        -- ❗ THE MUTATION: the readiness gate is gone.
        insert into public.beta_rewards (participant_id, campaign_id, profile_id, status, months)
        values (p_participant, pt.campaign_id, pt.profile_id, 'pending',
                (state -> 'terms' ->> 'reward_months')::integer)
        on conflict (participant_id) do nothing;
        select * into r from public.beta_rewards where participant_id = p_participant for update;
        if r.status = 'activated' then raise exception 'beta_reward_already_activated'; end if;
        if r.status = p_decision then return to_jsonb(r); end if;
        if p_decision = 'revoked' and r.status <> 'approved' then
          raise exception 'beta_nothing_to_revoke';
        end if;
        update public.beta_rewards
           set status = p_decision, decided_at = now(), decided_by = me,
               decision_note = note,
               months = (state -> 'terms' ->> 'reward_months')::integer
         where id = r.id returning * into r;
        insert into public.beta_events (participant_id, reward_id, campaign_id, event, actor, note)
        values (p_participant, r.id, pt.campaign_id, 'reward_' || p_decision, me, note);
        return to_jsonb(r);
      end;
      $fn$;`,
  },

  {
    name: "reward activation ignores the ops_config switch",
    why: "a complimentary membership can be granted before Premium exists, which is the one thing the brief says must not happen by accident",
    expect: ["❗ activation is refused while the ops_config switch is false"],
    sql: `
      create or replace function public.admin_beta_activate_reward(p_reward uuid)
      returns jsonb language plpgsql security definer set search_path = public as $fn$
      declare
        me uuid := (select auth.uid());
        r public.beta_rewards%rowtype;
        plan_id uuid;
        sub_id uuid;
      begin
        if not public.is_moderator() then raise exception 'not_authorised'; end if;
        -- ❗ THE MUTATION: no switch is consulted.
        select * into r from public.beta_rewards where id = p_reward for update;
        if not found then raise exception 'beta_reward_not_found'; end if;
        if r.status = 'activated' then return to_jsonb(r); end if;
        if r.status <> 'approved' then raise exception 'beta_reward_not_approved'; end if;
        select id into plan_id from public.membership_plans
         where tier = 'premium' and period_months = r.months and is_active
         order by sort_order limit 1;
        if plan_id is null then raise exception 'beta_no_matching_plan'; end if;
        insert into public.subscriptions
          (profile_id, plan_id, status, provider, started_at,
           current_period_start, current_period_end, is_introductory, periods_billed)
        values (r.profile_id, plan_id, 'active', 'none', now(), now(),
          now() + make_interval(months => r.months), false, 0)
        returning id into sub_id;
        update public.beta_rewards
           set status = 'activated', activated_at = now(), subscription_id = sub_id
         where id = r.id returning * into r;
        insert into public.beta_events (participant_id, reward_id, campaign_id, event, actor, note)
        values (r.participant_id, r.id, r.campaign_id, 'reward_activated', me, 'mutation');
        return to_jsonb(r);
      end;
      $fn$;`,
  },

  {
    name: "the group URL is granted to anonymous callers",
    why: "the Google Group is the door to the closed test -- published, it lets anybody with the anon key join the group, land on Google's tester list and install a build that is meant to be closed, while the function that withholds it still looks correct",
    expect: ["❗ and an anonymous table read cannot reach it either"],
    sql: `
      grant select (group_url) on public.beta_campaigns to anon, authenticated;`,
  },

  {
    name: "the group URL is disclosed to anybody signed in",
    why: "a signed-in visitor who has not registered -- which is every member of Eraya -- is handed the closed test's door without agreeing to a single term of the programme",
    sqlFrom: "beta_my_status",
    expect: ["❗ a signed-in visitor who has not registered is not"],
    sql: `
      create or replace function public.beta_my_status()
      returns jsonb language plpgsql stable security definer set search_path = public as $fn$
      declare
        me uuid := (select auth.uid());
        c public.beta_campaigns%rowtype;
        pt_id uuid;
      begin
        if me is null then return null; end if;
        select * into c from public.beta_campaigns where is_current;
        if not found then return jsonb_build_object('campaign', null, 'participant', null); end if;
        select p.id into pt_id from public.beta_participants p
         where p.campaign_id = c.id and p.profile_id = me;
        return jsonb_build_object(
          'campaign', jsonb_build_object(
            'id', c.id, 'slug', c.slug, 'name', c.name, 'status', c.status,
            'phase', public.beta_phase(c.status, c.registration_opens_at, c.registration_closes_at),
            'registration_opens_at', c.registration_opens_at,
            'registration_closes_at', c.registration_closes_at,
            'testing_start_deadline', c.testing_start_deadline,
            'final_feedback_deadline', c.final_feedback_deadline,
            'reward_months', c.reward_months,
            'terms_version', c.terms_version,
            'enrolment_mode', c.enrolment_mode,
            'play_optin_url',   case when pt_id is null then null else c.play_optin_url end,
            'play_install_url', case when pt_id is null then null else c.play_install_url end,
            -- ❗ THE MUTATION: no participant check on the group URL.
            'group_url',        c.group_url,
            'instructions_note', case when pt_id is null then null else c.instructions_note end
          ),
          'participant', case when pt_id is null then null
                         else public.beta_participant_state(pt_id) end
        );
      end;
      $fn$;`,
  },

  {
    name: "a campaign can be opened with no Google Group to join",
    why: "everybody who registers is told to join a group the page cannot name, on a campaign whose only route to the Play track is that group -- so the whole cohort is stuck at step one with nothing to click and nobody to chase, because self-service means there is no administrator in the loop to notice",
    expect: ["❗ a Google Group campaign cannot open without a group"],
    sql: `
      create or replace function public.beta_open_blockers(p_campaign uuid)
      returns text[] language sql stable security definer set search_path = public as $fn$
        select coalesce(
          array_remove(array[
            case when c.play_optin_url is null then 'play_optin_url' end,
            case when c.play_install_url is null then 'play_install_url' end,
            -- ❗ THE MUTATION: the group is not checked at all.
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
      $fn$;`,
  },

  {
    name: "the group blocker fires on every campaign, not just group ones",
    why: "the compatibility promise, broken the other way: every historical email_list campaign becomes permanently unopenable because it has no group and never had one -- and the operator is told to set a field the journey does not use",
    expect: ["❗ but an email-list campaign with no group is not blocked by it"],
    sql: `
      create or replace function public.beta_open_blockers(p_campaign uuid)
      returns text[] language sql stable security definer set search_path = public as $fn$
        select coalesce(
          array_remove(array[
            case when c.play_optin_url is null then 'play_optin_url' end,
            case when c.play_install_url is null then 'play_install_url' end,
            -- ❗ THE MUTATION: the mode is not consulted.
            case when c.group_url is null then 'group_url' end,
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
      $fn$;`,
  },

  {
    name: "re-reporting the group join moves the date",
    why: "the same defect as a re-reported install restarting the testing clock: somebody who taps the button again -- or who leaves and rejoins the group -- has their first join quietly overwritten, and the one date the programme holds about that step stops being the date it happened",
    expect: ["❗ reporting twice does not move the date"],
    sql: `
      create or replace function public.beta_report_step(p_step text)
      returns jsonb language plpgsql security definer set search_path = public as $fn$
      declare
        me uuid := (select auth.uid());
        pt public.beta_participants%rowtype;
        today_ist date := (now() at time zone 'Asia/Kolkata')::date;
      begin
        if me is null then raise exception 'beta_not_signed_in'; end if;
        if p_step not in ('group_joined', 'enrolled', 'installed') then
          raise exception 'beta_unknown_step';
        end if;
        select p.* into pt from public.beta_participants p
          join public.beta_campaigns c on c.id = p.campaign_id
         where p.profile_id = me and c.is_current
         for update of p;
        if not found then raise exception 'beta_not_registered'; end if;
        if pt.withdrawn_at is not null then raise exception 'beta_withdrawn'; end if;
        if p_step = 'group_joined' then
          -- ❗ THE MUTATION: an overwrite rather than a coalesce.
          update public.beta_participants
             set group_join_self_reported_at = now()
           where id = pt.id;
        elsif p_step = 'enrolled' then
          update public.beta_participants
             set enrolment_self_reported_at = coalesce(enrolment_self_reported_at, now())
           where id = pt.id;
        else
          update public.beta_participants
             set install_self_reported_at = coalesce(install_self_reported_at, now()),
                 testing_started_on  = coalesce(testing_started_on, today_ist),
                 testing_start_source = coalesce(testing_start_source, 'self_reported')
           where id = pt.id;
        end if;
        return public.beta_participant_state(pt.id);
      end;
      $fn$;`,
  },

  {
    name: "the campaign grant is table-wide rather than column-level",
    why: "the Play opt-in address and the operator note become readable by anybody with the anon key, while the page and the function both still look correct — this is the defect the probe actually found",
    expect: ["❗ and a direct PostgREST select of that column is refused by the column grant"],
    sql: `
      grant select on public.beta_campaigns to anon, authenticated;`,
  },

  {
    name: "a permissive read policy is added beside the real one on beta_participants",
    why: "every member can read every other member's Google Play address — the single most private field this feature stores",
    expect: ["❗ a member cannot read another member's registration or Play address"],
    sql: `
      create policy "mutation: anybody reads any registration"
        on public.beta_participants for select to authenticated using (true);`,
    restoreSql: `
      drop policy if exists "mutation: anybody reads any registration" on public.beta_participants;`,
  },

  {
    name: "the screenshot bucket is opened to every authenticated reader",
    why: "a tester's screenshot — which may show their own conversations — becomes signable by any member who learns the path",
    expect: ["❗ another member cannot sign it"],
    sql: `
      create policy "mutation: anybody reads beta screenshots"
        on storage.objects for select to authenticated
        using (bucket_id = 'beta-screenshots');`,
    restoreSql: `
      drop policy if exists "mutation: anybody reads beta screenshots" on storage.objects;`,
  },

  {
    name: "a participant's own deadline is replaced by the campaign's status",
    why: "closing registration stops the people already in it from finishing — the exact thing promise 2 forbids, and the most natural mistake to make",
    expect: [
      "❗ an existing participant can still report enrolment",
      "❗ and can still submit feedback",
    ],
    sql: `
      create or replace function public.beta_report_step(p_step text)
      returns jsonb language plpgsql security definer set search_path = public as $fn$
      declare
        me uuid := (select auth.uid());
        pt public.beta_participants%rowtype;
        c public.beta_campaigns%rowtype;
        today_ist date := (now() at time zone 'Asia/Kolkata')::date;
      begin
        if me is null then raise exception 'beta_not_signed_in'; end if;
        if p_step not in ('enrolled', 'installed') then raise exception 'beta_unknown_step'; end if;
        select * into c from public.beta_campaigns where is_current;
        select p.* into pt from public.beta_participants p
         where p.profile_id = me and p.campaign_id = c.id;
        if not found then raise exception 'beta_not_registered'; end if;
        -- ❗ THE MUTATION: the campaign's status gates the participant.
        if public.beta_phase(c.status, c.registration_opens_at, c.registration_closes_at) <> 'open' then
          raise exception 'beta_registration_not_open';
        end if;
        if p_step = 'enrolled' then
          update public.beta_participants
             set enrolment_self_reported_at = coalesce(enrolment_self_reported_at, now())
           where id = pt.id;
        else
          update public.beta_participants
             set install_self_reported_at = coalesce(install_self_reported_at, now()),
                 testing_started_on = coalesce(testing_started_on, today_ist),
                 testing_start_source = coalesce(testing_start_source, 'self_reported')
           where id = pt.id;
        end if;
        return public.beta_participant_state(pt.id);
      end;
      $fn$;

      -- And the same mistake in the other function a participant needs, because
      -- somebody making it would make it in both.
      create or replace function public.beta_submit_feedback(
        p_kind text, p_category text, p_description text,
        p_severity text default null, p_screenshot_path text default null)
      returns uuid language plpgsql security definer set search_path = public as $fn$
      declare
        me uuid := (select auth.uid());
        pt public.beta_participants%rowtype;
        c public.beta_campaigns%rowtype;
        state jsonb;
        today_ist date := (now() at time zone 'Asia/Kolkata')::date;
        today_count integer;
        last_at timestamptz;
        new_id uuid;
      begin
        if me is null then raise exception 'beta_not_signed_in'; end if;
        if p_kind not in ('interim', 'final') then raise exception 'beta_unknown_feedback_kind'; end if;
        select * into c from public.beta_campaigns where is_current;
        select p.* into pt from public.beta_participants p
         where p.profile_id = me and p.campaign_id = c.id;
        if not found then raise exception 'beta_not_registered'; end if;
        if pt.withdrawn_at is not null then raise exception 'beta_withdrawn'; end if;
        -- ❗ THE MUTATION: the campaign's status gates the participant.
        if public.beta_phase(c.status, c.registration_opens_at, c.registration_closes_at) <> 'open' then
          raise exception 'beta_registration_not_open';
        end if;
        state := public.beta_participant_state(pt.id);
        if (state -> 'feedback' ->> 'past_deadline')::boolean then
          raise exception 'beta_past_deadline';
        end if;
        if p_kind = 'final' and not (state -> 'testing' ->> 'complete')::boolean then
          raise exception 'beta_testing_period_not_finished';
        end if;
        select count(*)::integer, max(f.submitted_at) into today_count, last_at
          from public.beta_feedback f
         where f.participant_id = pt.id and f.submitted_on = today_ist;
        if today_count >= 12 then raise exception 'beta_feedback_rate_limited'; end if;
        if last_at is not null and now() - last_at < interval '20 seconds' then
          raise exception 'beta_feedback_too_fast';
        end if;
        insert into public.beta_feedback
          (participant_id, kind, category, severity, description, screenshot_path)
        values (pt.id, p_kind, p_category,
          nullif(btrim(coalesce(p_severity, '')), ''), btrim(p_description),
          nullif(btrim(coalesce(p_screenshot_path, '')), ''))
        returning id into new_id;
        return new_id;
      exception
        when unique_violation then raise exception 'beta_final_already_submitted';
      end;
      $fn$;`,
  },

  {
    name: "the screenshot-ownership trigger is a no-op",
    why: "a feedback row can point at a file in another member's folder, putting an image its owner never offered in front of a moderator",
    expect: ["❗ a feedback row cannot point at another member's screenshot"],
    sql: `
      create or replace function public.beta_feedback_check_screenshot()
      returns trigger language plpgsql set search_path = public as $fn$
      begin
        return new;
      end;
      $fn$;`,
  },

  {
    name: "the one-final-write-up index is dropped",
    why: "a considered final report can be overwritten by a hurried one on the deadline, and \"has submitted final feedback\" stops being a single fact",
    expect: ["❗ and the partial unique index is what makes one final write-up true"],
    sql: `drop index if exists public.beta_feedback_one_final;`,
    restoreSql: `
      create unique index if not exists beta_feedback_one_final
        on public.beta_feedback (participant_id) where kind = 'final';`,
  },

  /* ------------------------------------------------------------------ */
  /* The corrections of 2026-12-21                                        */
  /* ------------------------------------------------------------------ */

  {
    name: "observed activity counts everything when there is no testing window",
    why: "a member of three months who registered yesterday is shown ninety days of testing activity against a programme they have not started — the dashboard's one real number, measuring the wrong thing, and labelled as evidence",
    /*
     * One assertion, not two. This mutation restores "a null window means
     * count everything" and nothing else -- once a start date exists it still
     * filters on it, so the probe's second observed-window assertion goes on
     * passing. Listing both here graded a mutation that genuinely works as a
     * miss, which is the harness lying in the safe direction rather than the
     * dangerous one, and is still a lie. The lower bound has its own mutation
     * below.
     */
    expect: [
      "❗ with no testing start date, three weeks of real activity counts as zero",
    ],
    sql: `
      create or replace function public.beta_observed_activity(
        p_profile uuid, p_from date, p_to timestamptz)
      returns jsonb language sql stable security definer set search_path = public as $fn$
        -- ❗ THE MUTATION: a null start means "count everything", and the
        -- upper bound is ignored.
        with inside as (
          select (e.occurred_at at time zone 'UTC')::date as on_day,
                 e.platform, e.occurred_at
          from public.product_events e
          where e.actor = p_profile
            and e.event = 'session_opened'
            and (p_from is null
                 or e.occurred_at >= (p_from::timestamp at time zone 'Asia/Kolkata'))
        )
        select jsonb_build_object(
          'days',          (select count(distinct on_day) from inside),
          'android_days',  (select count(distinct on_day) from inside where platform = 'android'),
          'web_days',      (select count(distinct on_day) from inside where platform = 'web'),
          'ios_days',      (select count(distinct on_day) from inside where platform = 'ios'),
          'unattributed_days',
                           (select count(distinct on_day) from inside where platform is null),
          'last_seen_at',  (select max(occurred_at) from inside),
          'window_from',   null,
          'window_to',     p_to);
      $fn$;`,
  },

  {
    name: "observed activity ignores where the testing window starts",
    why: "the window's upper bound is honoured and its lower bound is not, so a member's entire history before they joined the programme is counted as testing — the half of the window rule the null-window mutation cannot reach",
    expect: [
      "❗ and once it starts, activity from before it still counts as zero",
    ],
    sql: `
      create or replace function public.beta_observed_activity(
        p_profile uuid, p_from date, p_to timestamptz)
      returns jsonb language sql stable security definer set search_path = public as $fn$
        with window_bounds as (
          select case when p_from is null then null
                      else (p_from::timestamp at time zone 'Asia/Kolkata') end as starts_at,
                 p_to as ends_at
        ),
        inside as (
          select (e.occurred_at at time zone 'UTC')::date as on_day,
                 e.platform, e.occurred_at
          from public.product_events e, window_bounds w
          where w.starts_at is not null
            and e.actor = p_profile
            and e.event = 'session_opened'
            -- ❗ THE MUTATION: the lower bound is gone.
            and (w.ends_at is null or e.occurred_at <= w.ends_at)
        )
        select jsonb_build_object(
          'days',          (select count(distinct on_day) from inside),
          'android_days',  (select count(distinct on_day) from inside where platform = 'android'),
          'web_days',      (select count(distinct on_day) from inside where platform = 'web'),
          'ios_days',      (select count(distinct on_day) from inside where platform = 'ios'),
          'unattributed_days',
                           (select count(distinct on_day) from inside where platform is null),
          'last_seen_at',  (select max(occurred_at) from inside),
          'window_from',   (select starts_at from window_bounds),
          'window_to',     (select ends_at from window_bounds));
      $fn$;`,
  },

  {
    name: "observed days are the sum of the per-platform counts",
    why: "one Tuesday with the app and the website open reads as two days of testing, so somebody is credited with a fortnight they did not spend — and the arithmetic looks right in every code review",
    expect: [
      "❗ two calendar days, not three, when one of them was two platforms",
      "❗ which is exactly why the two must never be added together",
    ],
    sql: `
      create or replace function public.beta_observed_activity(
        p_profile uuid, p_from date, p_to timestamptz)
      returns jsonb language sql stable security definer set search_path = public as $fn$
        with window_bounds as (
          select case when p_from is null then null
                      else (p_from::timestamp at time zone 'Asia/Kolkata') end as starts_at,
                 p_to as ends_at
        ),
        inside as (
          select (e.occurred_at at time zone 'UTC')::date as on_day,
                 e.platform, e.occurred_at
          from public.product_events e, window_bounds w
          where w.starts_at is not null
            and e.actor = p_profile
            and e.event = 'session_opened'
            and e.occurred_at >= w.starts_at
            and (w.ends_at is null or e.occurred_at <= w.ends_at)
        )
        select jsonb_build_object(
          -- ❗ THE MUTATION: the buckets are added instead of the days
          -- counted once.
          'days',          (select count(*) from inside),
          'android_days',  (select count(distinct on_day) from inside where platform = 'android'),
          'web_days',      (select count(distinct on_day) from inside where platform = 'web'),
          'ios_days',      (select count(distinct on_day) from inside where platform = 'ios'),
          'unattributed_days',
                           (select count(distinct on_day) from inside where platform is null),
          'last_seen_at',  (select max(occurred_at) from inside),
          'window_from',   (select starts_at from window_bounds),
          'window_to',     (select ends_at from window_bounds));
      $fn$;`,
  },

  {
    name: "the testing period is counted inclusively, so thirteen days reads as fourteen",
    why: "the final write-up opens a day early and a stated requirement of fourteen days is satisfied by thirteen — the exact arithmetic this milestone shipped first, which nobody would find except by counting on a calendar",
    expect: [
      "❗ thirteen full days elapsed is 13 and NOT complete",
      "❗ and a direct submission on day thirteen is refused",
    ],
    sql: `
      create or replace function public.beta_participant_state(p_participant uuid)
      returns jsonb language plpgsql stable security definer set search_path = public as $fn$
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
        if not found then return null; end if;
        select * into camp from public.beta_campaigns where id = pt.campaign_id;
        terms := public.beta_agreed_terms(p_participant);
        select count(distinct f.submitted_on)::integer into interim_days
          from public.beta_feedback f
         where f.participant_id = p_participant and f.kind = 'interim';
        select f.submitted_at into final_at from public.beta_feedback f
         where f.participant_id = p_participant and f.kind = 'final' limit 1;

        -- ❗ THE MUTATION: the inclusive count is back.
        days_tested := case when pt.testing_started_on is null then 0
          else greatest(0, (today_ist - pt.testing_started_on) + 1) end;

        testing_done := pt.testing_started_on is not null
                        and days_tested >= (terms ->> 'min_testing_days')::integer;
        interim_done := interim_days >= (terms ->> 'min_interim_days')::integer;
        final_done   := (final_at is not null)
                        or not (terms ->> 'final_feedback_required')::boolean;
        observed := public.beta_observed_activity(pt.profile_id, pt.testing_started_on,
                      (terms ->> 'final_deadline')::timestamptz);
        account_age_hours := extract(epoch from (pt.registered_at - pt.account_created_at)) / 3600.0;
        account_origin := case
          when camp.id is null then 'unknown'
          when pt.account_created_at < camp.registration_opens_at then 'existing'
          when account_age_hours <= 24 then 'joined_to_register'
          else 'joined_during_campaign' end;
        select * into reward_row from public.beta_rewards where participant_id = p_participant;
        ready := pt.withdrawn_at is null
                 and pt.install_self_reported_at is not null
                 and testing_done and interim_done and final_done;
        return jsonb_build_object(
          'participant_id', pt.id, 'campaign_id', pt.campaign_id,
          'registered_at', pt.registered_at, 'play_email', pt.play_email,
          'withdrawn_at', pt.withdrawn_at, 'withdrawn_source', pt.withdrawn_source,
          'terms', terms, 'accepted_terms_version', pt.accepted_terms_version,
          'recruitment', jsonb_build_object(
            'source', pt.recruitment_source,
            'account_created_at', pt.account_created_at,
            'account_origin', account_origin,
            'prior_account', account_origin = 'existing'),
          'self_reported', jsonb_build_object(
            'enrolled_at', pt.enrolment_self_reported_at,
            'installed_at', pt.install_self_reported_at),
          'administrator', jsonb_build_object(
            'invited_at', pt.invited_at,
            'evidence_reviewed_at', pt.evidence_reviewed_at),
          'observed', observed,
          'testing', jsonb_build_object(
            'started_on', pt.testing_started_on,
            'start_source', pt.testing_start_source,
            'days_done', days_tested,
            'days_needed', (terms ->> 'min_testing_days')::integer,
            'complete', testing_done),
          'feedback', jsonb_build_object(
            'interim_days', interim_days,
            'interim_needed', (terms ->> 'min_interim_days')::integer,
            'interim_complete', interim_done,
            'final_required', (terms ->> 'final_feedback_required')::boolean,
            'final_at', final_at,
            'final_complete', final_done,
            'final_open', testing_done and final_at is null
                          and now() <= (terms ->> 'final_deadline')::timestamptz,
            'deadline', (terms ->> 'final_deadline')::timestamptz,
            'past_deadline', now() > (terms ->> 'final_deadline')::timestamptz),
          'ready_for_review', ready,
          'reward', case when reward_row.id is null then
            jsonb_build_object('status', case when ready then 'awaiting_review' else 'not_yet' end,
                               'months', (terms ->> 'reward_months')::integer)
            else jsonb_build_object('status', reward_row.status, 'months', reward_row.months,
                               'decided_at', reward_row.decided_at, 'note', reward_row.decision_note,
                               'activated_at', reward_row.activated_at) end);
      end;
      $fn$;`,
  },

  {
    name: "withdrawing needs no confirmation",
    why: "a prefetch, a mis-wired button or a stray POST takes somebody out of a programme they are nine days into — and `beta_participants_one_per_member` means they cannot simply rejoin",
    expect: ["❗ withdrawing without an explicit confirmation is refused"],
    sql: `
      create or replace function public.beta_withdraw(p_confirm boolean default false)
      returns jsonb language plpgsql security definer set search_path = public as $fn$
      declare
        me uuid := (select auth.uid());
        pt public.beta_participants%rowtype;
      begin
        if me is null then raise exception 'beta_not_signed_in'; end if;
        -- ❗ THE MUTATION: the confirmation is not required.
        select p.* into pt from public.beta_participants p
          join public.beta_campaigns c on c.id = p.campaign_id
         where p.profile_id = me and c.is_current for update of p;
        if not found then raise exception 'beta_not_registered'; end if;
        if pt.withdrawn_at is not null then
          return public.beta_participant_state(pt.id);
        end if;
        update public.beta_participants
           set withdrawn_at = now(), withdrawn_source = 'participant'
         where id = pt.id;
        insert into public.beta_events (campaign_id, participant_id, event, actor, note)
        values (pt.campaign_id, pt.id, 'withdrew', me, 'participant');
        return public.beta_participant_state(pt.id);
      end;
      $fn$;`,
  },

  {
    name: "withdrawing revokes a reward that was already earned",
    why: "leaving becomes a penalty the terms do not provide for: somebody who finished the programme, was approved, and then stopped testing loses what they were owed — and loses it silently, with no decision and no reason recorded",
    expect: [
      "❗ and the reward already activated is untouched",
      "❗ so the complimentary membership survives leaving the programme",
    ],
    sql: `
      create or replace function public.beta_withdraw(p_confirm boolean default false)
      returns jsonb language plpgsql security definer set search_path = public as $fn$
      declare
        me uuid := (select auth.uid());
        pt public.beta_participants%rowtype;
      begin
        if me is null then raise exception 'beta_not_signed_in'; end if;
        if p_confirm is not true then raise exception 'beta_withdrawal_not_confirmed'; end if;
        select p.* into pt from public.beta_participants p
          join public.beta_campaigns c on c.id = p.campaign_id
         where p.profile_id = me and c.is_current for update of p;
        if not found then raise exception 'beta_not_registered'; end if;
        if pt.withdrawn_at is not null then
          return public.beta_participant_state(pt.id);
        end if;
        update public.beta_participants
           set withdrawn_at = now(), withdrawn_source = 'participant'
         where id = pt.id;
        -- ❗ THE MUTATION: the reward goes with them.
        --
        -- activated_at and subscription_id are cleared alongside the
        -- status because beta_rewards_activation_complete requires
        -- (status = 'activated') = (activated_at is not null). Leaving them
        -- set made the UPDATE raise, so beta_withdraw failed outright and
        -- the probe failed "a confirmed withdrawal is accepted" instead of the
        -- assertion about the reward -- a mutation that broke the wrong thing
        -- and graded as unnoticed, correctly.
        update public.beta_rewards
           set status = 'revoked', decision_note = 'withdrew from the programme',
               decided_at = now(), activated_at = null, subscription_id = null
         where participant_id = pt.id;
        delete from public.subscriptions
         where profile_id = pt.profile_id and provider = 'none';
        insert into public.beta_events (campaign_id, participant_id, event, actor, note)
        values (pt.campaign_id, pt.id, 'withdrew', me, 'participant');
        return public.beta_participant_state(pt.id);
      end;
      $fn$;`,
  },

  {
    name: "nothing stands between a half-configured campaign and an open registration",
    why: "registration opens with no Play links, so everybody who signs up is asked to join a test they are given no way to join — and with a deadline that cannot be met by anybody registering near the end",
    expect: [
      "❗ opening is refused while the Play URLs are unset",
      "❗ opening is refused when a last-day registrant could not finish",
      "❗ and refused when the registration window has already closed",
    ],
    sql: `
      create or replace function public.beta_open_blockers(p_campaign uuid)
      returns text[] language sql stable security definer set search_path = public as $fn$
        -- ❗ THE MUTATION: nothing ever blocks opening.
        select array[]::text[];
      $fn$;`,
  },

  {
    name: "reward activation inserts a subscription unconditionally",
    why: "`subscriptions_one_live_per_profile` is a partial unique index over the four entitling statuses, so this raises `unique_violation` for any member who already pays — the activation fails outright, with a constraint name, for the most enthusiastic participant in the programme",
    expect: [
      "❗ activation succeeds for a member who already pays",
      "❗ and the full twelve months were added ON TOP of it, not overlapped",
    ],
    sql: `
      create or replace function public.admin_beta_activate_reward(p_reward uuid)
      returns jsonb language plpgsql security definer set search_path = public as $fn$
      declare
        me uuid := (select auth.uid());
        r public.beta_rewards%rowtype;
        plan_id uuid;
        sub_id uuid;
        enabled boolean;
      begin
        if not public.is_moderator() then raise exception 'not_authorised'; end if;
        select coalesce((value #>> '{}')::boolean, false) into enabled
          from public.ops_config where key = 'beta_rewards_activation_enabled';
        if not coalesce(enabled, false) then
          raise exception 'beta_activation_disabled';
        end if;
        select * into r from public.beta_rewards where id = p_reward for update;
        if not found then raise exception 'beta_reward_not_found'; end if;
        if r.status = 'activated' then return to_jsonb(r); end if;
        if r.status <> 'approved' then raise exception 'beta_reward_not_approved'; end if;
        select id into plan_id from public.membership_plans
         where tier = 'premium' and period_months = r.months and is_active
         order by sort_order limit 1;
        if plan_id is null then raise exception 'beta_no_matching_plan'; end if;
        -- ❗ THE MUTATION: a new row, always, whatever is already live.
        insert into public.subscriptions
          (profile_id, plan_id, status, provider, started_at,
           current_period_start, current_period_end, is_introductory, periods_billed)
        values (r.profile_id, plan_id, 'active', 'none', now(), now(),
          now() + make_interval(months => r.months), false, 0)
        returning id into sub_id;
        update public.beta_rewards
           set status = 'activated', activated_at = now(), subscription_id = sub_id
         where id = r.id returning * into r;
        insert into public.beta_events (participant_id, reward_id, campaign_id, event, actor, note)
        values (r.participant_id, r.id, r.campaign_id, 'reward_activated', me, 'mutation');
        return to_jsonb(r);
      end;
      $fn$;`,
  },

  {
    name: "the recruitment source is stored exactly as the link said",
    why: "a query-string parameter becomes a free-text column: tracking blobs, click ids and whatever anybody felt like typing, written into the database from a URL nobody at Eraya wrote — and the check constraint is the only thing that would have stopped it",
    expect: ["❗ every unrecognised source becomes `unknown`, and none of them raises"],
    sql: `
      alter table public.beta_participants
        drop constraint beta_participants_recruitment_source_check;

      create or replace function public.beta_register(
        p_play_email text, p_android boolean, p_adult boolean,
        p_india boolean, p_terms_version text, p_source text default null)
      returns uuid language plpgsql security definer set search_path = public as $fn$
      declare
        me uuid := (select auth.uid());
        c public.beta_campaigns%rowtype;
        email text := lower(btrim(coalesce(p_play_email, '')));
        taken integer;
        new_id uuid;
        kind public.account_kind;
        suspended timestamptz;
        joined_at timestamptz;
      begin
        if me is null then raise exception 'beta_not_signed_in'; end if;
        if p_android is not true or p_adult is not true or p_india is not true then
          raise exception 'beta_confirmations_required';
        end if;
        if email !~ '^[^@[:space:]]+@[^@[:space:]]+\\.[^@[:space:]]+$' or length(email) > 254 then
          raise exception 'beta_play_email_invalid';
        end if;
        select p.account_kind, p.suspended_at, p.created_at into kind, suspended, joined_at
          from public.profiles p where p.id = me;
        if kind is null then raise exception 'beta_no_profile'; end if;
        if kind <> 'member' then raise exception 'beta_not_a_member_account'; end if;
        if suspended is not null then raise exception 'beta_account_suspended'; end if;
        select * into c from public.beta_campaigns where is_current for update;
        if not found then raise exception 'beta_no_campaign'; end if;
        if public.beta_phase(c.status, c.registration_opens_at, c.registration_closes_at) <> 'open' then
          raise exception 'beta_registration_not_open';
        end if;
        if c.terms_version is distinct from btrim(coalesce(p_terms_version, '')) then
          raise exception 'beta_terms_version_mismatch';
        end if;
        if c.participant_limit is not null then
          select count(*)::integer into taken from public.beta_participants p
           where p.campaign_id = c.id and p.withdrawn_at is null;
          if taken >= c.participant_limit then raise exception 'beta_campaign_full'; end if;
        end if;
        insert into public.beta_participants (
          campaign_id, profile_id, play_email,
          confirmed_android, confirmed_adult, confirmed_play_india,
          accepted_terms_version,
          agreed_min_testing_days, agreed_min_interim_days,
          agreed_final_feedback, agreed_reward_months, agreed_final_deadline,
          recruitment_source, account_created_at)
        values (c.id, me, email, true, true, true, c.terms_version,
          c.min_testing_days, c.min_interim_feedback_days,
          c.final_feedback_required, c.reward_months, c.final_feedback_deadline,
          -- ❗ THE MUTATION: whatever the link said, verbatim.
          coalesce(nullif(btrim(coalesce(p_source, '')), ''), 'unknown'),
          coalesce(joined_at, now()))
        returning id into new_id;
        insert into public.beta_events (campaign_id, participant_id, event, actor, note)
        values (c.id, new_id, 'registered', me, 'source=' || coalesce(p_source, 'unknown'));
        return new_id;
      exception
        when unique_violation then
          if exists (select 1 from public.beta_participants p
                      where p.campaign_id = c.id and p.profile_id = me) then
            raise exception 'beta_already_registered';
          end if;
          raise exception 'beta_play_email_taken';
      end;
      $fn$;`,
    /*
     * The check constraint has to come back by hand: `restore()` replays from
     * the first function onward and the table definition is above it.
     */
    restoreSql: `
      delete from public.beta_participants
       where recruitment_source not in
         ('instagram','website','invite','whatsapp','email','other','unknown');
      alter table public.beta_participants
        add constraint beta_participants_recruitment_source_check
        check (recruitment_source in (
          'instagram', 'website', 'invite', 'whatsapp', 'email', 'other', 'unknown'
        ));`,
  },

];

/* ------------------------------------------------------------------------ */

console.log("Baseline: the probe with nothing mutated.\n");
const baseline = runProbe();

if (baseline.crashed) {
  die("The probe crashed before any mutation. Fix that first — nothing below would mean anything.");
}
if (baseline.failed !== 0) {
  die(
    `The probe is already failing ${baseline.failed} assertion(s):`,
    ...baseline.names.map((n) => `  - ${n}`),
    "",
    "A mutation check grades a probe against its own baseline. Fix the baseline first.",
  );
}
console.log("  ok    the probe is green before anything is broken\n");

let noticed = 0;
const missed = [];

for (const mutation of MUTATIONS) {
  console.log(`\n── ${mutation.name}`);
  console.log(`   ${mutation.why}`);

  sql(mutation.sql, `mutation "${mutation.name}"`);
  const result = runProbe();
  if (process.env.BETA_MUTATION_DEBUG) {
    for (const line of result.out.split("\n").filter((l) => /burst:/.test(l))) {
      console.log(`  dbg   ${line.trim()}`);
    }
  }

  if (mutation.restoreSql) sql(mutation.restoreSql, `restore after "${mutation.name}"`);
  restore();

  if (result.crashed) {
    console.log("  FAIL  the probe CRASHED rather than reporting — that grades as unnoticed");
    missed.push(mutation.name);
    continue;
  }

  /*
   * Noticed only if the NAMED assertions failed. A mutation that breaks the
   * probe somewhere else has broken something other than the rule under test,
   * and counting that as a pass is the harness fooling itself.
   */
  const hit = mutation.expect.filter((name) => result.names.includes(name));

  if (hit.length === mutation.expect.length) {
    noticed += 1;
    console.log(`  ok    the probe noticed, by name (${hit.length}/${mutation.expect.length})`);
  } else {
    missed.push(mutation.name);
    console.log(
      `  FAIL  the probe did not fail the assertion that names this (${hit.length}/${mutation.expect.length})`,
    );
    for (const name of mutation.expect) {
      if (!hit.includes(name)) console.log(`        expected to fail: ${name}`);
    }
    if (result.names.length > 0) {
      console.log(`        what did fail: ${result.names.slice(0, 5).join(" | ")}`);
    }
  }
}

console.log("\n── restoring and re-verifying");
restore();
const after = runProbe();

if (after.crashed || after.failed !== 0) {
  console.log(`  FAIL  the probe is not green again after the restore (${after.failed} failing)`);
  for (const name of after.names) console.log(`        - ${name}`);
  missed.push("the restore");
} else {
  console.log("  ok    the probe is green again, so the restore worked");
}

console.log(`\n${noticed} of ${MUTATIONS.length} mutations were noticed by name.`);
if (missed.length > 0) {
  console.log("\nNot noticed:");
  for (const name of missed) console.log(`  - ${name}`);
}
process.exit(missed.length > 0 ? 1 : 0);
