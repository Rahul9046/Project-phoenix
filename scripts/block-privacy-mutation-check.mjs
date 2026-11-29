/**
 * Prove the block-privacy probe is not vacuous, by putting the defect back on
 * purpose and requiring the probe to notice.
 *
 * `block-privacy-local-probe.mjs` answering "54 passed, 0 failed" is only
 * evidence if a passing run is distinguishable from a broken one -- and this
 * particular defect is the strongest argument for that discipline in the whole
 * repository. The broken predicate READ correctly. It said
 * `b.blocked_id = auth.uid() and b.blocker_id = <owner>`, which is exactly the
 * right question; it simply could never see a row to answer it with. No amount
 * of reading the policy would have found that. Only a request made as the
 * blocked member does.
 *
 * So each mutation below reverts part of
 * `20261126120100_photograph_block_enforcement.sql` and requires the NAMED
 * assertions to fail. A mutation that leaves the probe green is reported as a
 * hole in the probe, not a success.
 *
 * Restoration is taken from the live catalogue rather than by re-running the
 * migration, so it cannot drift from what was really there.
 *
 * LOCAL ONLY, and not overridable.
 *
 *   npm run blocks:local:mutations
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
if (status.status !== 0) die("The local Supabase stack is not running.", "", "See docs/18-local-validation.md.");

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
  const r = spawnSync("docker", ["ps", "--filter", "name=supabase_db_", "--format", "{{.Names}}"], {
    encoding: "utf8",
    shell,
  });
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
    ["exec", "-i", dbContainer, "psql", "-U", "postgres", "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"],
    { input: text, encoding: "utf8" },
  );
  if (r.status !== 0) die(`SQL failed (${label}):`, (r.stderr || r.stdout || "").trim().slice(0, 1200));
  return r.stdout ?? "";
}

const scalar = (q, label) => psql(q, { label }).trim() || null;

// ---------------------------------------------------------------------------
// Which shape are we on, and what is the live policy called?
// ---------------------------------------------------------------------------

const moderationPresent = scalar(
  "select (to_regprocedure('public.photo_is_publishable(text)') is not null)::text;",
) === "true";

const policyName = scalar(
  `select pol.polname from pg_policy pol
    where pol.polrelid = 'storage.objects'::regclass and pol.polcmd = 'r'
    order by pol.polname limit 1;`,
);
if (!policyName) die("No SELECT policy found on storage.objects.");

const policyCount = scalar(
  `select count(*)::text from pg_policy where polrelid='storage.objects'::regclass and polcmd='r';`,
);
if (policyCount !== "1") {
  die(
    `Expected exactly one SELECT policy on storage.objects, found ${policyCount}.`,
    "Two permissive policies OR together, which is its own defect. Fix that first.",
  );
}

console.log(`schema shape:  content moderation ${moderationPresent ? "APPLIED" : "ABSENT"}`);
console.log(`live policy:   "${policyName}"\n`);

// ---------------------------------------------------------------------------
// Snapshot, so restoration cannot drift from what was really there
// ---------------------------------------------------------------------------

console.log("Snapshotting the controls from the live catalogue...");

const snapshot = [];

const fnDef = scalar(
  `select pg_get_functiondef(p.oid) from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'not_blocked' limit 1;`,
);
if (!fnDef) die("public.not_blocked(uuid) does not exist. Apply 20261126120100 first.");
snapshot.push(fnDef.endsWith(";") ? fnDef : `${fnDef};`);
snapshot.push("revoke execute on function public.not_blocked(uuid) from public, anon;");
snapshot.push("grant execute on function public.not_blocked(uuid) to authenticated;");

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
console.log("  ok    public.not_blocked(uuid), its grants, and the photograph policy captured\n");

const restore = () => psql(RESTORE, { label: "restore" });

/**
 * Run the probe and return the assertions that failed.
 *
 * ❗ It insists on seeing the probe's own summary line before believing any
 * result, and that insistence is not decoration. The first version of this
 * file only scanned for `FAIL` lines, so a probe that DIED IN SETUP produced
 * zero of them and was reported as "stayed green with the rule removed" -- a
 * false hole, on every mutation at once. A harness that reads a crash as a pass
 * is the same class of defect the probes exist to catch, and it cost an hour
 * here before the cause was obvious.
 */
function runProbe() {
  const r = spawnSync(
    process.execPath,
    ["--no-warnings", path.join(root, "scripts", "block-privacy-local-probe.mjs")],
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
      "It printed no `N passed, M failed` line. Last of its output:",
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

/** The predicate as it stood before the fix, on whichever shape we are on. */
const INLINE_BLOCK_SUBQUERY = `
  not exists (
    select 1 from public.member_blocks b
    where (
      b.blocker_id = (select auth.uid())
      and b.blocked_id::text = (storage.foldername(name))[1]
    ) or (
      b.blocked_id = (select auth.uid())
      and b.blocker_id::text = (storage.foldername(name))[1]
    )
  )`;

const ORIGINAL_POLICY = `
  drop policy if exists ${JSON.stringify(policyName)} on storage.objects;
  create policy ${JSON.stringify(policyName)}
    on storage.objects for select to authenticated
    using (
      bucket_id = 'profile-photos'
      and (
        (storage.foldername(name))[1] = (select auth.uid())::text
        or public.is_moderator()
        or (
          ${moderationPresent ? "public.photo_is_publishable(name) and" : ""}
          public.may_meet(((storage.foldername(name))[1])::uuid)
          and ${INLINE_BLOCK_SUBQUERY}
        )
      )
    );`;

/** Only "did I block them?", which is what a member's own RLS can see. */
const ONE_DIRECTION_ONLY = `
  create or replace function public.not_blocked(other uuid)
  returns boolean language sql stable security definer set search_path = public
  as $fn$
    select auth.uid() is not null and other is not null
       and not exists (
         select 1 from public.member_blocks b
          where b.blocker_id = auth.uid() and b.blocked_id = other
       );
  $fn$;`;

/**
 * Correct body, but running as the caller -- so it sees only its own blocks.
 *
 * `create or replace` and NOT `drop ... create`: the live policy depends on this
 * function, so dropping it is refused outright. Replacing it in place changes
 * `prosecdef` without disturbing the dependency, which is what makes this
 * mutation possible at all.
 */
const NOT_SECURITY_DEFINER = `
  create or replace function public.not_blocked(other uuid)
  returns boolean language sql stable security invoker set search_path = public
  as $fn$
    select auth.uid() is not null and other is not null
       and not exists (
         select 1 from public.member_blocks b
          where (b.blocker_id = auth.uid() and b.blocked_id = other)
             or (b.blocker_id = other and b.blocked_id = auth.uid())
       );
  $fn$;
  revoke execute on function public.not_blocked(uuid) from public, anon;
  grant execute on function public.not_blocked(uuid) to authenticated;`;

// Assertions that exist only because the blocked party is refused. Each is a
// distinct line in the probe, and each was failing before the fix.
const BLOCKED_PARTY_ASSERTIONS = [
  "B (the blocked party) cannot download A's photograph",
  "A (the blocked party) cannot download B's photograph",
  "the remembered path no longer serves bytes to A",
  "E cannot download D's photograph either",
];

const MUTATIONS = [
  {
    name: "the photograph policy, back to the inline member_blocks subquery",
    why: "the original defect: a policy predicate runs as the caller, and member_blocks RLS hides a block somebody else created",
    sql: ORIGINAL_POLICY,
    expect: BLOCKED_PARTY_ASSERTIONS,
  },
  {
    name: "not_blocked() checks only the blocks the caller created",
    why: "drops the 'did this person block me?' half, which is the half that was dead before",
    sql: ONE_DIRECTION_ONLY,
    expect: BLOCKED_PARTY_ASSERTIONS,
  },
  {
    name: "not_blocked() keeps both directions but loses SECURITY DEFINER",
    why: "running as the caller puts it back under member_blocks' own RLS, so the correct body still cannot see the row",
    sql: NOT_SECURITY_DEFINER,
    expect: BLOCKED_PARTY_ASSERTIONS,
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
    console.log(`  HOLE  the probe failed, but not on every named assertion`);
    for (const m of missed) console.log(`          never failed: ${m}`);
    console.log("");
    holes.push(`${mutation.name}: ${missed.length} named assertion(s) did not fail`);
  } else {
    proved += 1;
    console.log(`  ok    the probe caught it -- ${failed.length} assertion(s) failed, including all ${mutation.expect.length} named\n`);
  }

  restore();
}

// ---------------------------------------------------------------------------
// The fail-closed property, asserted directly.
// ---------------------------------------------------------------------------
//
// Not a probe mutation, deliberately. An anonymous caller uses the `anon` role
// and the policy is `to authenticated`, so the policy is never reached and a
// mutation here would be undetectable through the Storage API -- which would
// make "the probe caught it" a false claim. So it is asserted where it lives.

console.log("Asserting the fail-closed property directly (no session => false)...");
{
  const withoutSession = scalar(
    `begin;
     set local role authenticated;
     select coalesce(public.not_blocked('00000000-0000-0000-0000-000000000001')::text, 'null');
     rollback;`,
    "fail-closed",
  );
  const nullTarget = scalar(
    `begin;
     set local role authenticated;
     set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}';
     select coalesce(public.not_blocked(null)::text, 'null');
     rollback;`,
    "null target",
  );
  const okNoSession = withoutSession === "false";
  const okNullTarget = nullTarget === "false";
  console.log(
    `  ${okNoSession ? "ok   " : "HOLE "} with no auth.uid(), not_blocked() answers ${withoutSession} (want false)`,
  );
  console.log(
    `  ${okNullTarget ? "ok   " : "HOLE "} with a null target, not_blocked() answers ${nullTarget} (want false)`,
  );
  if (!okNoSession) holes.push("not_blocked() does not fail closed without a session");
  if (!okNullTarget) holes.push("not_blocked() does not fail closed on a null target");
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
console.log("No mutation went unnoticed, and the fail-closed branch is asserted");
console.log("where the Storage API cannot reach it.");
console.log(`Shape: content moderation ${moderationPresent ? "APPLIED" : "ABSENT"}.`);
