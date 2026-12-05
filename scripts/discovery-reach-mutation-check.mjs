/**
 * Prove `npm run reach:local` is measuring something.
 *
 *   npm run reach:local:mutations
 *
 * A green probe is evidence only if a red probe is reachable. This reinstates
 * the defect each control exists to prevent, one at a time, and requires the
 * probe to notice -- and to notice by failing the assertion that names the
 * thing, not merely by failing somewhere.
 *
 * ❗ The first mutation is the one this file exists for. `discovery_candidates`
 * excludes every row in `member_interests` regardless of kind, because a pass
 * is a decision. Narrowing that to `kind = 'interested'` would resurrect every
 * passed profile the moment a member looked further away -- which is precisely
 * the "silently recycled" failure the milestone forbids, is invisible to
 * types, lint and build, and reads as a perfectly sensible line of SQL.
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
  "supabase/migrations/20261205100100_discovery_reach.sql",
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
const DB_URL = parsed.DB_URL;
if (!API_URL || !DB_URL) die("Could not read API_URL / DB_URL from `supabase status`.");
if (!isLocalTarget(API_URL)) {
  die(`REFUSING: ${API_URL} is not localhost. This file rewrites database functions.`);
}

console.log(`local stack: ${API_URL}\n`);

/**
 * The local Postgres container, found rather than hardcoded.
 *
 * ❗ `supabase db query --local -f` cannot run this file's SQL. It sends the
 * file as a single prepared statement and answers `cannot insert multiple
 * commands into a prepared statement`, and every definition here is a function
 * body followed by its grants and comment. (The `--linked` path goes through
 * the Management API and does accept multiple commands, which is why the
 * production read-only checks elsewhere can use it. The two flags are not the
 * same transport.) So this goes through `psql` inside the container, over
 * stdin, which has neither limitation.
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

/** Run SQL against the local database only, as one script. */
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
 * Sliced at the first function rather than regex-stripped. The type and column
 * statements are not idempotent and cannot be replayed, but their `comment on`
 * text contains semicolons -- "city = their own city only; state = ..." -- so a
 * `[\s\S]*?;` strip cuts inside the string literal and leaves SQL that fails to
 * parse. Everything from the first `create or replace function` onwards is
 * idempotent by construction: create-or-replace, revoke, grant, comment.
 */
const FUNCTIONS_FROM = "create or replace function public.discovery_candidates";

function restore() {
  const text = fs.readFileSync(MIGRATION, "utf8");
  const at = text.indexOf(FUNCTIONS_FROM);
  if (at === -1) die(`Could not find "${FUNCTIONS_FROM}" in the migration.`);
  sql(text.slice(at), "restore");
}

/** Run the probe and return its assertion tally plus the failed assertions. */
function runProbe() {
  const result = spawnSync(process.execPath, [path.join(root, "scripts/local-discovery-reach.mjs")], {
    cwd: root,
    encoding: "utf8",
    env: childEnv(),
  });
  const out = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  const tally = /(\d+) passed, (\d+) failed\./.exec(out);
  if (!tally) {
    // A probe that crashed proves nothing either way, and must never be graded
    // as a probe that noticed. This is the lesson 20261204100100 wrote down.
    return { crashed: true, failed: 0, names: [], out };
  }
  const names = [...out.matchAll(/^ {2}FAIL {2}(.+?)(?: {2}--|$)/gm)].map((m) => m[1].trim());
  return { crashed: false, failed: Number(tally[2]), names, out };
}

const MUTATIONS = [
  {
    name: "a pass stops counting as a decision",
    why: "every passed profile reappears the moment the member looks further away -- the exact failure the milestone forbids",
    /*
     * Only assertions that MUST fail are named.
     *
     * "returns exactly the original deck" deliberately is not one of them, and
     * the reason is worth keeping: the probe captures that original deck on the
     * same run, so under this mutation it captures an already-recycled deck and
     * then correctly observes that widening reproduces it. An expectation that
     * named it would be demanding the probe fail an assertion that is still
     * true, which is how a mutation harness starts reporting fiction.
     */
    expect: [
      "a profile passed over, in the member's own city is absent",
      "no passed profile reappears",
    ],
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
                 c.state as my_state, p.suspended_at is not null as suspended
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
          and not exists (select 1 from public.member_blocks b
                where (b.blocker_id = me.id and b.blocked_id = p.id)
                   or (b.blocker_id = p.id and b.blocked_id = me.id))
          -- THE MUTATION: only an expressed interest counts.
          and not exists (select 1 from public.member_interests i
                where i.from_id = me.id and i.to_id = p.id and i.kind = 'interested')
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
    name: "the reach is ignored and every member stays nationwide",
    why: "the control reads as working, writes a value, and changes nothing -- a setting that lies",
    expect: ["elsewhere in own state is gone", "another state is gone", "nothing outside the member's own city survives"],
    sql: `
      create or replace function public.discover_members(
        max_results integer default 10, page_offset integer default 0,
        min_age integer default null, max_age integer default null,
        city_ids uuid[] default null, language_ids uuid[] default null,
        relationship_statuses public.relationship_status[] default null,
        religions public.religion[] default null)
      returns setof public.member_card
      language sql stable security definer set search_path = public as $fn$
        with me as (select p.id from public.profiles p where p.id = auth.uid()),
        candidates as (
          select c.member_id, c.tier from public.discovery_candidates(
            min_age, max_age, city_ids, language_ids, relationship_statuses, religions) c)
        select p.id, p.first_name, date_part('year', age(p.date_of_birth))::integer,
          coalesce(c.name, p.other_city), c.state, p.relationship_status, p.gender,
          coalesce((select array_agg(l.name order by l.name) from public.profile_languages pl
            join public.languages l on l.id = pl.language_id where pl.profile_id = p.id), '{}'::text[]),
          p.about, p.looking_for, public.visible_photo_path(p.id), public.visible_photo_count(p.id),
          public.phone_is_verified(p.phone_verified_at, p.phone_verified_via),
          u.email_confirmed_at is not null, public.disclosed_religion(p.religion),
          public.photos_withheld(p.id)
        from candidates k
        join public.profiles p on p.id = k.member_id
        join auth.users u on u.id = p.id
        left join public.cities c on c.id = p.city_id, me
        order by k.tier, md5(p.id::text || me.id::text || current_date::text)
        limit greatest(0, least(coalesce(max_results, 10), 50))
        offset greatest(0, coalesce(page_offset, 0));
      $fn$;`,
  },
  {
    name: "an explicit city selection is intersected with the reach instead of overriding it",
    why: "a member who narrows to their city and then picks a far city by hand gets an empty deck for asking a more precise question",
    expect: ["an explicit far city returns the far city's members"],
    sql: `
      create or replace function public.discover_members(
        max_results integer default 10, page_offset integer default 0,
        min_age integer default null, max_age integer default null,
        city_ids uuid[] default null, language_ids uuid[] default null,
        relationship_statuses public.relationship_status[] default null,
        religions public.religion[] default null)
      returns setof public.member_card
      language sql stable security definer set search_path = public as $fn$
        with me as (select p.id, p.discovery_reach as my_reach from public.profiles p where p.id = auth.uid()),
        candidates as (
          select c.member_id, c.tier from public.discovery_candidates(
            min_age, max_age, city_ids, language_ids, relationship_statuses, religions) c, me
          -- THE MUTATION: the reach always speaks, even over an explicit filter.
          where case me.my_reach when 'city' then c.tier = 0
                                 when 'state' then c.tier <= 1 else true end)
        select p.id, p.first_name, date_part('year', age(p.date_of_birth))::integer,
          coalesce(c.name, p.other_city), c.state, p.relationship_status, p.gender,
          coalesce((select array_agg(l.name order by l.name) from public.profile_languages pl
            join public.languages l on l.id = pl.language_id where pl.profile_id = p.id), '{}'::text[]),
          p.about, p.looking_for, public.visible_photo_path(p.id), public.visible_photo_count(p.id),
          public.phone_is_verified(p.phone_verified_at, p.phone_verified_via),
          u.email_confirmed_at is not null, public.disclosed_religion(p.religion),
          public.photos_withheld(p.id)
        from candidates k
        join public.profiles p on p.id = k.member_id
        join auth.users u on u.id = p.id
        left join public.cities c on c.id = p.city_id, me
        order by k.tier, md5(p.id::text || me.id::text || current_date::text)
        limit greatest(0, least(coalesce(max_results, 10), 50))
        offset greatest(0, coalesce(page_offset, 0));
      $fn$;`,
  },
  {
    name: "the counts apply the reach they exist to describe",
    why: "an empty city deck can then only ever say '0 further away', which is the one answer that makes the offer pointless",
    expect: ["narrowing the reach does not change the counts"],
    sql: `
      create or replace function public.discovery_availability(
        min_age integer default null, max_age integer default null,
        city_ids uuid[] default null, language_ids uuid[] default null,
        relationship_statuses public.relationship_status[] default null,
        religions public.religion[] default null)
      returns table (in_city integer, in_state integer, elsewhere integer)
      language sql stable security definer set search_path = public as $fn$
        with me as (select p.discovery_reach as my_reach from public.profiles p where p.id = auth.uid())
        select count(*) filter (where c.tier = 0)::integer,
               count(*) filter (where c.tier = 1)::integer,
               count(*) filter (where c.tier = 2)::integer
        from public.discovery_candidates(
          min_age, max_age, city_ids, language_ids, relationship_statuses, religions) c, me
        -- THE MUTATION: the count is filtered by the very line it reports past.
        where case me.my_reach when 'city' then c.tier = 0
                               when 'state' then c.tier <= 1 else true end;
      $fn$;`,
  },
  {
    name: "demonstration isolation is dropped from the moved clause",
    why: "the eligibility clause MOVED in this migration, and a clause that moves is a clause that can lose a term; this one would put fabricated profiles in front of real members",
    expect: ["a demonstration account, in a real member's deck is absent", "a demonstration account meets only demonstration accounts"],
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
                 p.seeking as my_seeking, c.state as my_state,
                 p.suspended_at is not null as suspended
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
          and p.id <> me.id
          -- THE MUTATION: the account_kind term is gone.
          and p.first_name is not null and p.date_of_birth is not null
          and not me.suspended and p.suspended_at is null
          and public.genders_are_compatible(me.my_seeking, me.my_gender, p.seeking, p.gender)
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
    name: "discovery_candidates becomes a client surface",
    why: "an unlimited list of ids is a directory, and the limit is the thing that stops discovery being one",
    expect: ["authenticated cannot call discovery_candidates"],
    sql: `grant execute on function public.discovery_candidates(
            integer, integer, uuid[], uuid[],
            public.relationship_status[], public.religion[]) to authenticated;`,
  },
];

let caught = 0;

console.log("Baseline: the probe must be green before anything is broken.\n");
const baseline = runProbe();
if (baseline.crashed || baseline.failed !== 0) {
  die(
    "The probe is not green to begin with, so nothing below would mean anything.",
    baseline.crashed ? "It crashed rather than reporting a tally." : `${baseline.failed} failed.`,
  );
}
console.log("  ok    baseline is green\n");

for (const mutation of MUTATIONS) {
  console.log(`MUTATION: ${mutation.name}`);
  console.log(`  (${mutation.why})`);
  sql(mutation.sql, mutation.name);

  const result = runProbe();
  restore();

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
  die("The probe is NOT green after restoring. The local database is left modified.");
}
console.log("  ok    the probe is green again, so every mutation was undone\n");

console.log(`${caught} of ${MUTATIONS.length} mutations behaved as designed.`);
process.exit(caught === MUTATIONS.length ? 0 : 1);
