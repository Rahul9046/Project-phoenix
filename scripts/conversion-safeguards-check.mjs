/**
 * Does `scripts/sql/convert-demonstration-accounts.sql` abort ITSELF when a
 * precondition differs?
 *
 * That file is a runbook that will be run by hand, once, against production, on
 * five accounts that 30 real members have expressed interest in. Its value is
 * entirely in its refusals, and a refusal nobody has triggered is a comment.
 *
 * So each precondition is broken here and the file is run unedited -- the same
 * bytes an operator will paste -- and the assertion is on what the database
 * holds afterwards, not on what the output said. The fixtures deliberately
 * carry the five PRODUCTION ids and the real `@seed.eraya.invalid` domain, so
 * the transaction under test needs no modification to run.
 *
 * The last line of that file is an unconditional `commit;`. Every abort case
 * below therefore also proves the thing that matters most: a `raise exception`
 * leaves the transaction aborted, so that COMMIT performs a ROLLBACK and
 * nothing depends on an operator reading a row count.
 *
 * LOCAL ONLY. Runs inside the local stack's own database container, which
 * cannot be a hosted project whatever any environment variable says. It creates
 * and deletes auth users.
 *
 *   npm run conversion:local
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { isLocalTarget } from "./lib/probe-target.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const shell = process.platform === "win32";
const npx = shell ? "npx.cmd" : "npx";
const SQL_FILE = path.join(root, "scripts", "sql", "convert-demonstration-accounts.sql");

function die(...lines) {
  console.error("");
  for (const line of lines) console.error(line);
  console.error("");
  process.exit(2);
}

function childEnv() {
  const env = { ...process.env };
  delete env.ERAYA_PROBE_ALLOW_REMOTE;
  return env;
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
const API_URL = /API_URL="?([^"\r\n]*)"?/.exec(status.stdout ?? "")?.[1];
if (!API_URL || !isLocalTarget(API_URL)) {
  die(`REFUSING: \`supabase status\` reported ${API_URL ?? "nothing"}, which is not localhost.`);
}

const dbContainer = (() => {
  const r = spawnSync("docker", ["ps", "--filter", "name=supabase_db_", "--format", "{{.Names}}"], {
    encoding: "utf8",
    shell,
  });
  const name = (r.stdout ?? "")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)[0];
  if (!name) die("No running local Supabase database container was found.", "", "  npx supabase start");
  return name;
})();

console.log(`local stack: ${API_URL}`);
console.log(`database:    ${dbContainer}`);
console.log(`under test:  ${path.relative(root, SQL_FILE)}\n`);

const PSQL = ["psql", "-U", "postgres", "-X", "-q", "-A", "-t"];

function psql(text) {
  const r = spawnSync("docker", ["exec", "-i", dbContainer, ...PSQL, "-v", "ON_ERROR_STOP=1"], {
    input: text,
    encoding: "utf8",
  });
  return { code: r.status, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() };
}

/** Run the committed file exactly as an operator would. */
function runConversion() {
  const r = spawnSync("docker", ["exec", "-i", dbContainer, ...PSQL, "-v", "ON_ERROR_STOP=1"], {
    input: fs.readFileSync(SQL_FILE, "utf8"),
    encoding: "utf8",
  });
  return { code: r.status, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() };
}

const demoCount = () =>
  Number(psql("select count(*) from public.profiles where account_kind = 'demonstration';").out);
const interests = () => Number(psql("select count(*) from public.member_interests;").out);

let pass = 0;
let fail = 0;
const failures = [];
function ok(cond, what, detail = "") {
  if (cond) {
    pass += 1;
    console.log(`  ok    ${what}`);
  } else {
    fail += 1;
    console.log(`  FAIL  ${what}${detail ? `  -- ${detail}` : ""}`);
    failures.push(what + (detail ? ` (${detail})` : ""));
  }
}
const section = (s) => console.log(`\n${s}`);

// The five, as recorded in the Stage 5B.3A inventory. Used here so the file
// under test is the production one, byte for byte.
const IDS = {
  "31904f6e-5171-4c7d-9dcc-3365198fd92a": "Sampa",
  "73e713d6-8ab8-4116-99a5-74ad04d3ed5f": "Moumita",
  "f633d7be-760d-4894-b684-4c0b5ba1609c": "Swarnalata",
  "6d9fd80c-05f0-4478-9e45-4755cb3e5898": "Neha",
  "7f51effd-3265-4ef7-824c-b10efa2be189": "Jemima",
};
const WIPE = `delete from auth.users
   where email like '%@seed.eraya.invalid' or email like '%@conv-real.local';`;

function seedUser(email, id = null) {
  return `
    insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', ${id ? `'${id}'` : "gen_random_uuid()"},
            'authenticated', 'authenticated', '${email}', now(),
            '{"provider":"email","providers":["email"]}', '{}', now(), now())
    returning id;`;
}

function buildFixtures({ extraSeed = false, omit = null, alreadyConverted = null } = {}) {
  psql(WIPE);
  let n = 0;
  for (const [id, name] of Object.entries(IDS)) {
    if (omit === id) continue;
    psql(seedUser(`seed-${n}@seed.eraya.invalid`, id));
    psql(`update public.profiles set first_name = '${name}', gender = 'woman',
            seeking = '{man}'::gender[], date_of_birth = '1990-01-01',
            other_city = 'Kolkata', relationship_status = 'divorced',
            onboarding_stage = 'onboarding_completed',
            account_kind = '${alreadyConverted === id ? "demonstration" : "member"}'
          where id = '${id}';`);
    n += 1;
  }

  // A real member, so "the rest of the population" is not empty and there is
  // history for the transaction to insist it has not touched.
  const real = psql(seedUser("real@conv-real.local")).out.trim();
  psql(`update public.profiles set first_name = 'Ravi', gender = 'man',
          seeking = '{woman}'::gender[], date_of_birth = '1989-02-02',
          other_city = 'Pune', relationship_status = 'divorced',
          onboarding_stage = 'onboarding_completed' where id = '${real}';`);
  const target = omit === Object.keys(IDS)[0] ? Object.keys(IDS)[1] : Object.keys(IDS)[0];
  psql(`insert into public.member_interests (from_id, to_id, kind)
         values ('${real}', '${target}', 'interested');`);

  if (extraSeed) psql(seedUser("unexpected@seed.eraya.invalid"));
  return real;
}

// ---------------------------------------------------------------------------

section("1. The happy path: the five reviewed accounts, all ordinary members");
buildFixtures();
{
  const before = interests();
  const r = runConversion();
  ok(r.code === 0, "the transaction commits", r.err.split("\n")[0]);
  ok(demoCount() === 5, "exactly five accounts are demonstration accounts", `got ${demoCount()}`);
  ok(interests() === before, "the historical interest is untouched", `${before} -> ${interests()}`);
  ok(/OK: 5 accounts converted/.test(r.err + r.out), "and it says what it did");
}

section("2. A sixth account holds the reserved domain");
buildFixtures({ extraSeed: true });
{
  const r = runConversion();
  ok(r.code !== 0, "it aborts");
  ok(/provenance names 6 account/.test(r.err), "...naming the count it found", r.err.split("\n")[0]);
  ok(demoCount() === 0, "...and converted nothing, despite the unconditional COMMIT");
}

section("3. One of the five is missing");
buildFixtures({ omit: "6d9fd80c-05f0-4478-9e45-4755cb3e5898" });
{
  const r = runConversion();
  ok(r.code !== 0, "it aborts");
  ok(/provenance names 4 account/.test(r.err), "...naming the count it found", r.err.split("\n")[0]);
  ok(demoCount() === 0, "...and converted nothing");
}

section("4. Five accounts, but not the five that were reviewed");
buildFixtures({ omit: "7f51effd-3265-4ef7-824c-b10efa2be189" });
psql(seedUser("substitute@seed.eraya.invalid"));
{
  const r = runConversion();
  ok(r.code !== 0, "it aborts");
  ok(
    /not the five reviewed accounts/.test(r.err),
    "...because the id cross-check disagrees with provenance",
    r.err.split("\n")[0],
  );
  ok(demoCount() === 0, "...and converted nothing");
}

section("5. One of the five is already converted");
buildFixtures({ alreadyConverted: "31904f6e-5171-4c7d-9dcc-3365198fd92a" });
{
  const r = runConversion();
  ok(r.code !== 0, "it aborts");
  ok(/Refusing a partial re-run/.test(r.err), "...refusing a partial re-run", r.err.split("\n")[0]);
  ok(demoCount() === 1, "...and leaves that one exactly as it found it", `got ${demoCount()}`);
}

section("6. Running it twice");
buildFixtures();
{
  const first = runConversion();
  ok(first.code === 0 && demoCount() === 5, "the first run succeeds");
  const second = runConversion();
  ok(second.code !== 0, "the second aborts rather than silently doing nothing");
  ok(demoCount() === 5, "...and the five stay converted", `got ${demoCount()}`);
}

section("7. Nothing holds the reserved domain at all");
psql(`delete from auth.users where email like '%@seed.eraya.invalid';`);
{
  const r = runConversion();
  ok(r.code !== 0, "it aborts");
  ok(/Nothing to convert/.test(r.err), "...saying so plainly", r.err.split("\n")[0]);
}

psql(WIPE);

console.log(`\n${pass} passed, ${fail} failed.`);
if (failures.length) {
  console.log("\nFailures:");
  for (const f of failures) console.log(`  - ${f}`);
}
process.exit(fail ? 1 : 0);
