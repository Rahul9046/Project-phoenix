/**
 * Does the demonstration-account boundary hold against CONCURRENT traffic?
 *
 * `demonstration-local-probe.mjs` proves the boundary one request at a time.
 * That is not the question the production conversion asks. The conversion marks
 * five accounts while real members are using the product, and the Stage 5B.3A
 * procedure claimed a specific safeguard:
 *
 *   "SELECT ... FOR UPDATE on the five rows holds them for the duration, so a
 *    concurrent express_interest either completes before the conversion or
 *    sees the new kind."
 *
 * ❗ That claim was HALF TRUE, and the half that was false committed a
 * cross-kind interest row. Measured here, with two real sessions:
 *
 *   - The lock does reach the write path. An insert into `member_interests`
 *     needs the foreign key's KEY SHARE lock on the referenced profile rows,
 *     and KEY SHARE conflicts with FOR UPDATE, so the member's call BLOCKS.
 *   - But on unblocking it SUCCEEDED. The guard trigger re-checks through
 *     `accounts_may_meet`, a `stable` function with no FROM clause, which
 *     plpgsql evaluates as a simple expression against the snapshot the
 *     statement took BEFORE it waited. A lock defers a write; it does not
 *     refresh what the write sees.
 *
 * `20261126110100_demonstration_isolation.sql` now re-checks through
 * `accounts_may_meet_now`, which takes the lock as part of the read. Every
 * scenario below is a real pair of sessions, and the assertion is always on
 * what COMMITTED -- never on an error string alone.
 *
 * LOCAL ONLY. Every statement runs through `psql` inside the local stack's own
 * database container, which cannot be a hosted project whatever any
 * environment variable says. It also creates and deletes auth users.
 *
 *   npm run demonstration:local:concurrency
 */

import { spawn, spawnSync } from "node:child_process";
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

// ---------------------------------------------------------------------------
// Resolve and verify the target before anything is written.
// ---------------------------------------------------------------------------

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
  die(
    "The local Supabase stack is not running.",
    "",
    "  npx supabase start",
    "",
    "See docs/18-local-validation.md -- the obvious bring-up reports a false pass.",
  );
}

const API_URL = /API_URL="?([^"\r\n]*)"?/.exec(status.stdout ?? "")?.[1];
if (!API_URL || !isLocalTarget(API_URL)) {
  die(
    `REFUSING: \`supabase status\` reported ${API_URL ?? "nothing"}, which is not localhost.`,
    linkedRef ? `The linked remote project is "${linkedRef}".` : "",
  );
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
  if (!name) die("No running local Supabase database container was found.", "", "  npx supabase start");
  return name;
})();

console.log(`local stack: ${API_URL}`);
console.log(`database:    ${dbContainer} (container -- cannot be a hosted project)\n`);

const PSQL = ["psql", "-U", "postgres", "-X", "-q", "-A", "-t", "-P", "pager=off"];

/** One-shot query. Rejects on error. */
function psql1(sql) {
  return new Promise((resolve, reject) => {
    const c = spawn("docker", ["exec", "-i", dbContainer, ...PSQL, "-v", "ON_ERROR_STOP=1", "-f", "-"], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    c.stdout.on("data", (d) => (out += d));
    c.stderr.on("data", (d) => (err += d));
    c.on("close", (code) =>
      code === 0 ? resolve(out.trim()) : reject(new Error(`psql exit ${code}: ${err.trim()}\n${sql}`)),
    );
    c.stdin.end(sql + "\n");
  });
}

let seq = 0;

/**
 * A long-lived psql session whose transaction boundaries this process controls.
 *
 * Two details are load-bearing, and both cost a wrong result before they were
 * understood:
 *
 *   - The step marker is `\echo`, not `select '...'`. After an expected
 *     `raise exception` the transaction is aborted and every subsequent SQL
 *     statement fails until it is rolled back, so a SELECT marker never comes
 *     back and a CORRECT REFUSAL reads as a hang.
 *   - stderr is merged into stdout inside the container. psql writes the
 *     exception to stderr and the marker to stdout; as two pipes they have no
 *     ordering guarantee, so the marker can arrive first and the refusal reads
 *     as silence -- which made a passing assertion flap.
 */
class Session {
  constructor(name) {
    this.name = name;
    this.child = spawn("docker", ["exec", "-i", dbContainer, "sh", "-c", PSQL.join(" ") + " -f - 2>&1"], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.buf = "";
    const take = (d) => {
      this.buf += d;
      this._check();
    };
    this.child.stdout.on("data", take);
    this.child.stderr.on("data", take);
    this.pending = null;
  }

  _check() {
    if (!this.pending) return;
    const { marker, resolve } = this.pending;
    const i = this.buf.indexOf(marker);
    if (i === -1) return;
    const chunk = this.buf.slice(0, i);
    this.buf = this.buf.slice(i + marker.length);
    this.pending = null;
    const isErr = (l) => /^psql:|^ERROR:|^DETAIL:|^HINT:|^CONTEXT:/.test(l);
    const lines = chunk.split(/\r?\n/);
    resolve({
      out: lines.filter((l) => !isErr(l)).join("\n").trim(),
      err: lines.filter(isErr).join("\n").trim(),
    });
  }

  _write(sql, marker) {
    this.child.stdin.write(sql.trim() + "\n\\echo " + marker + "\n");
    this._check();
  }

  /** Send SQL and wait for it to finish. */
  run(sql, { timeoutMs = 25000 } = {}) {
    if (this.pending) throw new Error(`${this.name}: a statement is already in flight`);
    const marker = `__MK${++seq}__`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending?.marker === marker) {
          this.pending = null;
          reject(new Error(`${this.name}: timed out after ${timeoutMs}ms on:\n${sql}`));
        }
      }, timeoutMs);
      this.pending = {
        marker,
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
      };
      this._write(sql, marker);
    });
  }

  /** Send SQL and DO NOT wait -- for a statement expected to block on a lock. */
  send(sql) {
    if (this.pending) throw new Error(`${this.name}: a statement is already in flight`);
    const marker = `__MK${++seq}__`;
    const p = new Promise((resolve) => {
      this.pending = { marker, resolve };
    });
    this._write(sql, marker);
    return p;
  }

  async becomeMember(id) {
    await this.run("set role authenticated;");
    await this.run(`set request.jwt.claims = '{"sub":"${id}","role":"authenticated"}';`);
  }

  pid() {
    return this.run("select pg_backend_pid();").then((r) => Number(r.out.trim()));
  }

  close() {
    try {
      this.child.stdin.end();
    } catch {
      /* already gone */
    }
  }
}

async function isBlocked(pid) {
  const r = await psql1(
    `select count(*) from pg_stat_activity
      where pid = ${pid} and wait_event_type = 'Lock' and state = 'active';`,
  );
  return r.trim() === "1";
}

async function waitUntilBlocked(pid, { timeoutMs = 8000 } = {}) {
  const started = Date.now();
  for (;;) {
    if (await isBlocked(pid)) return true;
    if (Date.now() - started > timeoutMs) return false;
    await new Promise((r) => setTimeout(r, 100));
  }
}

// ---------------------------------------------------------------------------
// Reporting
// ---------------------------------------------------------------------------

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
const note = (s) => console.log(`  note  ${s}`);
const section = (s) => console.log(`\n${s}`);

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------
//
// The two seeds carry the reserved `@seed.eraya.invalid` provenance domain so
// that the conversion run below can be the production procedure verbatim,
// including the join that selects its targets by provenance rather than by a
// pasted list of ids.

const Q = (s) => `'${s}'`;

const PEOPLE = {
  R1: { email: "conc-real-1@concurrency.local", name: "Ravi", gender: "man", seeking: "{woman}" },
  R2: { email: "conc-real-2@concurrency.local", name: "Rina", gender: "woman", seeking: "{man}" },
  S1: { email: "conc-seed-1@seed.eraya.invalid", name: "Sita", gender: "woman", seeking: "{man}" },
  S2: { email: "conc-seed-2@seed.eraya.invalid", name: "Samir", gender: "man", seeking: "{woman}" },
};
const ids = {};

const CLEANUP = `delete from auth.users
   where email like '%@concurrency.local' or email like '%@seed.eraya.invalid';`;

async function buildFixtures() {
  await psql1(CLEANUP);
  for (const [key, p] of Object.entries(PEOPLE)) {
    const id = (
      await psql1(`
      insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at,
                              raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
      values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated',
              'authenticated', ${Q(p.email)}, now(), '{"provider":"email","providers":["email"]}',
              '{}', now(), now())
      returning id;`)
    ).trim();
    ids[key] = id;
    await psql1(`
      update public.profiles set
        first_name = ${Q(p.name)}, gender = ${Q(p.gender)}::gender,
        seeking = ${Q(p.seeking)}::gender[], date_of_birth = '1990-03-14',
        other_city = 'Pune', relationship_status = 'divorced',
        onboarding_stage = 'onboarding_completed', account_kind = 'member'
      where id = ${Q(id)};`);
  }
}

/** Let a just-closed session's backend finish rolling back and release locks. */
const settle = () => new Promise((r) => setTimeout(r, 400));

/** Back to "everybody is a member, nobody has any history". */
async function resetState() {
  await settle();
  await psql1(`
    delete from public.messages;
    delete from public.connections;
    delete from public.member_interests;
    update public.profiles set account_kind = 'member', suspended_at = null,
                               suspended_by = null, suspension_reason = null;
  `);
}

// The production procedure, split so a competing session can be parked in the
// middle of it.
const LOCK_STEP = `select p.id from public.profiles p join auth.users u on u.id = p.id
                    where u.email like '%@seed.eraya.invalid' for update;`;
const UPDATE_STEP = `update public.profiles p set account_kind = 'demonstration'
                      where p.id in (select u.id from auth.users u
                                      where u.email like '%@seed.eraya.invalid')
                        and p.account_kind = 'member';`;
const CONVERSION_SQL = `begin;\n${LOCK_STEP}\n${UPDATE_STEP}\ncommit;`;

const num = (sql) => psql1(sql).then(Number);
const interestCount = (from, to) =>
  num(`select count(*) from public.member_interests
        where from_id = ${Q(from)} and to_id = ${Q(to)};`);
const pairWhere = (a, b) =>
  `member_a = least(${Q(a)}::uuid, ${Q(b)}::uuid)
     and member_b = greatest(${Q(a)}::uuid, ${Q(b)}::uuid)`;
const connectionCount = (a, b) => num(`select count(*) from public.connections where ${pairWhere(a, b)};`);
const liveConnectionCount = (a, b) =>
  num(`select count(*) from public.connections where ${pairWhere(a, b)} and ended_at is null;`);
const kindOf = (id) =>
  psql1(`select account_kind from public.profiles where id = ${Q(id)};`).then((s) => s.trim());

/**
 * Park a member's write on the conversion's row lock, let the conversion
 * commit underneath it, then see what the write does. This is the interleaving
 * that found the defect; every one of the four write surfaces gets it.
 */
async function raceAgainstConversion(prepare, writeSql) {
  await resetState();
  if (prepare) await prepare();

  const C = new Session("conversion");
  const M = new Session("member");
  try {
    await C.run("begin;");
    await C.run(LOCK_STEP);

    await M.becomeMember(ids.R1);
    await M.run("begin;");
    const mpid = await M.pid();
    const inflight = M.send(writeSql);
    const blocked = await waitUntilBlocked(mpid);

    await C.run(UPDATE_STEP);
    await C.run("commit;");

    const result = await inflight;
    await M.run("commit;");
    return { blocked, refused: /unavailable/.test(result.err), err: result.err.split("\n")[0] || "none" };
  } finally {
    M.close();
    C.close();
  }
}

// ---------------------------------------------------------------------------

async function main() {
  await buildFixtures();
  console.log("fixtures: two real members, two seeds (all 'member' to begin with)\n");

  // =======================================================================
  section("1. The locking claim itself");
  {
    await resetState();
    const C = new Session("conversion");
    const M = new Session("member");
    await C.run("begin;");
    await C.run(LOCK_STEP);
    note("the conversion holds FOR UPDATE on both seed rows, uncommitted");

    await M.becomeMember(ids.R1);
    await M.run("begin;");
    const seen = await M.run(`select count(*) from public.member_profile(${Q(ids.S1)});`);
    ok(
      seen.out.trim() === "1",
      "a plain READ of a FOR UPDATE-held profile row does not block (MVCC)",
      `member_profile returned ${seen.out.trim()}`,
    );
    await M.run("rollback;");
    await C.run("rollback;");
    M.close();
    C.close();
  }

  // =======================================================================
  section("2. An interest parked on the conversion's lock  [the defect]");
  {
    const r = await raceAgainstConversion(
      null,
      `select public.express_interest(${Q(ids.S1)}, 'interested');`,
    );
    ok(r.blocked, "express_interest BLOCKS on the locked rows (the foreign key's KEY SHARE lock)");
    const rows = await interestCount(ids.R1, ids.S1);
    ok(
      rows === 0,
      "...and on unblocking it is REFUSED, committing no cross-kind interest",
      rows > 0
        ? `a cross-kind interest COMMITTED (${await kindOf(ids.R1)} -> ${await kindOf(ids.S1)}); ` +
          `the guard re-checked against a snapshot taken before it waited`
        : "",
    );
    ok(r.refused, "...and the refusal is the ordinary 'unavailable', revealing nothing", r.err);
  }

  // =======================================================================
  section("3. Reciprocal interests, and the connection they would create");
  {
    const prepare = () =>
      psql1(`insert into public.member_interests (from_id, to_id, kind)
              values (${Q(ids.S1)}, ${Q(ids.R1)}, 'interested');`);
    const r = await raceAgainstConversion(
      prepare,
      `select public.express_interest(${Q(ids.S1)}, 'interested');`,
    );
    ok(r.blocked, "the reciprocating interest blocks on the conversion");
    const conn = await connectionCount(ids.R1, ids.S1);
    const mine = await interestCount(ids.R1, ids.S1);
    ok(
      conn === 0 && mine === 0,
      "...and no connection and no interest survive the race",
      `connections=${conn} interests=${mine} err=${r.err}`,
    );
    const seedSide = await interestCount(ids.S1, ids.R1);
    ok(seedSide === 1, "...while the interest that was already there is preserved", `rows=${seedSide}`);
  }

  // =======================================================================
  section("4. Reviving an ended connection, parked on the lock");
  {
    const prepare = () =>
      psql1(`
        insert into public.member_interests (from_id, to_id, kind)
          values (${Q(ids.S1)}, ${Q(ids.R1)}, 'interested');
        insert into public.connections (member_a, member_b, ended_at, ended_by)
          values (least(${Q(ids.R1)}::uuid, ${Q(ids.S1)}::uuid),
                  greatest(${Q(ids.R1)}::uuid, ${Q(ids.S1)}::uuid), now(), ${Q(ids.R1)});`);
    const r = await raceAgainstConversion(
      prepare,
      `select public.express_interest(${Q(ids.S1)}, 'interested');`,
    );
    ok(r.blocked, "the revival blocks on the conversion");
    const live = await liveConnectionCount(ids.R1, ids.S1);
    const kept = await connectionCount(ids.R1, ids.S1);
    ok(
      live === 0 && kept === 1,
      "...the ended connection is NOT revived, and its row is kept",
      `live=${live} total=${kept} err=${r.err}`,
    );
  }

  // =======================================================================
  section("5. A message parked on the lock");
  //
  // `messages` has no foreign key to the OTHER party's profile -- only to the
  // sender's -- so before the fix this insert did not block at all, and its
  // stale snapshot let it through. The locking re-check is what creates the
  // wait here.
  // Driven directly rather than through `raceAgainstConversion`, because the
  // SQL under test needs the connection id that the preparation creates.
  {
    await resetState();
    const connId = (
      await psql1(`insert into public.connections (member_a, member_b)
                    values (least(${Q(ids.R1)}::uuid, ${Q(ids.S1)}::uuid),
                            greatest(${Q(ids.R1)}::uuid, ${Q(ids.S1)}::uuid))
                    returning id;`)
    ).trim();
    await psql1(`insert into public.messages (connection_id, sender_id, body)
                  values (${Q(connId)}, ${Q(ids.S1)}, 'sent while both were members');`);

    const C = new Session("conversion");
    const M = new Session("member");
    await C.run("begin;");
    await C.run(LOCK_STEP);
    await M.becomeMember(ids.R1);
    await M.run("begin;");
    const mpid = await M.pid();
    const inflight = M.send(`insert into public.messages (connection_id, sender_id, body)
                              values (${Q(connId)}, ${Q(ids.R1)}, 'sent across the conversion');`);
    const blocked = await waitUntilBlocked(mpid);
    ok(blocked, "the message insert blocks on the conversion (through the locking re-check)");
    await C.run(UPDATE_STEP);
    await C.run("commit;");
    const res = await inflight;
    await M.run("commit;");
    const total = await num(`select count(*) from public.messages where connection_id = ${Q(connId)};`);
    ok(
      total === 1,
      "...and the message does not land, while the historical one is preserved",
      `messages=${total} err=${res.err.split("\n")[0] || "none"}`,
    );
    M.close();
    C.close();
  }

  // =======================================================================
  section("6. A transaction that began before the conversion and wrote afterwards");
  //
  // The other half of the problem: not parked on a lock, just holding an open
  // transaction across the commit. READ COMMITTED gives each statement a fresh
  // snapshot, so this one should see the boundary on its next statement.
  {
    await resetState();
    const M = new Session("member");
    await M.becomeMember(ids.R1);
    await M.run("begin;");
    const pre = await M.run(`select count(*) from public.member_profile(${Q(ids.S1)});`);
    ok(pre.out.trim() === "1", "the seed is visible before the conversion (pre-state)");

    await psql1(CONVERSION_SQL);
    ok((await kindOf(ids.S1)) === "demonstration", "the conversion commits while that transaction is open");

    const after = await M.run(`select count(*) from public.member_profile(${Q(ids.S1)});`);
    ok(after.out.trim() === "0", "its next READ sees the boundary", `got ${after.out.trim()}`);

    const w = await M.run(`select public.express_interest(${Q(ids.S1)}, 'interested');`);
    await M.run("commit;");
    const rows = await interestCount(ids.R1, ids.S1);
    ok(
      rows === 0 && /unavailable/.test(w.err),
      "and its write is refused",
      `rows=${rows} err=${w.err.split("\n")[0] || "none"}`,
    );

    await M.run("begin;");
    const d = await M.run(`insert into public.member_interests (from_id, to_id, kind)
                            values (${Q(ids.R1)}, ${Q(ids.S1)}, 'interested');`);
    await M.run("rollback;");
    ok(
      /unavailable/.test(d.err),
      "a DIRECT insert into member_interests, the route that skips the RPC, is refused too",
      d.err.split("\n")[0] || "no error raised",
    );
    M.close();
  }

  // =======================================================================
  section("7. A REPEATABLE READ transaction spanning the conversion");
  {
    await resetState();
    const M = new Session("member");
    await M.becomeMember(ids.R1);
    await M.run("begin isolation level repeatable read;");
    await M.run(`select count(*) from public.member_profile(${Q(ids.S1)});`);
    await psql1(CONVERSION_SQL);
    const after = await M.run(`select count(*) from public.member_profile(${Q(ids.S1)});`);
    note(`its frozen snapshot still shows the seed: ${after.out.trim()} row(s) -- reads are not re-checked`);
    const w = await M.run(`select public.express_interest(${Q(ids.S1)}, 'interested');`);
    await M.run("commit;");
    const rows = await interestCount(ids.R1, ids.S1);
    ok(
      rows === 0,
      "but it still cannot WRITE a cross-kind interest",
      `rows=${rows} err=${w.err.split("\n")[0] || "none"}`,
    );
    M.close();
  }

  // =======================================================================
  section("8. A connection written legitimately, then overtaken by the conversion");
  //
  // Both were members when it was written, so the row is correct history. The
  // boundary's promise is not that it vanishes -- it is that it becomes
  // unreachable from both sides while the row is kept.
  {
    await resetState();
    await psql1(`insert into public.member_interests (from_id, to_id, kind)
                  values (${Q(ids.S1)}, ${Q(ids.R1)}, 'interested');`);
    const M = new Session("member");
    await M.becomeMember(ids.R1);
    await M.run("begin;");
    const made = await M.run(`select public.express_interest(${Q(ids.S1)}, 'interested');`);
    ok(
      !/unavailable/.test(made.err),
      "the reciprocating interest succeeds while both are still members",
      made.err.split("\n")[0] || "",
    );

    const C = new Session("conversion");
    const cpid = await C.pid();
    await C.run("begin;");
    const lockStep = C.send(LOCK_STEP);
    const convBlocked = await waitUntilBlocked(cpid, { timeoutMs: 4000 });
    ok(
      convBlocked,
      "the conversion then BLOCKS behind that open transaction, rather than overtaking it",
      convBlocked ? "" : "it did not block",
    );
    await M.run("commit;");
    await lockStep;
    await C.run(UPDATE_STEP);
    await C.run("commit;");

    const kept = await connectionCount(ids.R1, ids.S1);
    ok(kept === 1, "the connection is PRESERVED", `rows=${kept}`);

    const readBack = await M.run(`select count(*) from public.connections where ${pairWhere(ids.R1, ids.S1)};`);
    ok(readBack.out.trim() === "0", "...and the real member can no longer read it", `got ${readBack.out.trim()}`);

    const connId = (
      await psql1(`select id from public.connections where ${pairWhere(ids.R1, ids.S1)};`)
    ).trim();
    const tryMsg = await M.run(`insert into public.messages (connection_id, sender_id, body)
                                 values (${Q(connId)}, ${Q(ids.R1)}, 'after the race');`);
    const sent = await num(`select count(*) from public.messages where connection_id = ${Q(connId)};`);
    ok(sent === 0, "...and no message can be sent through it", `messages=${sent} err=${tryMsg.err.split("\n")[0] || "none"}`);

    const D = new Session("demonstration");
    await D.becomeMember(ids.S1);
    const fromSeed = await D.run(`select count(*) from public.connections where ${pairWhere(ids.R1, ids.S1)};`);
    ok(fromSeed.out.trim() === "0", "...and the demonstration account cannot read it either", `got ${fromSeed.out.trim()}`);
    D.close();
    M.close();
    C.close();
  }

  // =======================================================================
  section("9. The conversion does not take anything away from anybody else");
  {
    await resetState();
    await psql1(CONVERSION_SQL);
    const M = new Session("member");
    await M.becomeMember(ids.R1);
    const other = await M.run(`select count(*) from public.member_profile(${Q(ids.R2)});`);
    ok(other.out.trim() === "1", "a real member can still open another real member's profile");
    const w = await M.run(`select public.express_interest(${Q(ids.R2)}, 'interested');`);
    ok(!/unavailable/.test(w.err), "...and can still express interest in them", w.err.split("\n")[0] || "");

    const D = new Session("demonstration");
    await D.becomeMember(ids.S1);
    const pair = await D.run(`select count(*) from public.member_profile(${Q(ids.S2)});`);
    ok(pair.out.trim() === "1", "a demonstration account can still reach the other demonstration account");
    const dw = await D.run(`select public.express_interest(${Q(ids.S2)}, 'interested');`);
    ok(!/unavailable/.test(dw.err), "...and express interest in it", dw.err.split("\n")[0] || "");
    D.close();
    M.close();
  }

  // =======================================================================
  section("10. Two conversions at once, and a self-promotion attempt");
  {
    await resetState();
    const A = new Session("conversion-a");
    const B = new Session("conversion-b");
    await A.run("begin;");
    await A.run(LOCK_STEP);
    const bpid = await B.pid();
    await B.run("begin;");
    const bLock = B.send(LOCK_STEP);
    const bBlocked = await waitUntilBlocked(bpid);
    ok(bBlocked, "a second conversion blocks on the first, so the five rows cannot be converted twice over");
    await A.run(UPDATE_STEP);
    await A.run("commit;");
    await bLock;
    const second = await B.run(UPDATE_STEP + " -- expect 0 rows");
    await B.run("commit;");
    const demoCount = await num(`select count(*) from public.profiles where account_kind = 'demonstration';`);
    ok(
      demoCount === 2,
      "...and the second one converts nothing, because the kind guard in its WHERE no longer matches",
      `demonstration rows=${demoCount} second=${JSON.stringify(second.out)}`,
    );
    A.close();
    B.close();

    const M = new Session("member");
    await M.becomeMember(ids.R1);
    const self = await M.run(`update public.profiles set account_kind = 'demonstration' where id = ${Q(ids.R1)};`);
    ok(
      (await kindOf(ids.R1)) === "member",
      "a member still cannot promote themselves into the other population",
      `err=${self.err.split("\n")[0] || "none"}`,
    );
    M.close();
  }

  console.log(`\n${pass} passed, ${fail} failed.`);
  if (failures.length) {
    console.log("\nFailures:");
    for (const f of failures) console.log(`  - ${f}`);
  }
  await psql1(CLEANUP);
  process.exit(fail ? 1 : 0);
}

main().catch(async (e) => {
  console.error("\nHARNESS ERROR:\n" + e.message);
  try {
    await psql1(CLEANUP);
  } catch {
    /* best effort */
  }
  process.exit(3);
});
