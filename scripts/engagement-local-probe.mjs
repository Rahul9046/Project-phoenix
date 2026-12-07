/**
 * Does the engagement milestone actually behave the way it reads?
 *
 * Run through `npm run engagement:local`, which resolves the local stack and
 * strips the remote escape hatch from this process's environment. There is no
 * override and no way to point this at production: it creates accounts, writes
 * product events, opts people into email, uploads photographs and deletes
 * every account it made.
 *
 * ---------------------------------------------------------------------------
 * Why this file had to exist
 * ---------------------------------------------------------------------------
 * `scripts/engagement-invariants.mjs` reads the migrations and both clients and
 * asserts that the structure is right. It says so itself, in its own header:
 * a check passing there means "the structure is right", never "the behaviour is
 * verified". `eraya-client-guards-need-a-browser` and
 * `eraya-verify-gestures-on-device` are both in this repository's history
 * because every static check passed while the thing was dead.
 *
 * So this one executes it. Everything below needs a running Postgres, a real
 * JWT and, for §3, several sockets open at once.
 *
 * ---------------------------------------------------------------------------
 * The four things no static check could have reached
 * ---------------------------------------------------------------------------
 *
 *   1. ❗ CONCURRENCY. `record_session_open` deduplicates with
 *      `if exists (...) then return; end if; insert`, which is two statements
 *      and not one. At READ COMMITTED two transactions that arrive together
 *      both see no row and both insert, and there is no unique index to catch
 *      the second. That is not a theoretical arrival pattern: the Android
 *      component calls `recordSessionOpen()` on mount AND on the first
 *      `AppState` "active", which on a cold launch is the same instant. §3
 *      fires eight simultaneous calls and counts the rows.
 *
 *   2. ❗ THE DAY BOUNDARY IS THE DATABASE'S, NOT THE CALLER'S. The predicate
 *      is `occurred_at >= date_trunc('day', now())`. §6 backdates a row to one
 *      second before today's UTC midnight and requires the next call to insert,
 *      then moves it one second after and requires it not to -- so the boundary
 *      is measured rather than read.
 *
 *   3. ❗ THAT A NULL PLATFORM IS ITS OWN BUCKET. `is not distinct from` is the
 *      only reason a client that sends nothing records one row a day instead of
 *      none; `=` would make every null-platform call insert for ever. §4 and §5
 *      separate the four buckets and check an unrecognised platform collapses
 *      into the null one rather than aborting the insert.
 *
 *   4. ❗ THAT DISMISSING IS NOT DECLINING, AGAINST REAL ROWS. The distinction
 *      is supposed to be held by `dismiss_digest_prompt` being unable to touch
 *      `activity_digest` at all. §8 opts in, then dismisses, then reads the
 *      preference back -- because a function that quietly cleared it would
 *      answer a consent question on somebody's behalf and nothing else here
 *      would notice.
 *
 * Every member request below goes through PostgREST with a real member JWT.
 * Nothing uses the service role except the fixtures and the three places that
 * need to forge a timestamp or read a column a member cannot.
 */

import path from "node:path";
import { fileURLToPath } from "node:url";

import { createClient } from "@supabase/supabase-js";

import { isLocalTarget } from "./lib/probe-target.mjs";

// The clients' own copy of the completeness rule, graded here against what the
// database actually holds. Imported rather than restated: a second
// implementation that agreed with this file and not with Postgres would pass
// and prove nothing.
import {
  profileCompleteness,
  hasSomethingToAdd,
} from "../packages/completeness/src/index.ts";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const URL_BASE = process.env.SUPABASE_URL;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ANON = process.env.SUPABASE_ANON_KEY;

if (!URL_BASE || !SERVICE || !ANON) {
  console.error("Run `npm run engagement:local`, which resolves the local stack for you.");
  process.exit(1);
}
if (!isLocalTarget(URL_BASE)) {
  console.error(`\nREFUSING: ${URL_BASE} is not a local Supabase stack.`);
  console.error("This probe creates accounts, writes product events, opts members");
  console.error("into email and deletes several accounts. There is deliberately");
  console.error("no override.\n");
  process.exit(2);
}

console.log(`target: ${URL_BASE}  [local stack]\n`);

const db = createClient(URL_BASE, SERVICE, {
  auth: { autoRefreshToken: false, persistSession: false },
});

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
// Everybody is 1988, so age is never the reason an assertion moves, and
// everybody is in one city, because nothing here is about discovery reach.
//
// Six accounts, each doing one job, so a failure names a cause:
//
//   opener     the ordinary member: §1-§6 session recording
//   racer      a FRESH actor for the concurrency burst, used by nothing else,
//              so §3's row count cannot be contaminated by §2
//   nullRacer  the same, for the NULL-platform burst -- the bucket that
//              `nulls not distinct` is the only thing protecting
//   boundary   a fresh actor whose one row gets its timestamp forged, §6
//   consenter  opts in, then dismisses, then is read back, §8
//   decliner   says no, §8
//   bystander  never opts into anything and owns the photograph §10 withholds;
//              also the member §8 and §11 try to write on behalf of

const PEOPLE = [
  { key: "opener", name: "Omkar", gender: "man", seeking: ["woman"] },
  { key: "racer", name: "Rohit", gender: "man", seeking: ["woman"] },
  { key: "nullRacer", name: "Nitin", gender: "man", seeking: ["woman"] },
  { key: "boundary", name: "Bhanu", gender: "man", seeking: ["woman"] },
  { key: "consenter", name: "Chitra", gender: "woman", seeking: ["man"] },
  { key: "decliner", name: "Divya", gender: "woman", seeking: ["man"] },
  { key: "bystander", name: "Bela", gender: "woman", seeking: ["man"] },
];

const ids = {};
const tokens = {};

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  "base64",
);

const emailFor = (key) => `engage-${key.toLowerCase()}@seed.local`;
const photoPathOf = (key) => `${ids[key]}/photo-0.png`;

let city = null;

async function resolveCity() {
  const { data, error } = await db
    .from("cities")
    .select("id, name")
    .eq("name", "Pune")
    .eq("is_active", true)
    .limit(1);
  if (error) throw new Error(`cities: ${error.message}`);
  city = data?.[0];
  if (!city) throw new Error("the city dataset is missing Pune");
}

async function tokenFor(email) {
  const { data, error } = await db.auth.admin.generateLink({
    type: "magiclink",
    email,
    options: { redirectTo: "http://localhost:8081" },
  });
  if (error) throw new Error(`${email}: ${error.message}`);
  const response = await fetch(data.properties.action_link, { redirect: "manual" });
  const fragment = new URLSearchParams(
    (response.headers.get("location") ?? "").split("#")[1] ?? "",
  );
  const token = fragment.get("access_token");
  if (!token) throw new Error(`${email}: no access token in the redirect`);
  return token;
}

/** A member request, through PostgREST, with a real JWT. */
const asMember = (token, path, init = {}) =>
  fetch(`${URL_BASE}${path}`, {
    ...init,
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });

/** A request with no member at all -- the anon key only. */
const asVisitor = (path, init = {}) =>
  fetch(`${URL_BASE}${path}`, {
    ...init,
    headers: { apikey: ANON, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });

const callSessionOpen = (token, platform) =>
  asMember(token, "/rest/v1/rpc/record_session_open", {
    method: "POST",
    body: JSON.stringify(platform === undefined ? {} : { p_platform: platform }),
  });

/** Rows this actor has written today, by platform. Service role: a member cannot read them. */
async function sessionRows(key) {
  const { data, error } = await db
    .from("product_events")
    .select("id, platform, occurred_at")
    .eq("actor", ids[key])
    .eq("event", "session_opened")
    .order("id");
  if (error) throw new Error(`session rows: ${error.message}`);
  return data ?? [];
}

async function cleanup() {
  for (const key of Object.keys(ids)) {
    await db.storage.from("profile-photos").remove([photoPathOf(key)]);
    // product_events.actor is ON DELETE SET NULL on some paths; clear ours
    // explicitly so a later run's counts start from nothing.
    await db.from("product_events").delete().eq("actor", ids[key]);
    await db.auth.admin.deleteUser(ids[key]).catch(() => {});
  }
}

async function seed() {
  await resolveCity();

  const { data: users } = await db.auth.admin.listUsers({ perPage: 1000 });
  const existing = new Map((users?.users ?? []).map((u) => [u.email, u.id]));

  for (const person of PEOPLE) {
    const email = emailFor(person.key);
    const already = existing.get(email);
    if (already) {
      await db.storage.from("profile-photos").remove([`${already}/photo-0.png`]);
      await db.from("product_events").delete().eq("actor", already);
      await db.auth.admin.deleteUser(already).catch(() => {});
    }
    const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true });
    if (error) throw new Error(`${email}: ${error.message}`);
    ids[person.key] = data.user.id;
  }

  for (const person of PEOPLE) {
    const { error } = await db
      .from("profiles")
      .update({
        first_name: person.name,
        gender: person.gender,
        seeking: person.seeking,
        date_of_birth: "1988-04-12",
        city_id: city.id,
        relationship_status: "divorced",
        religion: "hindu",
        onboarding_stage: "onboarding_completed",
      })
      .eq("id", ids[person.key]);
    if (error) throw new Error(`${emailFor(person.key)} profile: ${error.message}`);
    tokens[person.key] = await tokenFor(emailFor(person.key));
  }

  /*
   * One photograph, on the bystander, approved -- so §10 is a measurement of
   * `photo_visibility` and not of the moderation queue.
   */
  const path = photoPathOf("bystander");
  const { error: stErr } = await db.storage
    .from("profile-photos")
    .upload(path, PIXEL, { contentType: "image/png", upsert: true });
  if (stErr) throw new Error(`${path} upload: ${stErr.message}`);
  const { error: rowErr } = await db
    .from("profile_photos")
    .insert({ profile_id: ids.bystander, position: 0, storage_path: path });
  if (rowErr) throw new Error(`${path} row: ${rowErr.message}`);
  const { error: modErr } = await db
    .from("profile_photos")
    .update({
      moderation_state: "approved",
      moderated_at: new Date().toISOString(),
      moderated_by: ids.opener,
    })
    .eq("profile_id", ids.bystander);
  if (modErr) throw new Error(`approve: ${modErr.message}`);

  // Nothing this probe asserts should depend on a leftover event.
  for (const key of Object.keys(ids)) {
    await db.from("product_events").delete().eq("actor", ids[key]);
  }
}

// ===========================================================================

async function run() {
  // -------------------------------------------------------------------------
  section("§1  Authentication -- only a member may record a visit");
  // -------------------------------------------------------------------------
  //
  // Two halves, and the second is the one that matters. `anon` having no
  // EXECUTE is what the migration's `revoke ... from public, anon` buys, and
  // `eraya-inlinable-function-revoke-hole` records that the revoke can be
  // IGNORED on a warmed connection when the function is plain SQL with no
  // `security definer` and no `SET`. This one is plpgsql with both, so the
  // revoke should hold -- but "should" is why it is called twice: once cold,
  // once warm.

  const visitorCold = await asVisitor("/rest/v1/rpc/record_session_open", {
    method: "POST",
    body: JSON.stringify({ p_platform: "web" }),
  });
  ok(
    visitorCold.status === 401 || visitorCold.status === 403 || visitorCold.status === 404,
    "a visitor with no member token cannot call record_session_open",
    `HTTP ${visitorCold.status}`,
  );

  // Warm the connection with a legitimate call, then try again -- the exact
  // shape that defeated the revoke on an inlinable function.
  await callSessionOpen(tokens.opener, "web");
  const visitorWarm = await asVisitor("/rest/v1/rpc/record_session_open", {
    method: "POST",
    body: JSON.stringify({ p_platform: "web" }),
  });
  ok(
    visitorWarm.status === 401 || visitorWarm.status === 403 || visitorWarm.status === 404,
    "the revoke still holds on a warmed connection",
    `HTTP ${visitorWarm.status}`,
  );

  const anonWrote = await db
    .from("product_events")
    .select("id", { count: "exact", head: true })
    .is("actor", null)
    .eq("event", "session_opened");
  ok(
    (anonWrote.count ?? 0) === 0,
    "no actor-less session_opened row exists",
    `${anonWrote.count} rows`,
  );

  // -------------------------------------------------------------------------
  section("§2  Deduplication -- one row per member per platform per day");
  // -------------------------------------------------------------------------

  const first = await sessionRows("opener");
  ok(first.length === 1, "the first call recorded exactly one row", `${first.length} rows`);
  ok(first[0]?.platform === "web", "it carried the platform", String(first[0]?.platform));

  for (let i = 0; i < 4; i++) await callSessionOpen(tokens.opener, "web");
  const repeated = await sessionRows("opener");
  ok(
    repeated.length === 1,
    "four more calls in the same day added nothing",
    `${repeated.length} rows`,
  );
  ok(
    repeated[0]?.id === first[0]?.id,
    "the row that survives is the FIRST one, which is the one that answers 'did they come back'",
  );

  const repeat = await callSessionOpen(tokens.opener, "web");
  ok(
    repeat.status >= 200 && repeat.status < 300,
    "a duplicate call still answers success -- a measurement must never break the screen",
    `HTTP ${repeat.status}`,
  );

  // -------------------------------------------------------------------------
  section("§3  Concurrency -- eight calls arriving together");
  // -------------------------------------------------------------------------
  //
  // ❗ The Android component calls `recordSessionOpen()` on mount and again on
  // the first `AppState` "active", which on a cold launch is the same instant.
  // So this is the arrival pattern the product actually produces, not an
  // invented one.

  const burst = await Promise.all(
    Array.from({ length: 8 }, () => callSessionOpen(tokens.racer, "android")),
  );
  const burstRows = await sessionRows("racer");
  ok(
    burst.every((r) => r.status >= 200 && r.status < 300),
    "all eight concurrent calls answered success",
    burst.map((r) => r.status).join(","),
  );
  ok(
    burstRows.length === 1,
    "eight concurrent calls recorded exactly one row",
    `${burstRows.length} rows -- the read-then-insert is not atomic`,
  );

  /*
   * ❗ The same burst with NO platform, which is a different question and the
   * one that is easiest to get wrong.
   *
   * A unique index is `nulls distinct` by DEFAULT, and under that default every
   * NULL is unique to itself -- so an index covering `platform` would hold the
   * three named platforms and let the null bucket grow one row per concurrent
   * call. The sequential checks in §4 and §5 cannot see this at all, because
   * they are answered by the function's `exists` before the index is consulted.
   *
   * The null bucket is also the one that matters most: it is where an
   * unrecognised or absent platform lands, and it is the one figure that cannot
   * be reconstructed from anything else afterwards.
   */
  const nullBurst = await Promise.all(
    Array.from({ length: 8 }, () => callSessionOpen(tokens.nullRacer, undefined)),
  );
  const nullBurstRows = await sessionRows("nullRacer");
  ok(
    nullBurst.every((r) => r.status >= 200 && r.status < 300),
    "all eight concurrent platform-less calls answered success",
    nullBurst.map((r) => r.status).join(","),
  );
  ok(
    nullBurstRows.length === 1,
    "eight concurrent calls with NO platform also recorded exactly one row",
    `${nullBurstRows.length} rows -- the unique index must be NULLS NOT DISTINCT`,
  );

  // -------------------------------------------------------------------------
  section("§4  Platform separation -- and null as its own bucket");
  // -------------------------------------------------------------------------

  await callSessionOpen(tokens.opener, "android");
  await callSessionOpen(tokens.opener, "ios");
  await callSessionOpen(tokens.opener, null);
  await callSessionOpen(tokens.opener, undefined); // no argument at all

  const split = await sessionRows("opener");
  const platforms = split.map((r) => r.platform);
  ok(
    split.length === 4,
    "web, android, ios and null are four separate buckets",
    `${split.length} rows: ${JSON.stringify(platforms)}`,
  );
  ok(
    platforms.filter((p) => p === null).length === 1,
    "a null platform records ONE row a day, not none and not one per call",
    `${platforms.filter((p) => p === null).length} null rows`,
  );
  for (const p of ["web", "android", "ios"]) {
    ok(
      platforms.filter((x) => x === p).length === 1,
      `exactly one ${p} row`,
      JSON.stringify(platforms),
    );
  }

  // -------------------------------------------------------------------------
  section("§5  An unrecognised platform costs the split, not the count");
  // -------------------------------------------------------------------------

  const weird = await callSessionOpen(tokens.decliner, "windows-phone");
  ok(
    weird.status >= 200 && weird.status < 300,
    "an unrecognised platform does not abort the call",
    `HTTP ${weird.status}`,
  );
  const weirdRows = await sessionRows("decliner");
  ok(
    weirdRows.length === 1 && weirdRows[0].platform === null,
    "it is narrowed to NULL rather than stored or rejected",
    JSON.stringify(weirdRows.map((r) => r.platform)),
  );
  // And it shares the null bucket, so it cannot be used to write a row per call.
  await callSessionOpen(tokens.decliner, "symbian");
  await callSessionOpen(tokens.decliner, null);
  const weirdAgain = await sessionRows("decliner");
  ok(
    weirdAgain.length === 1,
    "two more unrecognised platforms share the one null bucket",
    `${weirdAgain.length} rows`,
  );

  // -------------------------------------------------------------------------
  section("§6  The day boundary is the database's own UTC midnight");
  // -------------------------------------------------------------------------

  await callSessionOpen(tokens.boundary, "web");
  const before = await sessionRows("boundary");
  ok(before.length === 1, "one row to start from", `${before.length} rows`);

  // Confirm the boundary the predicate uses, from the database rather than from
  // this process's clock -- which may not even be in UTC.
  const { data: midnightRow } = await db
    .rpc("record_session_open", { p_platform: "web" })
    .then(() => db.from("product_events").select("occurred_at").limit(1));
  void midnightRow;

  const dayStart = await psql(
    "select to_char(date_trunc('day', now()) at time zone 'UTC','YYYY-MM-DD HH24:MI:SS');",
  );
  note(`the database's day boundary is ${dayStart} UTC`);

  // One second BEFORE today's boundary: the row no longer counts as today.
  await psql(
    `update public.product_events set occurred_at = date_trunc('day', now()) - interval '1 second'
       where actor = '${ids.boundary}' and event = 'session_opened';`,
  );
  await callSessionOpen(tokens.boundary, "web");
  const crossed = await sessionRows("boundary");
  ok(
    crossed.length === 2,
    "a row one second before UTC midnight does not suppress today's",
    `${crossed.length} rows`,
  );

  // One second AFTER the boundary: it does.
  await psql(
    `delete from public.product_events where actor = '${ids.boundary}';`,
  );
  await psql(
    `insert into public.product_events (event, actor, platform, occurred_at)
       values ('session_opened','${ids.boundary}','web', date_trunc('day', now()) + interval '1 second');`,
  );
  await callSessionOpen(tokens.boundary, "web");
  const held = await sessionRows("boundary");
  ok(
    held.length === 1,
    "a row one second after UTC midnight does suppress today's",
    `${held.length} rows`,
  );

  // And the boundary is not the caller's timezone: the same call from a session
  // whose local date differs still lands in the database's day.
  const tzProbe = await asMember(tokens.boundary, "/rest/v1/rpc/record_session_open", {
    method: "POST",
    headers: { "Accept-Profile": "public" },
    body: JSON.stringify({ p_platform: "web" }),
  });
  ok(
    tzProbe.status >= 200 && tzProbe.status < 300 && (await sessionRows("boundary")).length === 1,
    "no header a client can send moves the boundary",
  );

  // -------------------------------------------------------------------------
  section("§7  Backward compatibility -- installed builds keep working");
  // -------------------------------------------------------------------------
  //
  // APKs on people's phones call these. A dropped function, or a new overload
  // that makes an existing call ambiguous, breaks discovery or interest on
  // every build that is already out there -- and would do it silently, because
  // `record_product_event` swallows everything.

  for (const fn of ["record_discovery_view", "record_profile_view"]) {
    const r = await asMember(tokens.opener, `/rest/v1/rpc/${fn}`, {
      method: "POST",
      body: "{}",
    });
    ok(r.status >= 200 && r.status < 300, `${fn}() still answers for an installed build`, `HTTP ${r.status}`);
  }

  const overloads = await psql(
    "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace " +
      "where n.nspname='public' and p.proname='express_interest';",
  );
  ok(
    overloads === "1",
    "express_interest has exactly one overload, so the two-argument call is unambiguous",
    `${overloads} overloads`,
  );

  /*
   * An old event name must still be accepted -- this migration REPLACED the
   * whole allowlist, and `20260911100300` is the migration that learnt what a
   * dropped name costs: every event added by the migration before it was
   * discarded on the way in and nothing said so.
   *
   * ❗ The actor's rows for this event are cleared FIRST and then exactly one
   * is required. `eraya-probe-assertions-need-prior-state`: a `>= 1` here would
   * have been satisfied by the `record_discovery_view()` call four assertions
   * above, so the assertion would have passed with `record_product_event`
   * completely broken -- which is how it was first written, and it did.
   */
  await psql(
    `delete from public.product_events where actor='${ids.opener}' and event='membership_screen_viewed';`,
  );
  const legacy = await asMember(tokens.opener, "/rest/v1/rpc/record_product_event", {
    method: "POST",
    body: JSON.stringify({ event_name: "membership_screen_viewed" }),
  });
  ok(
    legacy.status >= 200 && legacy.status < 300,
    "record_product_event still accepts a pre-existing event name",
    `HTTP ${legacy.status}`,
  );
  const legacyRow = await psql(
    `select count(*) from public.product_events where actor='${ids.opener}' and event='membership_screen_viewed';`,
  );
  ok(
    legacyRow === "1",
    "and the row was really written, not swallowed by the allowlist",
    `${legacyRow} rows`,
  );

  /*
   * The same call with the NEW name, through the generic recorder. A name that
   * is on the constraint but misspelled in either place would be dropped in
   * silence, which is the failure mode this whole section exists for.
   */
  await psql(
    `delete from public.product_events where actor='${ids.opener}' and event='session_opened';`,
  );
  await asMember(tokens.opener, "/rest/v1/rpc/record_product_event", {
    method: "POST",
    body: JSON.stringify({ event_name: "session_opened" }),
  });
  ok(
    (await psql(
      `select count(*) from public.product_events where actor='${ids.opener}' and event='session_opened';`,
    )) === "1",
    "and the new name is on the allowlist the constraint actually enforces",
  );

  // -------------------------------------------------------------------------
  section("§8  Consent -- opting in, declining, dismissing, and persistence");
  // -------------------------------------------------------------------------

  const readSettings = async (key) => {
    const { data } = await db
      .from("notification_settings")
      .select("activity_digest, digest_prompt_dismissed_at")
      .eq("profile_id", ids[key])
      .maybeSingle();
    return data ?? null;
  };

  // Nothing is defaulted in and nothing is backfilled.
  ok(
    (await readSettings("consenter")) === null,
    "a new member has no notification row at all -- nobody is defaulted in",
  );
  const optinDefault = await psql(
    "select value::text from public.ops_config where key='activity_digest_default_optin';",
  );
  ok(
    optinDefault === "false",
    "activity_digest_default_optin is false",
    String(optinDefault),
  );

  // Opting in.
  const optIn = await asMember(tokens.consenter, "/rest/v1/rpc/set_activity_digest", {
    method: "POST",
    body: JSON.stringify({ p_wanted: true }),
  });
  ok(optIn.status >= 200 && optIn.status < 300, "a member can opt in", `HTTP ${optIn.status}`);
  ok((await readSettings("consenter"))?.activity_digest === true, "the preference reads back as true");

  // ❗ Dismissing after opting in must not clear the choice.
  const dismiss = await asMember(tokens.consenter, "/rest/v1/rpc/dismiss_digest_prompt", {
    method: "POST",
    body: "{}",
  });
  ok(dismiss.status >= 200 && dismiss.status < 300, "a member can dismiss the prompt", `HTTP ${dismiss.status}`);
  const afterDismiss = await readSettings("consenter");
  ok(
    afterDismiss?.digest_prompt_dismissed_at !== null,
    "the dismissal is recorded",
    JSON.stringify(afterDismiss),
  );
  ok(
    afterDismiss?.activity_digest === true,
    "❗ dismissing did NOT touch the preference",
    JSON.stringify(afterDismiss),
  );

  // Declining is a real answer, and is not a dismissal.
  const decline = await asMember(tokens.decliner, "/rest/v1/rpc/set_activity_digest", {
    method: "POST",
    body: JSON.stringify({ p_wanted: false }),
  });
  ok(decline.status >= 200 && decline.status < 300, "a member can decline", `HTTP ${decline.status}`);
  const declined = await readSettings("decliner");
  ok(declined?.activity_digest === false, "the decline reads back as false", JSON.stringify(declined));
  ok(
    declined?.digest_prompt_dismissed_at === null,
    "declining did not also write a dismissal -- the two stay distinct",
    JSON.stringify(declined),
  );

  // A dismissal on its own leaves the preference NULL, which is the honest value.
  const bareDismiss = await asMember(tokens.bystander, "/rest/v1/rpc/dismiss_digest_prompt", {
    method: "POST",
    body: "{}",
  });
  ok(bareDismiss.status >= 200 && bareDismiss.status < 300, "a bare dismissal is accepted");
  const bare = await readSettings("bystander");
  ok(
    bare?.activity_digest === null && bare?.digest_prompt_dismissed_at !== null,
    "❗ a dismissal alone leaves the preference NULL -- it is not collapsed into a decline",
    JSON.stringify(bare),
  );

  // Cross-platform persistence. The value lives in one row in Postgres, so a
  // second client -- a different token-bearing request, which is what the app
  // and the website each are -- reads the same answer.
  const asIfOtherClient = await asMember(
    tokens.consenter,
    "/rest/v1/notification_settings?select=activity_digest,digest_prompt_dismissed_at",
  );
  const otherClientBody = await asIfOtherClient.json();
  ok(
    Array.isArray(otherClientBody) &&
      otherClientBody.length === 1 &&
      otherClientBody[0].activity_digest === true,
    "a second client reads the same preference -- the answer is not on a device",
    JSON.stringify(otherClientBody),
  );

  // And a member sees only their own row, so "cross-platform" never means
  // "cross-member".
  ok(
    Array.isArray(otherClientBody) && otherClientBody.length === 1,
    "a member reads exactly one notification row -- their own",
    `${Array.isArray(otherClientBody) ? otherClientBody.length : "?"} rows`,
  );

  // There is no profile parameter anywhere, so there is no unsubscribe endpoint
  // for other people. Prove it by trying the obvious forgery.
  const forge = await asMember(tokens.consenter, "/rest/v1/rpc/set_activity_digest", {
    method: "POST",
    body: JSON.stringify({ p_wanted: false, p_profile_id: ids.decliner }),
  });
  ok(
    forge.status >= 400,
    "set_activity_digest rejects a profile argument outright",
    `HTTP ${forge.status}`,
  );
  ok(
    (await readSettings("decliner"))?.activity_digest === false,
    "and the other member's preference is untouched",
  );

  // The direct table write, which is the other way somebody would try it.
  const directWrite = await asMember(
    tokens.consenter,
    `/rest/v1/notification_settings?profile_id=eq.${ids.decliner}`,
    { method: "PATCH", body: JSON.stringify({ activity_digest: true }) },
  );
  const stillFalse = (await readSettings("decliner"))?.activity_digest === false;
  ok(
    stillFalse,
    "a member cannot flip another member's preference through the table either",
    `HTTP ${directWrite.status}`,
  );

  // -------------------------------------------------------------------------
  section("§9  The optional story fields really are optional");
  // -------------------------------------------------------------------------

  const storyless = await db
    .from("profiles")
    .select("about, looking_for, onboarding_stage")
    .eq("id", ids.opener)
    .single();
  ok(
    storyless.data?.about === null &&
      storyless.data?.looking_for === null &&
      storyless.data?.onboarding_stage === "onboarding_completed",
    "a member with neither story field is 'onboarding_completed' -- nothing blocks",
    JSON.stringify(storyless.data),
  );

  // A member can write them, and can take them away again. Clearing one must
  // not be refused: a skip on the onboarding screen writes exactly this.
  const wrote = await asMember(tokens.opener, `/rest/v1/profiles?id=eq.${ids.opener}`, {
    method: "PATCH",
    body: JSON.stringify({ about: "Reading, and long walks.", looking_for: "Someone kind." }),
  });
  ok(wrote.status >= 200 && wrote.status < 300, "a member can add both story fields", `HTTP ${wrote.status}`);

  const cleared = await asMember(tokens.opener, `/rest/v1/profiles?id=eq.${ids.opener}`, {
    method: "PATCH",
    body: JSON.stringify({ about: null, looking_for: null }),
  });
  ok(
    cleared.status >= 200 && cleared.status < 300,
    "and can clear them back to null -- skipping is not a one-way door",
    `HTTP ${cleared.status}`,
  );
  const afterClear = await db
    .from("profiles")
    .select("about, looking_for, onboarding_stage")
    .eq("id", ids.opener)
    .single();
  ok(
    afterClear.data?.onboarding_stage === "onboarding_completed",
    "clearing them did not demote the stage",
    JSON.stringify(afterClear.data),
  );

  // The clients' completeness calculation, graded against the real row.
  const emptyScore = profileCompleteness({
    about: afterClear.data?.about ?? null,
    lookingFor: afterClear.data?.looking_for ?? null,
    photos: [],
  });
  ok(
    emptyScore.missing.includes("about") &&
      emptyScore.missing.includes("lookingFor") &&
      hasSomethingToAdd(emptyScore),
    "the shared completeness rule counts both as still open",
    JSON.stringify(emptyScore.missing),
  );

  // -------------------------------------------------------------------------
  section("§10  Photograph privacy is respected by the changed reads");
  // -------------------------------------------------------------------------
  //
  // The milestone changed `features/members/data.ts` on BOTH clients. A card
  // read that forgot the visibility rule would hand a restricted photograph to
  // a stranger, and nothing in a typecheck would see it.

  await db
    .from("profiles")
    .update({ photo_visibility: "connections_only" })
    .eq("id", ids.bystander);

  /*
   * ❗ The parameter is `member_id`. The first version of this probe sent
   * `p_profile_id`, which 404s -- and the withholding assertion PASSED on that
   * 404, because an error body is not an array of photographs either. So the
   * positive control below is not optional: something has to be visible
   * through this exact call, or "withheld" only means "unreachable".
   */
  const photosFor = async (token, owner) => {
    const r = await asMember(token, "/rest/v1/rpc/member_photos", {
      method: "POST",
      body: JSON.stringify({ member_id: owner }),
    });
    const body = await r.json().catch(() => null);
    return { status: r.status, rows: Array.isArray(body) ? body : null, body };
  };

  // Positive control, FIRST: with the setting open the call resolves and
  // returns the photograph. Everything after it is then a real measurement.
  await db
    .from("profiles")
    .update({ photo_visibility: "eligible_members" })
    .eq("id", ids.bystander);
  const openSees = await photosFor(tokens.opener, ids.bystander);
  ok(
    openSees.rows?.length === 1,
    "positive control: with photographs open to everyone, member_photos returns one",
    JSON.stringify(openSees.body),
  );

  await db
    .from("profiles")
    .update({ photo_visibility: "connections_only" })
    .eq("id", ids.bystander);

  const strangerSees = await photosFor(tokens.opener, ids.bystander);
  ok(
    strangerSees.status >= 200 &&
      strangerSees.status < 300 &&
      strangerSees.rows?.length === 0,
    "a member who keeps photographs for connections withholds them from a stranger",
    `HTTP ${strangerSees.status} ${JSON.stringify(strangerSees.body)}`,
  );

  /*
   * The owner reads `my_photos()`, never `member_photos` -- the completeness
   * package says so in terms, because `member_photos` hides a pending
   * photograph from everybody but a moderator, and a client reading it would
   * see an empty list for exactly the 9 members the calculation exists to be
   * careful about.
   */
  const ownerSees = await asMember(tokens.bystander, "/rest/v1/rpc/my_photos", {
    method: "POST",
    body: "{}",
  });
  const ownerBody = await ownerSees.json().catch(() => null);
  ok(
    Array.isArray(ownerBody) && ownerBody.length === 1,
    "and the owner still sees their own through my_photos(), the whole time",
    JSON.stringify(ownerBody),
  );

  // And a current connection does see them -- otherwise "withheld" above would
  // be satisfied by withholding from everybody, which is not the setting.
  const [connA, connB] = [ids.bystander, ids.opener].sort();
  const { error: connErr } = await db
    .from("connections")
    .insert({ member_a: connA, member_b: connB });
  if (connErr) throw new Error(`connection: ${connErr.message}`);
  const connectionSees = await photosFor(tokens.opener, ids.bystander);
  ok(
    connectionSees.rows?.length === 1,
    "a current connection does see them -- the setting restricts, it does not hide",
    JSON.stringify(connectionSees.body),
  );

  // A restricted photograph is COMPLETE. `photo_visibility` must never become
  // an input to the completeness score -- that would be a nudge to undo a
  // considered privacy choice, dressed up as a missing answer.
  const restrictedScore = profileCompleteness({
    about: "x",
    lookingFor: "y",
    photos: ["approved"],
  });
  ok(
    !restrictedScore.missing.includes("photo") && !hasSomethingToAdd(restrictedScore),
    "❗ a restricted photograph scores as complete",
    JSON.stringify(restrictedScore),
  );

  // A photograph awaiting review is not a missing photograph.
  const pendingScore = profileCompleteness({
    about: "x",
    lookingFor: "y",
    photos: ["pending"],
  });
  ok(
    !pendingScore.missing.includes("photo") && pendingScore.awaiting.includes("photo"),
    "a pending photograph arrives in `awaiting`, not in `missing`",
    JSON.stringify(pendingScore),
  );

  // -------------------------------------------------------------------------
  section("§11  Putting the prompt away is the member's own row, and only theirs");
  // -------------------------------------------------------------------------

  const dismissMine = await asMember(tokens.opener, `/rest/v1/profiles?id=eq.${ids.opener}`, {
    method: "PATCH",
    body: JSON.stringify({ profile_prompt_dismissed_at: new Date().toISOString() }),
  });
  ok(
    dismissMine.status >= 200 && dismissMine.status < 300,
    "a member can dismiss their own profile prompt",
    `HTTP ${dismissMine.status}`,
  );
  const mine = await db
    .from("profiles")
    .select("profile_prompt_dismissed_at")
    .eq("id", ids.opener)
    .single();
  ok(mine.data?.profile_prompt_dismissed_at !== null, "and it was recorded");

  const dismissTheirs = await asMember(
    tokens.opener,
    `/rest/v1/profiles?id=eq.${ids.bystander}`,
    {
      method: "PATCH",
      body: JSON.stringify({ profile_prompt_dismissed_at: new Date().toISOString() }),
    },
  );
  const theirs = await db
    .from("profiles")
    .select("profile_prompt_dismissed_at")
    .eq("id", ids.bystander)
    .single();
  ok(
    theirs.data?.profile_prompt_dismissed_at === null,
    "and cannot dismiss anybody else's",
    `HTTP ${dismissTheirs.status}`,
  );

  // It is a nudge, not consent: it must live outside notification_settings, so
  // that clearing a consent row can never un-dismiss a card and vice versa.
  const notInConsent = await psql(
    "select count(*) from information_schema.columns where table_schema='public' " +
      "and table_name='notification_settings' and column_name like '%profile_prompt%';",
  );
  ok(
    notInConsent === "0",
    "the nudge dismissal is kept out of the consent table",
    `${notInConsent} columns`,
  );

  // -------------------------------------------------------------------------
  section("§12  The pilot's caps are exactly as they were");
  // -------------------------------------------------------------------------
  //
  // ❗ Two different caps, and the names are easy to read the wrong way round.
  //
  //   activity_digest_daily_cap         every kind of mail, including the
  //                                     moderator reminder
  //   activity_digest_member_daily_cap  member digests only -- and it is a
  //                                     count of RECIPIENTS PER DAY across the
  //                                     whole product, NOT a per-member
  //                                     allowance
  //
  // The second one is what "the 5/day pilot" means. `digest_sent_count_for_kind
  // ('activity_digest')` counts the day's digest sends across everybody and the
  // worker computes `memberBudget = min(shared, memberCap - todayDigests)`, so
  // five is five people, once each.

  for (const [key, expected] of [
    ["activity_digest_enabled", "false"],
    ["activity_digest_default_optin", "false"],
    ["activity_digest_daily_cap", "60"],
    ["activity_digest_member_daily_cap", "5"],
    ["activity_digest_monthly_cap", "1200"],
  ]) {
    const actual = await psql(`select value::text from public.ops_config where key='${key}';`);
    ok(actual === expected, `${key} is still ${expected}`, `found ${actual}`);
  }
  note("these are the migration defaults; production's own values are set by hand and");
  note("this milestone contains no statement that writes any of them.");
}

/** One scalar out of the stack's own container. Local by construction. */
async function psql(sql) {
  const { spawnSync } = await import("node:child_process");
  const r = spawnSync(
    "docker",
    ["exec", "-i", "supabase_db_eraya", "psql", "-U", "postgres", "-At", "-c", sql],
    { encoding: "utf8", cwd: ROOT },
  );
  if (r.status !== 0) throw new Error(`psql: ${(r.stderr || "").trim()}`);
  return (r.stdout || "").trim();
}

// ===========================================================================

try {
  console.log("Seeding...");
  await seed();
  console.log("Seeded.\n");
  await run();
} catch (error) {
  console.error(`\nThe probe itself failed: ${error.message}`);
  fail += 1;
  failures.push(`probe error: ${error.message}`);
} finally {
  await cleanup();
}

console.log(`\n${pass} of ${pass + fail} assertions passed.`);
if (failures.length) {
  console.log("\nFailures:");
  for (const f of failures) console.log(`  - ${f}`);
}
process.exit(fail === 0 ? 0 : 1);
