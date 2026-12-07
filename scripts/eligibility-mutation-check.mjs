/**
 * Prove `npm run eligibility:local` is measuring something.
 *
 *   npm run eligibility:local:mutations
 *
 * A green probe is evidence only if a red probe is reachable. This reinstates
 * the defect each control exists to prevent, one at a time, and requires the
 * probe to notice -- and to notice by failing the assertion that NAMES the
 * thing, not merely by failing somewhere. A mutation that turns the whole deck
 * empty fails fifty assertions and proves nothing about the rule it broke.
 *
 * ❗ The first two are the ones this file exists for, because they are the two
 * mistakes that would be invisible:
 *
 *   * Dropping rule 5 introduces two never-married members to each other. No
 *     type, lint, build or static check can see it, nobody outside would
 *     notice, and it is one `case` branch.
 *   * Collapsing the three-state preference to `coalesce(..., true)` opts every
 *     existing member in. It reads like a sensible default and it is the
 *     opposite of what was asked for.
 *
 * Each mutation is applied with `create or replace`, graded, and then the real
 * migration is replayed to restore. The probe is re-run at the end to prove the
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
  "supabase/migrations/20261206100200_expanded_relationship_eligibility.sql",
);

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

/**
 * The local Postgres container, found rather than hardcoded.
 *
 * ❗ `supabase db query --local -f` cannot run this file's SQL: it sends the
 * file as a single prepared statement and answers `cannot insert multiple
 * commands into a prepared statement`. So this goes through `psql` inside the
 * container, over stdin, which has neither limitation.
 */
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

function sql(text, label) {
  const result = spawnSync(
    "docker",
    ["exec", "-i", CONTAINER, "psql", "-U", "postgres", "-d", "postgres",
     "-v", "ON_ERROR_STOP=1", "-q"],
    { input: text, encoding: "utf8", env: childEnv() },
  );
  if (result.status !== 0) {
    die(`${label} failed to apply:`, (result.stderr || result.stdout || "").trim());
  }
}

/**
 * The real definitions, replayed from the migration itself.
 *
 * Sliced at the first function rather than regex-stripped: the `alter table`,
 * the constraints and the `insert into ops_config` are not idempotent, and the
 * `comment on` text contains semicolons, so a statement-level strip cuts inside
 * a string literal.
 *
 * ❗ `create trigger` IS NOT IDEMPOTENT, and three of them live after the
 * functions in this migration. Replaying the slice verbatim dies on "trigger
 * already exists". Postgres 14 added `create or replace trigger`, production
 * and the local stack are both 17, so the replay rewrites those three
 * statements on the way through. The alternative -- slicing the triggers out --
 * would mean a mutation that broke a trigger could never be restored, which is
 * the one thing a restore has to be able to do.
 */
const FUNCTIONS_FROM = "create or replace function public.expanded_eligibility_active";

function restore() {
  const text = fs.readFileSync(MIGRATION, "utf8");
  const at = text.indexOf(FUNCTIONS_FROM);
  if (at === -1) die(`Could not find "${FUNCTIONS_FROM}" in the migration.`);
  const replayable = text.slice(at).replace(/\ncreate trigger /g, "\ncreate or replace trigger ");
  sql(replayable, "restore");
}

/** Run the probe and return its assertion tally plus the failed assertions. */
function runProbeOnce() {
  const result = spawnSync(process.execPath, [path.join(root, "scripts/local-eligibility.mjs")], {
    cwd: root,
    encoding: "utf8",
    env: childEnv(),
  });
  const out = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  const tally = /(\d+) passed, (\d+) failed\./.exec(out);
  if (!tally) {
    // A probe that crashed proves nothing either way and must never be graded
    // as a probe that noticed. `20261204100100` wrote that lesson down.
    return { crashed: true, failed: 0, names: [], out };
  }
  const names = [...out.matchAll(/^ {2}FAIL {2}(.+?)(?: {2}--|$)/gm)].map((m) => m[1].trim());
  return { crashed: false, failed: Number(tally[2]), names, out };
}

/**
 * The probe, run again if the first attempt died without a tally.
 *
 * ❗ WHY A RETRY AND NOT A GRADE. The rule stands: a crash proves nothing and
 * must never count as a probe that noticed. What this changes is only how often
 * that verdict is reached on a run where the control is in fact being measured.
 *
 * The 2026-12-06 rollout recorded this check returning 12/13 on one run of
 * four, on `the acknowledgement constraint is dropped`, with
 *
 *     FAIL  the probe CRASHED rather than reporting -- that grades as unnoticed
 *
 * and three subsequent runs at 13/13. The constraint it guards is independently
 * proven on production, so the finding was harness flakiness rather than a
 * product defect -- but a guard suite that can crash instead of reporting can
 * quietly stop measuring, which is a failure mode this repository has paid for
 * before.
 *
 * ❗ The death is NOT mutation-specific, which is what decided the fix. Each
 * run of this file starts the probe fifteen times -- a baseline, thirteen
 * mutations and a final re-verify -- so one crash in four runs is roughly 1.7%
 * per probe start: the shape of a transient fault against a local stack (a
 * dropped fetch, a storage upload that times out, a connection reset mid-run),
 * not of a mutation corrupting the fixture. Nothing in the dropped-constraint
 * path can reach the sections that come after it: §12 restores
 * `relationship_status` immediately afterwards, and the crash was reproduced
 * against no single mutation twice.
 *
 * So the honest repair is to ask again rather than to interpret a corpse. One
 * extra attempt takes the odds of an unreadable verdict from about 1 in 60 per
 * mutation to about 1 in 3400, and a mutation that genuinely breaks the probe
 * every time still reports CRASHED -- twice, and it says so.
 *
 * The fixtures are created and destroyed inside each probe run, so a second
 * attempt starts from the same state the first did. The mutation is still in
 * place: `sql(mutation.sql)` ran before this and `restore()` runs after.
 */
function runProbe() {
  const first = runProbeOnce();
  if (!first.crashed) return first;

  console.log("  note  the probe died without a tally; asking once more");
  const second = runProbeOnce();
  if (!second.crashed) return second;

  /*
   * Both attempts died. Reported as a crash, and the first few lines of the
   * second attempt's output are printed -- an operator reading "CRASHED" with
   * no cause has to reproduce it by hand to learn anything, and the cause was
   * on screen and thrown away.
   */
  const why = second.out
    .split(/\r?\n/)
    .filter((line) => /probe died|Error|REFUS|not running/i.test(line))
    .slice(0, 3);
  for (const line of why) console.log(`        ${line.trim()}`);

  return second;
}

/**
 * The real rule, so each mutation can be written as a one-branch edit of it.
 *
 * ❗ `set search_path = public` is carried over from the real declaration even
 * though no mutation here is about it. Without it the replacement is inlinable,
 * which makes its revoke unenforceable on a warmed connection -- so every
 * mutation would ALSO break the cold/warm refusal assertions in §2 and arrive
 * carrying two defects. A mutation that breaks more than it claims to is a
 * mutation whose result cannot be read.
 */
const RULE = (mutatedBody) => `
  create or replace function public.relationship_statuses_may_meet(
    a_status public.relationship_status, a_open_to_never_married boolean,
    b_status public.relationship_status, b_open_to_never_married boolean,
    expansion_active boolean)
  returns boolean language sql immutable set search_path = public as $fn$
    ${mutatedBody}
  $fn$;`;

const MUTATIONS = [
  {
    name: "rule 5 is inverted: two never-married members may meet",
    why: "the product silently stops being about beginning again, and nothing outside would ever notice",
    /*
     * ❗ THE BRANCH IS INVERTED, NOT DELETED, AND THAT IS A FINDING.
     *
     * Deleting it was the first attempt and the probe stayed green on the
     * assertions that name rule 5 -- correctly. With the branch gone the next
     * one answers, `coalesce(b_open_to_never_married, false)`, and a
     * never-married member's own openness is false for a reason that has
     * nothing to do with this function: `profiles_never_married_not_open`
     * refuses to STORE true on such a row. So rule 5 has two independent
     * guards, the rule and the stored state, and breaking either alone changes
     * nothing.
     *
     * That is worth knowing and it is also why the mutation has to be an
     * inversion: a mutation that cannot produce the defect grades a probe on a
     * question nobody asked.
     */
    expect: [
      "nmMan's deck does not contain nmWoman",
      "...and the refusal is symmetric",
      "nor can one open the other's profile",
      "...nor express interest in them",
    ],
    sql: RULE(`
      select case
        when a_status is distinct from 'never_married'
         and b_status is distinct from 'never_married' then true
        when not coalesce(expansion_active, false) then false
        -- THE MUTATION: the one answer requirement 5 forbids.
        when a_status = 'never_married' and b_status = 'never_married' then true
        when a_status = 'never_married' then coalesce(b_open_to_never_married, false)
        else coalesce(a_open_to_never_married, false)
      end;`),
  },
  {
    name: "the preference defaults to yes instead of no",
    why: "every existing member is opted into the expansion without being asked -- requirement 4, exactly inverted, written as a sensible-looking default",
    expect: [
      "turning the expansion ON changes nobody's deck who did not ask for it",
      "notAsked: no never-married member in the deck",
      "notAsked: cannot open a never-married profile directly",
    ],
    sql: RULE(`
      select case
        when a_status is distinct from 'never_married'
         and b_status is distinct from 'never_married' then true
        when not coalesce(expansion_active, false) then false
        when a_status = 'never_married' and b_status = 'never_married' then false
        -- THE MUTATION: null -- "never asked" -- becomes yes.
        when a_status = 'never_married' then coalesce(b_open_to_never_married, true)
        else coalesce(a_open_to_never_married, true)
      end;`),
  },
  {
    name: "the established pair is decided by the switch instead of on the first branch",
    why: "requirement 6 stops being structural: with the expansion off, every member who was already here meets nobody at all",
    /*
     * ❗ The first-named assertion did not exist until this mutation was run.
     * The probe failed on "turning the expansion ON changes nobody's deck",
     * which is the opposite of the point: under this mutation every
     * established deck is EMPTY while the switch is shut -- which is the state
     * production is left in by step 2 of the rollout -- and the deck then
     * filling up when the switch opened was the probe noticing a change rather
     * than an emptiness. A fingerprint comparison cannot see this on its own,
     * because it compares two configurations and both were wrong.
     */
    expect: [
      "with the expansion SHUT, the established population is still in the deck",
      "turning the expansion ON changes nobody's deck who did not ask for it",
    ],
    sql: RULE(`
      select case
        -- THE MUTATION: the switch is consulted BEFORE the established pair.
        when not coalesce(expansion_active, false) then false
        when a_status is distinct from 'never_married'
         and b_status is distinct from 'never_married' then true
        when a_status = 'never_married' and b_status = 'never_married' then false
        when a_status = 'never_married' then coalesce(b_open_to_never_married, false)
        else coalesce(a_open_to_never_married, false)
      end;`),
  },
  {
    name: "the client-capability term is dropped from discovery",
    why: "a never-married card reaches an Android build that compiles a closed label map, and t(undefined) throws while the card renders -- a white screen in a bundle nobody can recall",
    expect: ["an undeclared client is offered no never-married member, even opted in"],
    sql: `
      create or replace function public.discovery_candidates(
        min_age integer default null, max_age integer default null,
        city_ids uuid[] default null, language_ids uuid[] default null,
        relationship_statuses public.relationship_status[] default null,
        religions public.religion[] default null)
      returns table (member_id uuid, tier smallint)
      language sql stable security definer set search_path = public as $fn$
        with me as (
          select p.id, p.city_id as my_city_id, p.gender as my_gender,
                 p.seeking as my_seeking, p.account_kind as my_kind,
                 c.state as my_state, p.suspended_at is not null as suspended,
                 p.relationship_status as my_status, p.open_to_never_married as my_open,
                 public.expanded_eligibility_active() as expansion_on
            from public.profiles p
            left join public.cities c on c.id = p.city_id
           where p.id = auth.uid())
        select p.id,
          (case when me.my_city_id is not null and p.city_id = me.my_city_id then 0
                when me.my_state is not null and c.state = me.my_state then 1
                else 2 end)::smallint
        from public.profiles p
        join auth.users u on u.id = p.id
        left join public.cities c on c.id = p.city_id, me
        where p.onboarding_stage = 'onboarding_completed'
          and p.id <> me.id and p.account_kind = me.my_kind
          and p.first_name is not null and p.date_of_birth is not null
          and not me.suspended and p.suspended_at is null
          and public.genders_are_compatible(me.my_seeking, me.my_gender, p.seeking, p.gender)
          and public.relationship_statuses_may_meet(
                me.my_status, me.my_open, p.relationship_status,
                p.open_to_never_married, me.expansion_on)
          -- THE MUTATION: the client-capability term is gone.
          and not exists (select 1 from public.member_blocks b
                where (b.blocker_id = me.id and b.blocked_id = p.id)
                   or (b.blocker_id = p.id and b.blocked_id = me.id))
          and not exists (select 1 from public.member_interests i
                where i.from_id = me.id and i.to_id = p.id)
          and (min_age is null or date_part('year', age(p.date_of_birth))::integer >= min_age)
          and (max_age is null or date_part('year', age(p.date_of_birth))::integer <= max_age)
          and (city_ids is null or array_length(city_ids, 1) is null or p.city_id = any (city_ids))
          and (relationship_statuses is null or array_length(relationship_statuses, 1) is null
               or p.relationship_status = any (relationship_statuses))
          and (religions is null or array_length(religions, 1) is null
               or public.disclosed_religion(p.religion) = any (religions))
          and (language_ids is null or array_length(language_ids, 1) is null
               or exists (select 1 from public.profile_languages pl
                     where pl.profile_id = p.id and pl.language_id = any (language_ids)));
      $fn$;`,
  },
  {
    name: "a card is handed the raw status whatever the client declared",
    why: "the last line of defence for an installed build is gone; the row filter above it is in a different function, so the next person to edit discovery would be holding a crash without knowing",
    expect: ["❗ ...and is handed NULL for the chapter, which every installed build renders"],
    sql: `
      create or replace function public.presentable_relationship_status(
        status public.relationship_status, client_renders_expanded boolean)
      returns public.relationship_status language sql stable as $fn$
        -- THE MUTATION: the capability is ignored.
        select status;
      $fn$;`,
  },
  {
    name: "the connection override is removed",
    why: "withdrawing a preference silently deletes an existing conversation from the inbox -- a lateral over member_profile drops the row with no error anywhere",
    expect: [
      "the conversation is still in the inbox after withdrawing",
      "...their profile still opens",
      "...and their photograph is still readable",
    ],
    sql: `
      create or replace function public.accounts_relationship_eligible(a uuid, b uuid)
      returns boolean language sql stable security definer set search_path = public as $fn$
        select case
          when a is null or b is null then false
          when a = b then true
          -- THE MUTATION: the existing-connection branch is gone.
          else coalesce(
            (select public.relationship_statuses_may_meet(
                      pa.relationship_status, pa.open_to_never_married,
                      pb.relationship_status, pb.open_to_never_married,
                      public.expanded_eligibility_active())
               from public.profiles pa, public.profiles pb
              where pa.id = a and pb.id = b),
            false)
        end;
      $fn$;`,
  },
  {
    name: "❗ the onboarding restriction is dropped, so a finished member can enter the chapter",
    why: "the reviewed crash comes back: a member presses the option on the website and their own profile screen throws in every Android build older than 0.1.8, which cannot be recalled",
    expect: [
      "a member who has finished onboarding cannot enter the chapter",
      "...and is refused by the onboarding rule, not by a missing acknowledgement",
      "...and the refusal does not depend on the capability header",
    ],
    // The guard as it was before the backward-compatibility review: the switch
    // rule alone.
    sql: `
      create or replace function public.profiles_guard_expanded_eligibility()
      returns trigger language plpgsql security definer set search_path = public as $fn$
      begin
        if new.relationship_status = 'never_married'
           and (tg_op = 'INSERT' or old.relationship_status is distinct from 'never_married')
           and not public.expanded_eligibility_active() then
          raise exception 'expanded relationship eligibility is not enabled';
        end if;
        return new;
      end;
      $fn$;`,
  },
  {
    name: "the onboarding test reads new.onboarding_stage instead of old",
    why: "the legitimate path breaks instead: the onboarding step writes the chapter and advances the stage in one statement, so nobody could ever choose the chapter at all and the feature would be dead on arrival",
    /*
     * The mirror of the mutation above, and the reason `old` is named rather
     * than `new`. One of these two mistakes refuses everybody and the other
     * refuses nobody; only testing both shows the line is in the right place.
     */
    expect: [
      "...and may enter it in the same statement that completes onboarding",
    ],
    sql: `
      create or replace function public.profiles_guard_expanded_eligibility()
      returns trigger language plpgsql security definer set search_path = public as $fn$
      declare
        entering boolean := new.relationship_status = 'never_married'
          and (tg_op = 'INSERT' or old.relationship_status is distinct from 'never_married');
      begin
        if entering and not public.expanded_eligibility_active() then
          raise exception 'expanded relationship eligibility is not enabled';
        end if;
        if entering
           and tg_op = 'UPDATE'
           -- THE MUTATION: new, not old.
           and new.onboarding_stage = 'onboarding_completed'
           and auth.uid() is not null then
          raise exception 'never_married may only be chosen during onboarding';
        end if;
        return new;
      end;
      $fn$;`,
  },
  {
    name: "the write guard stops refusing while the switch is shut",
    why: "applying the migration to production stops being inert, so the staged rollout's only real safeguard is gone and every installed Android build is exposed the moment somebody picks the new chapter",
    expect: ["a profile cannot move into never_married while the switch is shut"],
    sql: `
      create or replace function public.profiles_guard_expanded_eligibility()
      returns trigger language plpgsql security definer set search_path = public as $fn$
      begin
        -- THE MUTATION: the guard waves everything through.
        return new;
      end;
      $fn$;`,
  },
  {
    name: "the photograph policy loses the eligibility clause",
    why: "a never-married member's face is readable by every eligible member, and the reverse, regardless of what either of them chose",
    expect: [
      "a member who declined cannot",
      "...and the refusal runs the other way too",
      "one never-married member cannot read another's",
    ],
    sql: `
      drop policy if exists "Members read approved photos of people they may see" on storage.objects;
      create policy "Members read approved photos of people they may see"
        on storage.objects for select to authenticated
        using (
          bucket_id = 'profile-photos'
          and (
            (storage.foldername(name))[1] = (select auth.uid())::text
            or public.is_moderator()
            or (
              public.photo_is_publishable(name)
              and public.may_meet(((storage.foldername(name))[1])::uuid)
              and public.not_blocked(((storage.foldername(name))[1])::uuid)
              -- THE MUTATION: relationship_eligible_for_me is gone.
              and public.photos_unlocked_for_me(((storage.foldername(name))[1])::uuid)
            )
          )
        );`,
  },
  {
    name: "the interest count ignores eligibility",
    why: "a member who has just said no is told one person is interested in them above an empty list -- a count nobody can act on, which is worse than silence",
    expect: ["...and stops being counted the moment the member closes the door"],
    sql: `
      create or replace function public.interests_pending_for(p_member uuid)
      returns integer language sql stable security definer set search_path = public as $fn$
        select count(*)::integer
        from public.member_interests i
        join public.profiles p on p.id = i.from_id
        where i.to_id = p_member
          and i.kind = 'interested'
          and p.onboarding_stage = 'onboarding_completed'
          and public.accounts_may_meet(p_member, i.from_id)
          -- THE MUTATION: the eligibility term is gone.
          and not exists (select 1 from public.profiles me
                where me.id = p_member and me.suspended_at is not null)
          and p.suspended_at is null
          and not exists (select 1 from public.member_interests mine
                where mine.from_id = p_member and mine.to_id = i.from_id)
          and not exists (select 1 from public.member_blocks b
                where (b.blocker_id = p_member and b.blocked_id = i.from_id)
                   or (b.blocker_id = i.from_id and b.blocked_id = p_member));
      $fn$;`,
  },
  {
    name: "the acknowledgement constraint is dropped",
    why: "requirement 2 becomes a screen rather than a rule, and a direct PATCH to /rest/v1/profiles walks straight past it",
    expect: [
      "never_married without the confirmation is refused by the database",
      "...including through a direct PATCH as the member",
    ],
    sql: `alter table public.profiles drop constraint profiles_never_married_acknowledged;`,
    /*
     * A constraint is not `create or replace`, so the ordinary replay cannot
     * put it back. Stated per-mutation rather than made general: a harness that
     * guessed how to undo an arbitrary DDL statement would eventually guess
     * wrong and leave the database modified while reporting success.
     */
    restoreSql: `
      alter table public.profiles
        add constraint profiles_never_married_acknowledged
          check (relationship_status <> 'never_married'
                 or expanded_eligibility_acknowledged_at is not null);`,
  },
  {
    name: "the rule becomes callable by every member",
    why: "not a disclosure on its own -- it is a pure truth table -- but it is how the immutable/cached-plan hole was found, and the convention this repository checks is that these are revoked",
    expect: [
      "cold: a member cannot call relationship_statuses_may_meet",
      "❗ warm: a member still cannot call relationship_statuses_may_meet after the service role has",
    ],
    sql: `grant execute on function public.relationship_statuses_may_meet(
            public.relationship_status, boolean, public.relationship_status,
            boolean, boolean) to authenticated;`,
  },
];

let caught = 0;

console.log("Baseline: the probe must be green before anything is broken.\n");
const baseline = runProbe();
if (baseline.crashed || baseline.failed !== 0) {
  die(
    "The probe is not green to begin with, so nothing below would mean anything.",
    baseline.crashed
      ? "It crashed rather than reporting a tally."
      : `${baseline.failed} failed: ${baseline.names.join("; ")}`,
  );
}
console.log("  ok    baseline is green\n");

for (const mutation of MUTATIONS) {
  console.log(`MUTATION: ${mutation.name}`);
  console.log(`  (${mutation.why})`);
  sql(mutation.sql, mutation.name);

  const result = runProbe();
  restore();
  if (mutation.restoreSql) sql(mutation.restoreSql, `${mutation.name} restore`);

  if (result.crashed) {
    console.log("  FAIL  the probe CRASHED rather than reporting -- that grades as unnoticed\n");
    continue;
  }

  const named = mutation.expect.filter((fragment) =>
    result.names.some((n) => n.includes(fragment)),
  );
  if (result.failed > 0 && named.length === mutation.expect.length) {
    caught += 1;
    console.log(
      `  ok    the probe caught it -- ${result.failed} assertion(s) failed, including all ${mutation.expect.length} named\n`,
    );
  } else if (result.failed > 0) {
    console.log(
      `  FAIL  the probe failed (${result.failed}) but NOT on the named assertion(s): missing ${mutation.expect
        .filter((f) => !named.includes(f))
        .join("; ")}\n`,
    );
  } else {
    console.log("  FAIL  the probe stayed green -- this control is not being measured\n");
  }
}

console.log("Restoring and re-verifying...");
restore();
const after = runProbe();
if (after.crashed || after.failed !== 0) {
  die(
    "The probe is NOT green after restoring. The local database is left modified.",
    after.crashed ? "It crashed." : after.names.join("; "),
  );
}
console.log("  ok    the probe is green again, so every mutation was undone\n");

console.log(`${caught} of ${MUTATIONS.length} mutations behaved as designed.`);
process.exit(caught === MUTATIONS.length ? 0 : 1);
