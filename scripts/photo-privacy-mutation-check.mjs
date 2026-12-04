/**
 * Prove the photograph-visibility probe is not vacuous, by removing each
 * control on purpose and requiring the probe to notice.
 *
 * `photo-privacy-local-probe.mjs` answering "113 passed, 0 failed." is only
 * evidence if a passing run is distinguishable from a broken one. This
 * repository has shipped three photograph boundaries that READ correctly and
 * did not hold -- an inline `profile_photos` subquery, an inline
 * `member_blocks` subquery, and a storage policy whose block check was dead in
 * the direction that mattered. Every one of them would have survived a careful
 * reading. None survived a request.
 *
 * Six mutations, each reverting one part of
 * `20261204100100_photograph_visibility.sql`, and each naming the assertions
 * that MUST fail. A mutation that leaves the probe green is reported as a hole
 * in the probe, not as a success.
 *
 * Restoration is taken from the live catalogue rather than by re-running the
 * migration, so it cannot drift from what was really there.
 *
 * LOCAL ONLY, and not overridable.
 *
 *   npm run privacy:local:mutations
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { isLocalTarget } from "./lib/probe-target.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const shell = process.platform === "win32";
const npx = shell ? "npx.cmd" : "npx";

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

let linkedRef = null;
try {
  linkedRef = fs.readFileSync(path.join(root, "supabase/.temp/project-ref"), "utf8").trim();
} catch {
  /* not linked in this checkout */
}

const status = spawnSync(npx, ["supabase", "status", "-o", "env"], {
  cwd: root,
  encoding: "utf8",
  env: childEnv(),
  shell,
});
if (status.status !== 0) {
  die("The local Supabase stack is not running.", "", "See docs/18-local-validation.md.");
}

const parsed = {};
for (const line of (status.stdout ?? "").split(/\r?\n/)) {
  const m = /^([A-Z_0-9]+)="?([^"]*)"?$/.exec(line.trim());
  if (m) parsed[m[1]] = m[2];
}
const API_URL = parsed.API_URL;
if (!API_URL || !isLocalTarget(API_URL)) {
  die(`REFUSING: \`supabase status\` reported ${API_URL ?? "nothing"}, which is not localhost.`);
}
if (linkedRef && API_URL.includes(linkedRef)) {
  die(`REFUSING: the resolved target ${API_URL} IS the linked remote project.`);
}

/** The local database container, found rather than named. */
const dbContainer = (() => {
  const r = spawnSync(
    "docker",
    ["ps", "--filter", "name=supabase_db_", "--format", "{{.Names}}"],
    { encoding: "utf8", shell },
  );
  const name = (r.stdout ?? "")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)[0];
  if (!name) die("No running local Supabase database container was found.");
  return name;
})();

console.log(`local stack: ${API_URL}`);
console.log(`database:    ${dbContainer}\n`);

function psql(text, { label = "sql" } = {}) {
  const r = spawnSync(
    "docker",
    [
      "exec", "-i", dbContainer, "psql", "-U", "postgres",
      "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1",
    ],
    { input: text, encoding: "utf8" },
  );
  if (r.status !== 0) die(`SQL failed (${label}):`, (r.stderr || r.stdout || "").trim().slice(0, 1200));
  return r.stdout ?? "";
}

const scalar = (q, label) => psql(q, { label }).trim() || null;

// ---------------------------------------------------------------------------
// Preconditions
// ---------------------------------------------------------------------------

if (scalar("select (to_regtype('public.photo_visibility') is not null)::text;") !== "true") {
  die(
    "public.photo_visibility does not exist.",
    "Apply 20261204100100_photograph_visibility.sql first:",
    "  npx supabase migration up --local",
  );
}

const policyName = scalar(
  `select pol.polname from pg_policy pol
    where pol.polrelid = 'storage.objects'::regclass and pol.polcmd = 'r'
    order by pol.polname limit 1;`,
);
if (!policyName) die("No SELECT policy found on storage.objects.");

const policyCount = scalar(
  `select count(*)::text from pg_policy
    where polrelid='storage.objects'::regclass and polcmd='r';`,
);
if (policyCount !== "1") {
  die(
    `Expected exactly one SELECT policy on storage.objects, found ${policyCount}.`,
    "Two permissive policies OR together, which is its own defect. Fix that first.",
  );
}

console.log(`live policy:   "${policyName}"\n`);

// ---------------------------------------------------------------------------
// Snapshot, so restoration cannot drift from what was really there
// ---------------------------------------------------------------------------

console.log("Snapshotting the controls from the live catalogue...");

const FUNCTIONS = [
  { name: "photos_are_unlocked", args: "uuid, uuid", granted: false },
  { name: "photos_unlocked_for_me", args: "uuid", granted: true },
  { name: "photos_withheld", args: "uuid", granted: false },
  { name: "visible_photo_path", args: "uuid", granted: false },
  { name: "visible_photo_count", args: "uuid", granted: false },
  { name: "member_photos", args: "uuid", granted: true },
  { name: "member_profile", args: "uuid", granted: true },
];

const snapshot = [];

for (const fn of FUNCTIONS) {
  const def = scalar(
    `select pg_get_functiondef(p.oid) from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = '${fn.name}' limit 1;`,
  );
  if (!def) die(`public.${fn.name}(${fn.args}) does not exist.`);
  snapshot.push(def.endsWith(";") ? def : `${def};`);
  snapshot.push(
    `revoke execute on function public.${fn.name}(${fn.args}) from public, anon${fn.granted ? "" : ", authenticated"};`,
  );
  if (fn.granted) {
    snapshot.push(`grant execute on function public.${fn.name}(${fn.args}) to authenticated;`);
  }
}

const polDef = scalar(
  `select 'drop policy if exists ' || quote_ident(pol.polname) || ' on storage.objects;' || E'\\n' ||
          'create policy ' || quote_ident(pol.polname) || ' on storage.objects for select to ' ||
          (select string_agg(quote_ident(r.rolname), ', ') from pg_roles r where r.oid = any(pol.polroles)) ||
          ' using (' || pg_get_expr(pol.polqual, pol.polrelid) || ');'
     from pg_policy pol
    where pol.polname = '${policyName}' and pol.polrelid = 'storage.objects'::regclass;`,
);
if (!polDef) die(`Could not snapshot policy "${policyName}".`);
snapshot.push(polDef);

const RESTORE = snapshot.join("\n");
console.log(`  ok    ${FUNCTIONS.length} functions, their grants, and the photograph policy captured\n`);

const restore = () => psql(RESTORE, { label: "restore" });

/**
 * Run the probe and return the assertions that failed.
 *
 * ❗ It insists on seeing the probe's own summary line before believing any
 * result. `block-privacy-mutation-check.mjs` records why: a version that only
 * scanned for `FAIL` lines read a probe which DIED IN SETUP as "stayed green
 * with the rule removed" -- a false hole on every mutation at once. A harness
 * that reads a crash as a pass is the same class of defect the probes exist to
 * catch.
 */
function runProbe() {
  const r = spawnSync(
    process.execPath,
    ["--no-warnings", path.join(root, "scripts", "photo-privacy-local-probe.mjs")],
    {
      cwd: root,
      encoding: "utf8",
      env: childEnv({
        SUPABASE_URL: API_URL,
        SUPABASE_ANON_KEY: parsed.ANON_KEY,
        SUPABASE_SERVICE_ROLE_KEY: parsed.SERVICE_ROLE_KEY,
      }),
    },
  );
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  const summary = /^(\d+) passed, (\d+) failed\.$/m.exec(out);
  if (!summary) {
    die(
      "The probe did not run to completion, so nothing can be concluded.",
      "It printed no `N passed, M failed.` line. Last of its output:",
      "",
      ...out.trim().split("\n").slice(-12),
    );
  }
  const failed = [...out.matchAll(/^ {2}FAIL {2}(.+?)(?: {2}--.*)?$/gm)].map((m) => m[1].trim());
  const claimed = Number(summary[2]);
  if (claimed !== failed.length) {
    die(
      `The probe reported ${claimed} failure(s) but printed ${failed.length} FAIL line(s).`,
      "Refusing to grade a mutation against output this harness cannot parse.",
    );
  }
  return { out, failed };
}

// ---------------------------------------------------------------------------
// The mutations
// ---------------------------------------------------------------------------

/** The policy as `20261127100100` left it: no visibility term at all. */
const POLICY_WITHOUT_THE_TERM = `
  drop policy if exists ${JSON.stringify(policyName)} on storage.objects;
  create policy ${JSON.stringify(policyName)}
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
        )
      )
    );`;

/**
 * The wrapper the POLICY calls, running as the caller instead.
 *
 * This is the load-bearing `security definer` in the whole arrangement, and
 * which one that is was measured rather than reasoned about -- see the note on
 * REDUNDANT_DEFINER below, where the first version of this file guessed wrong.
 *
 * `photos_unlocked_for_me` is the only one of these functions a client role
 * ever enters from the outside: a row-level security predicate is evaluated as
 * `authenticated`, so this function begins executing as `authenticated` too.
 * As INVOKER it cannot even call `photos_are_unlocked`, which is revoked from
 * `authenticated` -- so the policy raises `permission denied for function
 * photos_are_unlocked` and every photograph read in the product fails. Loud and
 * closed, which is the better of the two bad directions, but still broken.
 *
 * `create or replace` and NOT `drop ... create`: the live policy depends on
 * this function, so dropping it is refused outright. Replacing it in place
 * changes `prosecdef` without disturbing the dependency, which is what makes
 * this mutation possible at all.
 */
const WRAPPER_NOT_SECURITY_DEFINER = `
  create or replace function public.photos_unlocked_for_me(p_owner uuid)
  returns boolean language sql stable security invoker set search_path = public
  as $fn$ select public.photos_are_unlocked(p_owner, auth.uid()); $fn$;
  revoke execute on function public.photos_unlocked_for_me(uuid) from public, anon;
  grant execute on function public.photos_unlocked_for_me(uuid) to authenticated;`;

/** A one-sided interest treated as a connection. */
const INTEREST_UNLOCKS = `
  create or replace function public.photos_are_unlocked(p_owner uuid, p_viewer uuid)
  returns boolean language sql stable security definer set search_path = public
  as $fn$
    select case
      when p_owner is null or p_viewer is null then false
      when p_owner = p_viewer then true
      when coalesce(
             (select p.photo_visibility from public.profiles p where p.id = p_owner),
             'connections_only'
           ) = 'eligible_members' then true
      else exists (
        select 1 from public.member_interests i
         where i.from_id = p_viewer and i.to_id = p_owner and i.kind = 'interested'
      )
    end;
  $fn$;`;

/** An ended connection still counted as a connection. */
const ENDED_STILL_COUNTS = `
  create or replace function public.photos_are_unlocked(p_owner uuid, p_viewer uuid)
  returns boolean language sql stable security definer set search_path = public
  as $fn$
    select case
      when p_owner is null or p_viewer is null then false
      when p_owner = p_viewer then true
      when coalesce(
             (select p.photo_visibility from public.profiles p where p.id = p_owner),
             'connections_only'
           ) = 'eligible_members' then true
      else exists (
        select 1 from public.connections c
         where c.member_a = least(p_owner, p_viewer)
           and c.member_b = greatest(p_owner, p_viewer)
      )
    end;
  $fn$;`;

/** `visible_photo_path` / `visible_photo_count` back to owner-relative. */
const CARD_PATHS_UNFILTERED = `
  create or replace function public.visible_photo_path(member uuid)
  returns text language sql stable security definer set search_path = public
  as $fn$
    select ph.storage_path from public.profile_photos ph
     where ph.profile_id = member
       and ph.moderation_state in ('approved', 'grandfathered')
     order by ph.position limit 1;
  $fn$;
  create or replace function public.visible_photo_count(member uuid)
  returns integer language sql stable security definer set search_path = public
  as $fn$
    select count(*)::integer from public.profile_photos ph
     where ph.profile_id = member
       and ph.moderation_state in ('approved', 'grandfathered');
  $fn$;`;

/** `member_photos` back to handing over every permitted path. */
const MEMBER_PHOTOS_UNFILTERED = `
  create or replace function public.member_photos(member_id uuid)
  returns table (storage_path text, photo_position smallint)
  language sql stable security definer set search_path = public
  as $fn$
    select ph.storage_path, ph.position
      from public.profile_photos ph
     where ph.profile_id = member_id
       and ph.moderation_state in ('approved', 'grandfathered')
       and exists (select 1 from public.member_profile(member_id))
     order by ph.position;
  $fn$;
  revoke execute on function public.member_photos(uuid) from public, anon;
  grant execute on function public.member_photos(uuid) to authenticated;`;

/**
 * The bit the placeholder's copy depends on, inverted into a promise.
 *
 * `photos_withheld` returning true for a member with no photograph is the
 * failure that puts "photographs are visible once you connect" on somebody who
 * has none -- an expectation the product created and cannot meet. It leaks
 * nothing, so no byte-level assertion catches it; only the card does.
 */
const WITHHELD_IGNORES_EXISTENCE = `
  create or replace function public.photos_withheld(p_owner uuid)
  returns boolean language sql stable security definer set search_path = public
  as $fn$
    select not public.photos_are_unlocked(p_owner, auth.uid());
  $fn$;`;

/*
 * The assertions that exist only because the bytes are refused.
 *
 * ❗ The probe's two anonymous-caller assertions are deliberately NOT in this
 * list, and the first version of this file had them here and was wrong. The
 * policy is `to authenticated`; an anonymous caller uses the `anon` role, so it
 * is refused before the policy's body is reached and stays refused with every
 * clause in that body deleted. Those assertions measure the role gate, which is
 * real and worth asserting -- just not evidence about this term. Expecting them
 * to fail reported a hole in the probe that was a hole in this file.
 */
const BYTES_REFUSED = [
  "V cannot download O's photograph",
  "...nor mint a signed URL for it",
  "...nor get one out of the BATCH sign call the web uses",
  "the remembered path no longer serves bytes",
  "and the bytes are not fetchable directly",
];

/* The assertions that exist only because the CARD is filtered. */
const CARD_FILTERED = [
  "photo_path is null",
  "photo_count is 0, not the real number",
  "...with no path on the discovery card",
];

const MUTATIONS = [
  {
    name: "the photograph policy, back to how 20261127100100 left it",
    why: "removes the visibility term entirely -- the bytes become reachable by anyone eligible",
    sql: POLICY_WITHOUT_THE_TERM,
    expect: BYTES_REFUSED,
  },
  {
    name: "photos_unlocked_for_me() loses SECURITY DEFINER",
    why: "the policy then enters it as `authenticated`, which may not execute photos_are_unlocked at all -- every photograph read in the product fails",
    sql: WRAPPER_NOT_SECURITY_DEFINER,
    // Over-restrictive rather than leaky, so the assertions that must fail are
    // the ones proving the default and a connection WORK. A control that breaks
    // in this direction is still a broken control, and a probe that only ever
    // checks for leaks would call it a pass.
    //
    // ❗ "O can download her own photograph" is deliberately NOT expected to
    // fail, and it was listed here once and had to be removed. The policy is
    // `own folder OR moderator OR (...)`, and Postgres short-circuits the OR:
    // for the owner's own object the first branch is true and the third is
    // never evaluated, so the raise never happens. That is the policy
    // behaving well -- requirement 5 survives even a broken visibility term --
    // and it is why the owner's access is not evidence about this mutation.
    expect: [
      "an unconnected member can download O's photograph",
      "C can download O's photograph",
    ],
  },
  {
    name: "a one-sided interest counted as a connection",
    why: "the currency this feature exists to not invent: interest spent to see a face",
    sql: INTEREST_UNLOCKS,
    expect: [
      "I still cannot download O's photograph",
      "...and the card still says restricted",
    ],
  },
  {
    name: "an ENDED connection still counted as a connection",
    why: "a member who walks away would go on showing their face to the person they walked away from",
    sql: ENDED_STILL_COUNTS,
    expect: [
      "E can no longer download it",
      "...and the conversation shows the placeholder again",
    ],
  },
  {
    name: "visible_photo_path / visible_photo_count back to owner-relative",
    why: "the card carries a path again -- which is most of the capability, and a count that leaks what the setting withholds",
    sql: CARD_PATHS_UNFILTERED,
    expect: CARD_FILTERED,
  },
  {
    name: "member_photos() hands over every permitted path",
    why: "the profile screen gets paths whose bytes 403, which renders as a broken image rather than a placeholder",
    sql: MEMBER_PHOTOS_UNFILTERED,
    expect: ["member_photos hands V no path to try"],
  },
  {
    name: "photos_withheld() stops asking whether a photograph exists",
    why: "puts 'visible once you connect' on a member who has no photograph -- a promise the product cannot keep",
    sql: WITHHELD_IGNORES_EXISTENCE,
    expect: ["...and photos_restricted is FALSE: nothing is being withheld"],
  },
];

// ---------------------------------------------------------------------------

console.log("Confirming the probe is green before breaking anything...");
{
  const { failed } = runProbe();
  if (failed.length) {
    die(
      "The probe is already failing, so a mutation would prove nothing.",
      "",
      ...failed.map((f) => `  - ${f}`),
    );
  }
  console.log("  ok    green\n");
}

let proved = 0;
const holes = [];

for (const mutation of MUTATIONS) {
  console.log(`MUTATION: ${mutation.name}`);
  console.log(`  (${mutation.why})`);
  psql(mutation.sql, { label: mutation.name });

  const { failed } = runProbe();
  const missed = mutation.expect.filter((e) => !failed.includes(e));

  if (failed.length === 0) {
    console.log("  HOLE  the probe stayed GREEN with the rule removed\n");
    holes.push(`${mutation.name}: probe stayed green`);
  } else if (missed.length) {
    console.log("  HOLE  the probe failed, but not on every named assertion");
    for (const m of missed) console.log(`          never failed: ${m}`);
    console.log("");
    holes.push(`${mutation.name}: ${missed.length} named assertion(s) did not fail`);
  } else {
    proved += 1;
    console.log(
      `  ok    the probe caught it -- ${failed.length} assertion(s) failed, including all ${mutation.expect.length} named\n`,
    );
  }

  restore();
}

// ---------------------------------------------------------------------------
// The fail-closed branches, asserted directly
// ---------------------------------------------------------------------------
//
// Not probe mutations, deliberately. An anonymous caller uses the `anon` role
// and the policy is `to authenticated`, so the policy is never reached and a
// mutation here would be undetectable through the Storage API -- which would
// make "the probe caught it" a false claim. So they are asserted where they
// live.

console.log("Asserting the fail-closed branches directly...");
{
  const asMember = (sql, sub) =>
    scalar(
      `begin;
       set local role authenticated;
       ${sub ? `set local request.jwt.claims = '{"sub":"${sub}","role":"authenticated"}';` : ""}
       ${sql}
       rollback;`,
    );

  const GHOST = "00000000-0000-0000-0000-000000000001";
  const ME = "00000000-0000-0000-0000-000000000002";

  const cases = [
    [
      "with no auth.uid(), photos_unlocked_for_me() answers",
      asMember(`select coalesce(public.photos_unlocked_for_me('${GHOST}')::text, 'null');`),
    ],
    [
      "with a null owner, photos_unlocked_for_me() answers",
      asMember("select coalesce(public.photos_unlocked_for_me(null)::text, 'null');", ME),
    ],
    [
      "for an owner with NO PROFILE ROW, photos_unlocked_for_me() answers",
      asMember(`select coalesce(public.photos_unlocked_for_me('${GHOST}')::text, 'null');`, ME),
    ],
  ];

  for (const [what, answer] of cases) {
    const good = answer === "false";
    console.log(`  ${good ? "ok   " : "HOLE "} ${what} ${answer} (want false)`);
    if (!good) holes.push(`${what} ${answer}`);
  }

  // Requirement 2, asserted against the catalogue rather than against a
  // fixture: every row that existed before this migration was backfilled with
  // the OLD behaviour, and every row inserted afterwards gets it too.
  const columnDefault = scalar(
    `select pg_get_expr(d.adbin, d.adrelid)
       from pg_attrdef d
       join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
      where d.adrelid = 'public.profiles'::regclass and a.attname = 'photo_visibility';`,
  );
  const defaultIsOldBehaviour = /eligible_members/.test(columnDefault ?? "");
  console.log(
    `  ${defaultIsOldBehaviour ? "ok   " : "HOLE "} profiles.photo_visibility defaults to ${columnDefault} (want eligible_members)`,
  );
  if (!defaultIsOldBehaviour) holes.push("the column default is not the existing behaviour");

  const restricted = scalar(
    "select count(*)::text from public.profiles where photo_visibility <> 'eligible_members';",
  );
  console.log(
    `  note  ${restricted} profile(s) on this stack have restricted their photographs`,
  );

  /*
   * ❗ REDUNDANT_DEFINER -- a measured finding, recorded here because the
   * obvious mutation for it proves nothing and a future reader will try it.
   *
   * `photos_are_unlocked` is also `security definer`, and dropping that marker
   * changes NOTHING observable: every one of its callers --
   * `photos_unlocked_for_me`, `photos_withheld`, `visible_photo_path`,
   * `visible_photo_count`, `member_photos` -- is itself `security definer` and
   * owned by `postgres`, which carries `rolbypassrls`. By the time execution
   * reaches the inner function the effective user is already a role that
   * bypasses `profiles`' row-level security, so an INVOKER body reads the
   * setting perfectly well. Measured on this stack, not reasoned about: with
   * the marker removed, the wrapper still answered `true` for an
   * `eligible_members` owner and the probe stayed green on all 113 assertions.
   *
   * The marker is kept anyway, and the catalogue is asserted here so it cannot
   * be dropped quietly. It is defence in depth against exactly one future
   * change: a caller that is NOT definer, or a grant that lets a client role
   * enter this function from the outside. That is not hypothetical -- it is the
   * shape of the `photo_is_publishable` trap in 20261127100100.
   */
  const innerIsDefiner = scalar(
    `select p.prosecdef::text from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'photos_are_unlocked';`,
  );
  console.log(
    `  ${innerIsDefiner === "true" ? "ok   " : "HOLE "} photos_are_unlocked() is still SECURITY DEFINER (redundant today, asserted so it stays)`,
  );
  if (innerIsDefiner !== "true") holes.push("photos_are_unlocked() is no longer security definer");

  const innerUngranted = scalar(
    `select (not has_function_privilege('authenticated',
              'public.photos_are_unlocked(uuid,uuid)', 'EXECUTE'))::text;`,
  );
  console.log(
    `  ${innerUngranted === "true" ? "ok   " : "HOLE "} ...and authenticated cannot execute it directly, so it cannot be asked about two other people`,
  );
  if (innerUngranted !== "true") holes.push("authenticated can execute photos_are_unlocked directly");

  // The column is not nullable, so there is no third state for a client to map
  // and no `t(undefined)` for an installed build to throw on.
  const notNull = scalar(
    `select a.attnotnull::text from pg_attribute a
      where a.attrelid = 'public.profiles'::regclass and a.attname = 'photo_visibility';`,
  );
  console.log(
    `  ${notNull === "true" ? "ok   " : "HOLE "} photo_visibility is NOT NULL, so there is no third state to map`,
  );
  if (notNull !== "true") holes.push("photo_visibility is nullable");
}

console.log("\nRestoring and re-verifying...");
restore();
{
  const { failed } = runProbe();
  if (failed.length) {
    die(
      "The stack was NOT restored cleanly. Rebuild it before trusting another run.",
      "",
      ...failed.map((f) => `  - ${f}`),
    );
  }
  console.log("  ok    the probe is green again, so every mutation was undone\n");
}

console.log(`${proved} of ${MUTATIONS.length} mutations behaved as designed.`);
if (holes.length) {
  console.log("\nHOLES:");
  for (const h of holes) console.log(`  - ${h}`);
  process.exit(1);
}
console.log("No mutation went unnoticed, and the fail-closed branches are asserted");
console.log("where the Storage API cannot reach them.");
