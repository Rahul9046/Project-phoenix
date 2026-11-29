/**
 * Prove the moderation probe is not vacuous, by putting the defects back on
 * purpose and requiring the probe to notice.
 *
 * `moderation-local-probe.mjs` answering "114 passed, 0 failed" is only
 * evidence if a passing run is distinguishable from a broken one. Two of these
 * mutations are the Stage 5B.3B.2 defect itself:
 *
 *   * restoring the foreign key on `profile_photos.moderated_by`, which made
 *     deleting a moderator fail outright; and
 *   * restoring it and then relaxing BOTH guards so the cascade goes through --
 *     which makes the delete succeed and silently ERASES the attribution. That
 *     is the fix this was first expected to need, and this mutation is the
 *     argument against it.
 *
 * The rest put back the controls that removing the foreign key must not have
 * weakened: the guard trigger and the column privileges.
 *
 * ❗ A mutation that leaves the probe green is reported as a HOLE in the probe,
 * not as a success.
 *
 * Restoration is taken from the live catalogue rather than by re-running the
 * migration, so it cannot drift from what was really there.
 *
 * LOCAL ONLY, and not overridable.
 *
 *   npm run moderation:local:mutations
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
    [
      "exec", "-i", dbContainer, "psql", "-U", "postgres",
      "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1",
    ],
    { input: text, encoding: "utf8" },
  );
  if (r.status !== 0) {
    die(`SQL failed (${label}):`, (r.stderr || r.stdout || "").trim().slice(0, 1200));
  }
  return r.stdout ?? "";
}

const scalar = (q, label) => psql(q, { label }).trim() || null;

// ---------------------------------------------------------------------------
// Preconditions: this only means anything on the moderation shape
// ---------------------------------------------------------------------------

const moderationApplied =
  scalar(
    `select (exists (select 1 from information_schema.columns
        where table_schema='public' and table_name='profile_photos'
          and column_name='moderation_state'))::text;`,
  ) === "true";

if (!moderationApplied) {
  die(
    "Content moderation is not applied to this stack.",
    "",
    "`20261127100100_content_moderation.sql` creates everything this file",
    "mutates. Bring the stack up with it applied -- see docs/18-local-validation.md.",
  );
}

const fkPresent =
  scalar(
    `select (exists (select 1 from pg_constraint
        where conrelid='public.profile_photos'::regclass and contype='f'
          and conname='profile_photos_moderated_by_fkey'))::text;`,
  ) === "true";

if (fkPresent) {
  die(
    "`profile_photos_moderated_by_fkey` is PRESENT on this stack.",
    "",
    "That is the defect itself, not a starting point: deleting a moderator who",
    "has reviewed a photograph cannot succeed while it exists, so the probe is",
    "already failing and a mutation would prove nothing.",
    "",
    "This stack predates the Stage 5B.3B.2 correction. Rebuild it.",
  );
}

console.log("schema shape:  content moderation APPLIED, moderated_by FK absent (corrected)\n");

// ---------------------------------------------------------------------------
// Snapshot, so restoration cannot drift from what was really there
// ---------------------------------------------------------------------------

console.log("Snapshotting the controls from the live catalogue...");

const guardDef = scalar(
  `select pg_get_functiondef(p.oid) from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
    where n.nspname='public' and p.proname='profile_photos_guard_moderation' limit 1;`,
);
if (!guardDef) die("public.profile_photos_guard_moderation() does not exist.");

const triggerDef = scalar(
  `select pg_get_triggerdef(t.oid) from pg_trigger t
    where t.tgrelid='public.profile_photos'::regclass
      and t.tgname='profile_photos_guard_moderation' and not t.tgisinternal;`,
);
if (!triggerDef) die("The profile_photos_guard_moderation trigger does not exist.");

const attributionDef = scalar(
  `select pg_get_constraintdef(oid) from pg_constraint
    where conrelid='public.profile_photos'::regclass
      and conname='profile_photos_decision_is_attributed';`,
);
if (!attributionDef) die("profile_photos_decision_is_attributed does not exist.");

/*
 * The column privileges, captured as they really are rather than as the
 * migration is believed to have left them. `authenticated` should hold UPDATE
 * on `position` and nothing else on this table.
 */
const grantedCols = (
  scalar(
    `select coalesce(string_agg(column_name, ',' order by column_name), '')
       from information_schema.column_privileges
      where table_schema='public' and table_name='profile_photos'
        and grantee='authenticated' and privilege_type='UPDATE';`,
  ) ?? ""
).trim();

const RESTORE = [
  `alter table public.profile_photos drop constraint if exists profile_photos_moderated_by_fkey;`,
  `alter table public.profile_photos drop constraint if exists profile_photos_decision_is_attributed;`,
  /*
   * ❗ Normalise every row to `grandfathered` while the constraint is OFF.
   *
   * The "relax both guards" mutation lets the cascade through, which leaves
   * approved and rejected rows with a NULL `moderated_by` -- a state the
   * attribution constraint forbids. Re-adding the constraint on top of that
   * data is refused:
   *
   *   ERROR: check constraint "profile_photos_decision_is_attributed" of
   *          relation "profile_photos" is violated by some row
   *
   * So the rows are reset to the one state that satisfies both branches before
   * the constraint comes back. `grandfathered` with null attribution and no
   * rejection reason is exactly that state, and the probe rebuilds its own
   * fixtures from scratch on the next run regardless.
   *
   * Wrapped in an explicit `begin`/`commit` because the guard trigger may be
   * enabled at this point and only `service_role` may write these columns --
   * and `set_config(..., true)` is transaction-local, so psql's one-statement-
   * per-transaction default would discard it before the UPDATE ran.
   */
  `begin;
   select set_config('request.jwt.claims', '{"role":"service_role"}', true);
   update public.profile_photos
      set moderation_state = 'grandfathered', moderated_at = null,
          moderated_by = null, rejection_reason = null
    where moderation_state <> 'grandfathered'
       or moderated_at is not null or moderated_by is not null
       or rejection_reason is not null;
   commit;`,
  `alter table public.profile_photos add constraint profile_photos_decision_is_attributed ${attributionDef};`,
  guardDef.endsWith(";") ? guardDef : `${guardDef};`,
  `drop trigger if exists profile_photos_guard_moderation on public.profile_photos;`,
  `${triggerDef};`,
  `alter table public.profile_photos enable trigger profile_photos_guard_moderation;`,
  `revoke update on public.profile_photos from authenticated;`,
  grantedCols
    ? `grant update (${grantedCols.split(",").map((c) => `"${c}"`).join(", ")}) on public.profile_photos to authenticated;`
    : `-- authenticated held no column-level UPDATE to restore`,
].join("\n");

console.log(
  `  ok    the guard function, its trigger, the attribution constraint and\n` +
    `        authenticated's column UPDATE grants (${grantedCols || "none"}) captured\n`,
);

const restore = () => psql(RESTORE, { label: "restore" });

/**
 * ❗ Restore on EVERY exit path, including a `die()` partway through.
 *
 * Without this, a failure between the first mutation and the final restore
 * leaves the stack mutated -- and the next run cannot even snapshot, because
 * the control it wants to capture is the one the previous run removed. That
 * happened while this file was being written: a restore failed, the constraint
 * stayed dropped, and the next run died with
 * "profile_photos_decision_is_attributed does not exist" with no way back
 * except repairing the stack by hand.
 *
 * `spawnSync` works inside an exit handler, so the restore really does run.
 * Errors are swallowed deliberately -- an exit handler that throws would
 * replace the real failure with a confusing one -- and it prints what to do.
 */
let restoredAtExit = false;
process.on("exit", () => {
  if (restoredAtExit) return;
  restoredAtExit = true;
  const r = spawnSync(
    "docker",
    [
      "exec", "-i", dbContainer, "psql", "-U", "postgres",
      "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1",
    ],
    { input: RESTORE, encoding: "utf8" },
  );
  if (r.status !== 0) {
    console.error("");
    console.error("❗❗ THE STACK COULD NOT BE RESTORED. Rebuild it before trusting a run.");
    console.error((r.stderr || r.stdout || "").trim().slice(0, 600));
  }
});

// ---------------------------------------------------------------------------
// Running the probe
// ---------------------------------------------------------------------------

/**
 * ❗ Insists on the probe's own summary line before believing any result.
 *
 * The block-privacy equivalent recorded why: a version that only scanned for
 * `FAIL` lines read a probe that DIED IN SETUP as "stayed green", reporting a
 * false hole on every mutation at once. A harness that reads a crash as a pass
 * is the same class of defect the probes exist to catch.
 *
 * It matters more here than there, because the FK mutation breaks the probe's
 * own SETUP as well as its assertions: setup deletes leftover fixture users,
 * and with the foreign key back that delete is exactly what fails.
 */
function runProbe() {
  const r = spawnSync(
    process.execPath,
    ["--no-warnings", path.join(root, "scripts", "moderation-local-probe.mjs")],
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
  const summary = /^(\d+) passed, (\d+) failed\.?$/m.exec(out);
  if (!summary) {
    return { out, failed: null, aborted: true };
  }
  const failed = [...out.matchAll(/^ {2}FAIL {2}(.+?)(?: {2}--.*)?$/gm)].map((m) => m[1].trim());
  if (Number(summary[2]) !== failed.length) {
    die(
      `The probe reported ${summary[2]} failure(s) but printed ${failed.length} FAIL line(s).`,
      "Refusing to grade a mutation against output this harness cannot parse.",
    );
  }
  return { out, failed, aborted: false };
}

/**
 * Clear moderation attribution so fixture users can be deleted again.
 *
 * Needed between mutations: a mutated run can leave a moderator who has
 * reviewed photographs, and the probe's setup deletes leftover fixtures on its
 * next run. With the foreign key restored that delete fails, which would make
 * the FOLLOWING mutation unreadable for a reason that has nothing to do with
 * it. The service role is allowed through the guard, which is what makes this
 * possible -- the same workaround `block-privacy-local-probe.mjs` documents.
 */
function clearAttribution() {
  psql(
    `begin;
     set local request.jwt.claims = '{"role":"service_role"}';
     update public.profile_photos
        set moderation_state = 'grandfathered', moderated_at = null,
            moderated_by = null, rejection_reason = null
      where moderated_by is not null;
     commit;`,
    { label: "clear attribution" },
  );
}

// ---------------------------------------------------------------------------
// The mutations
// ---------------------------------------------------------------------------

/** The defect: the foreign key, exactly as it was written. */
const RESTORE_FK = `
  alter table public.profile_photos
    add constraint profile_photos_moderated_by_fkey
    foreign key (moderated_by) references auth.users (id) on delete set null;`;

/**
 * The FK plus both guards relaxed, so the cascade actually goes through.
 *
 * This is the "let the guard permit it" fix, implemented as faithfully as it
 * can be: the delete now SUCCEEDS. What it costs is the attribution, which is
 * nulled on every photograph the departed moderator reviewed. The probe must
 * notice that, or the claim that attribution survives is not being tested.
 */
const RESTORE_FK_AND_RELAX_BOTH = `
  alter table public.profile_photos
    add constraint profile_photos_moderated_by_fkey
    foreign key (moderated_by) references auth.users (id) on delete set null;
  alter table public.profile_photos
    drop constraint if exists profile_photos_decision_is_attributed;
  alter table public.profile_photos
    disable trigger profile_photos_guard_moderation;`;

const DROP_GUARD_TRIGGER = `
  drop trigger if exists profile_photos_guard_moderation on public.profile_photos;`;

const GUARD_ALWAYS_ALLOWS = `
  create or replace function public.profile_photos_guard_moderation()
  returns trigger language plpgsql security definer set search_path = public
  as $fn$
  begin
    return new;
  end;
  $fn$;`;

const OPEN_THE_COLUMNS = `
  grant update (moderation_state, moderated_at, moderated_by, rejection_reason)
    on public.profile_photos to authenticated;`;

/*
 * ❗ ALL THREE layers removed at once.
 *
 * Measured, in two rounds, and the reason this mutation has to look like this:
 *
 *   * dropping the guard trigger alone changes nothing a member can observe,
 *     because the column privileges still refuse the write;
 *   * granting the columns alone changes nothing either, because the guard
 *     still raises;
 *   * and removing BOTH still changes nothing, because
 *     `profile_photos_decision_is_attributed` refuses `moderated_by` on a
 *     pending row and refuses `approved` without attribution.
 *
 * Three independent controls, each individually sufficient. A member's forged
 * write only lands when all three are gone, so that is what the graded
 * mutation removes -- and each single removal is run separately below as a
 * layer check, with the opposite expectation.
 */
const DROP_EVERY_LAYER = `
  drop trigger if exists profile_photos_guard_moderation on public.profile_photos;
  alter table public.profile_photos
    drop constraint if exists profile_photos_decision_is_attributed;
  grant update (moderation_state, moderated_at, moderated_by, rejection_reason)
    on public.profile_photos to authenticated;`;

const GUARD_ALLOWS_AND_EVERYTHING_OPEN = `
  create or replace function public.profile_photos_guard_moderation()
  returns trigger language plpgsql security definer set search_path = public
  as $fn$
  begin
    return new;
  end;
  $fn$;
  alter table public.profile_photos
    drop constraint if exists profile_photos_decision_is_attributed;
  grant update (moderation_state, moderated_at, moderated_by, rejection_reason)
    on public.profile_photos to authenticated;`;

/** The two assertions that exist only because a moderator can be deleted. */
const DELETION_ASSERTIONS = [
  "❗ the Admin API can delete a moderator who has reviewed photographs",
  "...and the account is genuinely gone, not merely reported deleted",
];

/** The assertion that exists only because attribution outlives the account. */
const ATTRIBUTION_ASSERTIONS = [
  "❗ attribution SURVIVES: moderated_by still names the deleted moderator",
];

/** The assertions that exist only because a member cannot write these columns. */
const FORGERY_ASSERTIONS = [
  "❗ a member still cannot write moderated_by, not even the departed moderator's id",
  "...nor moderation_state, on a pending photograph of their own",
  "...and the photograph is still pending, with no attribution",
];

const MUTATIONS = [
  {
    name: "the foreign key on moderated_by, restored",
    why: "the Stage 5B.3B.2 defect: the cascading UPDATE trips the guard trigger, and the delete aborts",
    sql: RESTORE_FK,
    expect: DELETION_ASSERTIONS,
  },
  {
    name: "the foreign key restored, with BOTH guards relaxed to let the cascade through",
    why: "the 'permit the guard to null it' fix: the delete succeeds and the attribution is silently ERASED",
    sql: RESTORE_FK_AND_RELAX_BOTH,
    expect: ATTRIBUTION_ASSERTIONS,
  },
  {
    name: "guard trigger dropped, attribution constraint dropped, every column granted",
    why: "all three layers at once -- the only way a member's forged write can actually land",
    sql: DROP_EVERY_LAYER,
    expect: FORGERY_ASSERTIONS,
  },
  {
    name: "guard rewritten to allow everything, constraint dropped, columns granted",
    why: "a guard that returns NEW unconditionally reads like a guard and is not one",
    sql: GUARD_ALLOWS_AND_EVERYTHING_OPEN,
    expect: FORGERY_ASSERTIONS,
  },
];

/*
 * The layers, checked one at a time with the OPPOSITE expectation.
 *
 * Each of these removes exactly one of the two controls and requires the
 * forgery assertions to KEEP passing -- because the other control is still
 * there. That is not a weaker claim than a mutation; it is the claim that this
 * boundary has two independent layers, and it is only visible by breaking one
 * at a time. If one of these ever starts failing, a layer has gone missing.
 */
const LAYERS = [
  {
    name: "the guard trigger dropped, column privileges untouched",
    holds: "the column privileges still refuse the write",
    sql: DROP_GUARD_TRIGGER,
    stillPassing: FORGERY_ASSERTIONS,
  },
  {
    name: "every moderation column granted, guard trigger untouched",
    holds: "the guard trigger still raises",
    sql: OPEN_THE_COLUMNS,
    stillPassing: FORGERY_ASSERTIONS,
  },
  {
    name: "guard dropped AND columns granted, attribution constraint untouched",
    holds: "the attribution constraint refuses moderated_by on a pending row",
    sql: `
      drop trigger if exists profile_photos_guard_moderation on public.profile_photos;
      grant update (moderation_state, moderated_at, moderated_by, rejection_reason)
        on public.profile_photos to authenticated;`,
    stillPassing: FORGERY_ASSERTIONS,
  },
];

// ---------------------------------------------------------------------------

console.log("Confirming the probe is green before breaking anything...");
{
  const { failed, aborted, out } = runProbe();
  if (aborted) {
    die(
      "The probe did not run to completion, so nothing can be concluded.",
      "It printed no `N passed, M failed` line. Last of its output:",
      "",
      ...out.trim().split("\n").slice(-12),
    );
  }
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

  /*
   * ❗ Clear attribution BEFORE mutating, not only after.
   *
   * A green baseline run ends with a departed moderator's id still on the
   * photographs they reviewed -- which is the whole point of the fix. Adding
   * the foreign key back on top of that data is refused outright:
   *
   *   ERROR: insert or update on table "profile_photos" violates foreign key
   *          constraint "profile_photos_moderated_by_fkey"
   *   DETAIL: Key (moderated_by)=(...) is not present in table "users".
   *
   * Worth knowing in its own right: once a moderator has actually left, the
   * foreign key cannot be reinstated without destroying the attribution it
   * would be protecting. The mutation therefore starts from cleared
   * attribution, and the probe builds its own fixtures again from there.
   */
  clearAttribution();
  psql(mutation.sql, { label: mutation.name });

  const { failed, aborted, out } = runProbe();

  if (aborted) {
    /*
     * The probe could not finish. For the FK mutations that is itself the
     * defect biting -- setup cannot delete last run's moderator -- so it is
     * reported as caught rather than as a hole, but only when the output says
     * so in the words the failure actually uses.
     */
    const blockedByTheDefect =
      /already been registered|Database error deleting user|photo moderation state is not yours to set/.test(
        out,
      );
    if (blockedByTheDefect) {
      proved += 1;
      console.log(
        "  ok    the probe could not even run: the mutation blocks its own fixture\n" +
          "        teardown, which is the defect reaching further than the assertions\n",
      );
    } else {
      console.log("  HOLE  the probe aborted for a reason this mutation does not explain\n");
      holes.push(`${mutation.name}: probe aborted unexpectedly`);
      console.log(out.trim().split("\n").slice(-6).map((l) => `        ${l}`).join("\n"));
      console.log("");
    }
  } else {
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
        `  ok    the probe caught it -- ${failed.length} assertion(s) failed, ` +
          `including all ${mutation.expect.length} named\n`,
      );
    }
  }

  restore();
  clearAttribution();
}

// ---------------------------------------------------------------------------
// The layers, one at a time
// ---------------------------------------------------------------------------

console.log("Breaking ONE layer at a time, where the other must still hold...");

let layersHeld = 0;
for (const layer of LAYERS) {
  clearAttribution();
  psql(layer.sql, { label: layer.name });

  const { failed, aborted } = runProbe();
  if (aborted) {
    console.log(`  HOLE  ${layer.name}: the probe could not complete`);
    holes.push(`${layer.name}: probe aborted`);
  } else {
    const broke = layer.stillPassing.filter((a) => failed.includes(a));
    if (broke.length) {
      console.log(`  HOLE  ${layer.name}`);
      console.log(`          expected ${layer.holds}, but these failed:`);
      for (const b of broke) console.log(`            ${b}`);
      holes.push(`${layer.name}: a single layer was load-bearing after all`);
    } else {
      layersHeld += 1;
      console.log(`  ok    ${layer.name}`);
      console.log(`        -- ${layer.holds}, so the boundary held`);
    }
  }

  restore();
  clearAttribution();
}
console.log("");

// ---------------------------------------------------------------------------
// Two properties asserted directly, where the probe cannot reach them
// ---------------------------------------------------------------------------

console.log("Asserting directly what the HTTP surface cannot show...");
{
  const fkBack = scalar(
    `select (exists (select 1 from pg_constraint
        where conrelid='public.profile_photos'::regclass
          and conname='profile_photos_moderated_by_fkey'))::text;`,
    "fk absent",
  );
  const okNoFk = fkBack === "false";
  console.log(
    `  ${okNoFk ? "ok   " : "HOLE "} moderated_by carries no foreign key (${fkBack})`,
  );
  if (!okNoFk) holes.push("the moderated_by foreign key is present after restore");

  const constraintDef = scalar(
    `select pg_get_constraintdef(oid) from pg_constraint
      where conrelid='public.profile_photos'::regclass
        and conname='profile_photos_decision_is_attributed';`,
    "attribution def",
  );
  const okConstraint =
    !!constraintDef &&
    /moderated_at IS NOT NULL/i.test(constraintDef) &&
    /moderated_by IS NOT NULL/i.test(constraintDef);
  console.log(
    `  ${okConstraint ? "ok   " : "HOLE "} the attribution constraint still demands both moderated_at and moderated_by`,
  );
  if (!okConstraint) holes.push("the attribution constraint was weakened or lost");

  const updateCols = (
    scalar(
      `select coalesce(string_agg(column_name, ',' order by column_name), '')
         from information_schema.column_privileges
        where table_schema='public' and table_name='profile_photos'
          and grantee='authenticated' and privilege_type='UPDATE';`,
      "column privileges",
    ) ?? ""
  ).trim();
  const okCols = updateCols === "position";
  console.log(
    `  ${okCols ? "ok   " : "HOLE "} authenticated holds column UPDATE on exactly "position" (got "${updateCols}")`,
  );
  if (!okCols) holes.push(`authenticated's column UPDATE grants are "${updateCols}", not "position"`);
}

console.log("\nRestoring and re-verifying...");
restore();
clearAttribution();
{
  const { failed, aborted, out } = runProbe();
  if (aborted) {
    die(
      "The stack was NOT restored cleanly -- the probe cannot complete.",
      "Rebuild it before trusting another run.",
      "",
      ...out.trim().split("\n").slice(-10),
    );
  }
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
console.log(
  `${layersHeld} of ${LAYERS.length} partial removals left the boundary standing, which is`
    + `
what THREE independent controls look like.`,
);
if (holes.length) {
  console.log("\nHOLES:");
  for (const h of holes) console.log(`  - ${h}`);
  process.exit(1);
}
console.log("No mutation went unnoticed. The foreign key cannot come back, the");
console.log("attribution cannot be quietly erased, and none of the guard trigger, the");
console.log("attribution constraint or the column privileges can be weakened, without");
console.log("this suite failing.");
