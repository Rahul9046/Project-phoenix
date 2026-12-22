/**
 * Run the beta rewards programme runtime probe against the local stack, and
 * make it structurally impossible for this command to reach production.
 *
 * The same arrangement, and the same reasoning, as `local-engagement.mjs`: the
 * probe it runs creates accounts, registers them for a campaign, edits the
 * campaign, forges timestamps, uploads image bytes, **grants a complimentary
 * subscription** and deletes every account it made. So the target is resolved
 * from `supabase status` rather than trusted from the environment, the remote
 * escape hatch is stripped from the child's environment, and a non-localhost
 * target is refused with no override.
 *
 * ❗ The subscription is the one that makes this non-negotiable. The probe
 * turns `ops_config.beta_rewards_activation_enabled` on, activates a reward,
 * and turns it off again. On production that sequence would grant a real
 * twelve-month membership and leave the switch flipped if it crashed in
 * between.
 *
 *   npm run beta:local
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { isLocalTarget } from "./lib/probe-target.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function die(...lines) {
  console.error("");
  for (const line of lines) console.error(line);
  console.error("");
  process.exit(2);
}

/*
 * The environment the probe gets. Built by subtraction: start from the real
 * environment, then remove the one variable that could redirect a writing
 * probe at a hosted project.
 */
function childEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  delete env.ERAYA_PROBE_ALLOW_REMOTE;
  return env;
}

if (process.env.ERAYA_PROBE_ALLOW_REMOTE) {
  console.log(
    `note: ERAYA_PROBE_ALLOW_REMOTE is set to "${process.env.ERAYA_PROBE_ALLOW_REMOTE}" ` +
      "in this shell.\n      It is removed from the environment the probe runs in.\n",
  );
}

let linkedRef = null;
try {
  linkedRef = fs
    .readFileSync(path.join(root, "supabase/.temp/project-ref"), "utf8")
    .trim();
} catch {
  /* not linked in this checkout */
}

if (linkedRef) {
  console.log(`This checkout is LINKED to remote project "${linkedRef}".`);
  console.log("No command below passes --linked, and the target is checked against");
  console.log("localhost before anything runs.\n");
}

console.log("Reading `npx supabase status`...");
const status = spawnSync(
  process.platform === "win32" ? "npx.cmd" : "npx",
  ["supabase", "status", "-o", "env"],
  {
    cwd: root,
    encoding: "utf8",
    env: childEnv(),
    shell: process.platform === "win32",
  },
);

if (status.status !== 0) {
  die(
    "The local Supabase stack is not running.",
    "",
    (status.stderr || status.stdout || "").trim().split("\n").slice(0, 6).join("\n"),
    "",
    "Bring it up the way docs/18-local-validation.md describes -- the default",
    "privileges have to be in place BEFORE the migrations, or every member",
    "request answers 42501 and every assertion passes on a missing GRANT.",
    "",
    "Storage must be running for this probe: §13 signs a real screenshot.",
  );
}

const parsed = {};
for (const line of (status.stdout ?? "").split(/\r?\n/)) {
  const m = /^([A-Z_0-9]+)="?([^"]*)"?$/.exec(line.trim());
  if (m) parsed[m[1]] = m[2];
}

const API_URL = parsed.API_URL;
const ANON = parsed.ANON_KEY;
const SERVICE = parsed.SERVICE_ROLE_KEY;

if (!API_URL || !ANON || !SERVICE) {
  die("Could not read API_URL / ANON_KEY / SERVICE_ROLE_KEY from `supabase status`.");
}

// The check that matters. No flag turns this off.
if (!isLocalTarget(API_URL)) {
  die(
    `REFUSING: \`supabase status\` reported ${API_URL}, which is not localhost.`,
    "",
    "This probe creates accounts, edits the live campaign, grants a",
    "complimentary subscription and deletes several accounts. It runs on a",
    "disposable local stack or it does not run.",
    linkedRef ? `The linked remote project is "${linkedRef}".` : "",
  );
}

if (linkedRef && API_URL.includes(linkedRef)) {
  die(`REFUSING: the resolved target ${API_URL} IS the linked remote project.`);
}

/*
 * ❗ The privilege check, before anything is trusted.
 *
 * `eraya-local-stack-privilege-trap`: a stack built by `supabase migration up`
 * alone hands `authenticated` no SELECT on any table, so every member request
 * answers 42501 and every "a member cannot do X" assertion passes on a missing
 * GRANT rather than on the rule under test. It does not fail. It passes.
 */
const privilege = spawnSync(
  "docker",
  [
    "exec",
    "supabase_db_eraya",
    "psql",
    "-U",
    "postgres",
    "-At",
    "-c",
    "select has_table_privilege('authenticated','public.profiles','SELECT');",
  ],
  { cwd: root, encoding: "utf8", env: childEnv() },
);

if ((privilege.stdout ?? "").trim() !== "t") {
  die(
    "REFUSING: `authenticated` has no SELECT on public.profiles.",
    "",
    "This stack was built without the hosted project's default privileges, so",
    "every member request below would answer 42501 and every assertion would",
    "pass while measuring nothing at all.",
    "",
    "Rebuild it in the order docs/18-local-validation.md gives:",
    "  1. hold supabase/migrations aside",
    "  2. npx supabase stop --no-backup && npx supabase start",
    "  3. docker exec -i supabase_db_eraya psql -U postgres < scripts/sql/local-default-privileges.sql",
    "  4. restore the migrations, then npx supabase migration up --local",
  );
}

console.log(`local stack: ${API_URL}`);
console.log("privileges:  authenticated can SELECT public.profiles\n");

const probe = spawnSync(
  process.execPath,
  ["--no-warnings", path.join(root, "scripts", "beta-local-probe.mjs")],
  {
    cwd: root,
    stdio: "inherit",
    env: childEnv({
      SUPABASE_URL: API_URL,
      SUPABASE_ANON_KEY: ANON,
      SUPABASE_SERVICE_ROLE_KEY: SERVICE,
    }),
  },
);

process.exit(probe.status ?? 1);
