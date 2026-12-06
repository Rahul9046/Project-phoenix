/**
 * Does expanded relationship eligibility actually behave the way it reads?
 *
 * Run through `npm run eligibility:local`, which resolves the local stack and
 * strips the remote escape hatch from this process's environment. There is no
 * override and no way to point this at production: it creates accounts, writes
 * interests and connections, uploads image bytes, flips an `ops_config` switch,
 * blocks, suspends and deletes.
 *
 * ---------------------------------------------------------------------------
 * The four things that are not visible by reading the SQL
 * ---------------------------------------------------------------------------
 *
 *   1. ❗ THAT NOBODY WHO WAS ALREADY HERE IS AFFECTED. The rule's first branch
 *      is supposed to make that structural. "Supposed to" is the whole reason
 *      for §3: the exact ordered deck of every established fixture is
 *      fingerprinted with the feature off, with it on, and with a
 *      never-married member present, and the three fingerprints have to be
 *      identical. `20261205100100`'s rollout used the same technique against
 *      production and it is the only kind of evidence that settles this.
 *
 *   2. ❗ THAT THE CLIENT-CAPABILITY GUARD WORKS AT ALL. It depends on PostgREST
 *      putting request headers into a GUC that `current_setting` can read. If
 *      that is wrong -- a proxy that strips the header, a GUC that is not set
 *      for an RPC -- then `client_supports` answers false for every caller and
 *      the feature is silently dead for the website too. §7 calls the same
 *      endpoint twice, once with the header and once without, and requires the
 *      answers to DIFFER. A test that only checked the absent case would pass
 *      on a mechanism that never works.
 *
 *   3. ❗ THAT AN EXISTING CONNECTION SURVIVES A WITHDRAWN PREFERENCE. The
 *      override is one `exists` in one function, and every surface reaches it
 *      differently: `my_conversations` through a lateral that DROPS the row,
 *      `member_photos` through an `exists` over `member_profile`, the storage
 *      policy through a separate predicate. §9 withdraws the preference with a
 *      live conversation in place and checks all four, because a lateral
 *      dropping a row is silent -- no error, no log, just an inbox one shorter.
 *
 *   4. ❗ THAT THE TWO IMPLEMENTATIONS OF THE RULE AGREE. `packages/eligibility`
 *      is what the screens use to explain themselves; Postgres is what decides.
 *      §2 evaluates the SQL function over all 450 combinations and grades the
 *      TypeScript against it. Two copies of one sentence always drift, and the
 *      drift is invisible until somebody is shown a profile the server then
 *      refuses to open.
 *
 * Everything else here is a regression check. Blocks, suspension, passes,
 * demonstration isolation, photograph privacy, geographical reach and gender
 * compatibility are all asserted with a never-married member in the fixture
 * set -- not because this feature touches them, but because it added a term to
 * the one clause they all live in.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createClient } from "@supabase/supabase-js";

import { isLocalTarget } from "./lib/probe-target.mjs";
// The clients' own copy of the rule, graded here against what SQL answered.
// Imported rather than restated: a second implementation agreeing with this
// file and not with Postgres would pass and prove nothing.
import {
  CAPABILITY_HEADER,
  EXPANDED_STATUSES_CAPABILITY,
  chaptersMayMeet,
} from "../packages/eligibility/src/index.ts";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const URL_BASE = process.env.SUPABASE_URL;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ANON = process.env.SUPABASE_ANON_KEY;

if (!URL_BASE || !SERVICE || !ANON) {
  console.error("Run `npm run eligibility:local`, which resolves the local stack for you.");
  process.exit(1);
}
if (!isLocalTarget(URL_BASE)) {
  console.error(`\nREFUSING: ${URL_BASE} is not a local Supabase stack.`);
  console.error("This probe creates accounts, flips an ops_config switch, uploads");
  console.error("photographs and deletes several accounts. There is deliberately");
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
// Geography, from the shipped dataset
// ---------------------------------------------------------------------------
//
// Real rows rather than invented ones. A fabricated city with a null state
// would quietly put every fixture in the same reach tier and make §11 agree
// with itself about nothing.

const cities = {};

async function resolveCities() {
  const { data, error } = await db
    .from("cities")
    .select("id, name, state")
    .in("name", ["Pune", "Bengaluru"])
    .eq("is_active", true);
  if (error) throw new Error(`cities: ${error.message}`);
  for (const row of data ?? []) cities[row.name] = row;
  for (const name of ["Pune", "Bengaluru"]) {
    if (!cities[name]) throw new Error(`city dataset is missing ${name}`);
  }
  if (cities.Pune.state === cities.Bengaluru.state) {
    throw new Error("Pune and Bengaluru are expected to be in different states");
  }
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------
//
// Everybody is 1988 so age is never the reason an assertion moves. The viewers
// are women seeking men; the people expected to be visible are men seeking
// women, except where rule 5 needs a never-married woman.
//
// `open` is the three-state preference and all three states are present,
// because "null is treated as no" is a claim about `coalesce` that has to be
// measured and not read.

const PEOPLE = [
  // The viewers. Same city, same gender, same chapter -- the only difference
  // between them is the preference, which is what makes §5 a measurement of the
  // preference rather than of anything else.
  { key: "notAsked", name: "Oviya", gender: "woman", seeking: ["man"], city: "Pune", chapter: "divorced", open: null },
  { key: "opened", name: "Padma", gender: "woman", seeking: ["man"], city: "Pune", chapter: "divorced", open: true },
  { key: "declined", name: "Devika", gender: "woman", seeking: ["man"], city: "Pune", chapter: "divorced", open: false },

  // The control. Must be in every deck, in every configuration, throughout.
  { key: "divorcedMan", name: "Pranav", gender: "man", seeking: ["woman"], city: "Pune", chapter: "divorced", open: null },
  { key: "widowedMan", name: "Vinod", gender: "man", seeking: ["woman"], city: "Pune", chapter: "widowed", open: null },

  // The new population.
  { key: "nmMan", name: "Nikhil", gender: "man", seeking: ["woman"], city: "Pune", chapter: "never_married" },
  { key: "nmMan2", name: "Naveen", gender: "man", seeking: ["woman"], city: "Pune", chapter: "never_married" },
  // Gender-compatible with nmMan, so rule 5 is actually reachable: without her,
  // "two never-married members never meet" would be true because of
  // `genders_are_compatible` and this probe would prove nothing.
  { key: "nmWoman", name: "Nalini", gender: "woman", seeking: ["man"], city: "Pune", chapter: "never_married", open: null },

  // Becomes a live connection with `opened`, who then withdraws. §9.
  { key: "nmPartner", name: "Nirmal", gender: "man", seeking: ["woman"], city: "Pune", chapter: "never_married" },

  // Must stay invisible for reasons that have nothing to do with chapters.
  { key: "blockedNm", name: "Bhavesh", gender: "man", seeking: ["woman"], city: "Pune", chapter: "never_married" },
  { key: "suspendedNm", name: "Suresh", gender: "man", seeking: ["woman"], city: "Pune", chapter: "never_married" },
  { key: "passedNm", name: "Pramod", gender: "man", seeking: ["woman"], city: "Pune", chapter: "never_married" },
  { key: "unfinishedNm", name: "Umesh", gender: "man", seeking: ["woman"], city: "Pune", chapter: "never_married", unfinished: true },
  { key: "farNm", name: "Bhaskar", gender: "man", seeking: ["woman"], city: "Bengaluru", chapter: "never_married" },

  // The other population, both sides of it.
  { key: "demoViewer", name: "Devi", gender: "woman", seeking: ["man"], city: "Pune", chapter: "divorced", open: true, demo: true },
  { key: "demoNm", name: "Dinesh", gender: "man", seeking: ["woman"], city: "Pune", chapter: "never_married", demo: true },
];

const ids = {};
const tokens = {};
const byId = {};

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  "base64",
);

const emailFor = (key) => `elig-${key.toLowerCase()}@seed.local`;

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

/**
 * A member request.
 *
 * ❗ `capable` decides whether the capability header goes out, and it defaults
 * to TRUE -- which is what the website and a current app send. Every assertion
 * that is about the product rule rather than about the compatibility guard runs
 * capable, so a false there is never mistaken for an eligibility decision.
 */
const asMember = (token, path, init = {}, capable = true) =>
  fetch(`${URL_BASE}${path}`, {
    ...init,
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(capable ? { [CAPABILITY_HEADER]: EXPANDED_STATUSES_CAPABILITY } : {}),
      ...(init.headers ?? {}),
    },
  });

async function rpcJson(token, fn, args = {}, capable = true) {
  const r = await asMember(
    token,
    `/rest/v1/rpc/${fn}`,
    { method: "POST", body: JSON.stringify(args) },
    capable,
  );
  const body = await r.json().catch(() => null);
  return { status: r.status, body };
}

/** The same, as the service role, for the functions members may not call. */
async function rpcService(fn, args = {}) {
  const r = await fetch(`${URL_BASE}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: {
      apikey: SERVICE,
      Authorization: `Bearer ${SERVICE}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
  });
  const body = await r.json().catch(() => null);
  return { status: r.status, body };
}

/** The deck, as fixture keys in the order the database returned them. */
async function deckFor(token, args = {}, capable = true) {
  const { status, body } = await rpcJson(
    token,
    "discover_members",
    { max_results: 50, ...args },
    capable,
  );
  if (status !== 200 || !Array.isArray(body)) return { status, keys: null, rows: null };
  return {
    status,
    keys: body.map((row) => byId[row.id] ?? `?${row.id.slice(0, 8)}`),
    rows: body,
  };
}

async function availabilityFor(token, args = {}, capable = true) {
  const { status, body } = await rpcJson(token, "discovery_availability", args, capable);
  const row = Array.isArray(body) ? body[0] : body;
  return { status, row: row ?? null };
}

async function profileFor(token, targetKey, capable = true) {
  const { status, body } = await rpcJson(
    token,
    "member_profile",
    { member_id: ids[targetKey] },
    capable,
  );
  const row = Array.isArray(body) ? body[0] : null;
  return { status, row };
}

const downloadAs = (token, path) =>
  fetch(`${URL_BASE}/storage/v1/object/profile-photos/${path}`, {
    headers: { apikey: ANON, Authorization: `Bearer ${token}` },
  }).then((r) => r.status);

async function signAs(token, path) {
  const r = await asMember(token, `/storage/v1/object/sign/profile-photos/${path}`, {
    method: "POST",
    body: JSON.stringify({ expiresIn: 3600 }),
  });
  const body = await r.json().catch(() => null);
  return { status: r.status, signed: body?.signedURL ?? body?.signedUrl ?? null };
}

const photoPathOf = (key) => `${ids[key]}/photo-0.png`;

/*
 * ---------------------------------------------------------------------------
 * A pre-0.1.8 Android build, reproduced
 * ---------------------------------------------------------------------------
 *
 * The thing under test in sections 16 and 17 is a bundle already on somebody's
 * phone. It cannot be imported or changed, so it is carried here as a faithful
 * copy of the two things it does, taken from the `android-v0.1.7` tag.
 *
 * ❗ Both halves are checked rather than trusted. `LEGACY_PROFILE_COLUMNS` is
 * asserted against the current `SessionProvider.tsx` -- if the column list ever
 * changes, this probe is exercising a request shape no client sends and says so
 * -- and the renderer has a must-fail control: it HAS to throw on
 * `never_married`, or every other assertion in section 16 is passing against a
 * copy that stopped reproducing the defect.
 */

/** `SessionProvider`'s own-profile select list at the android-v0.1.7 tag. */
const LEGACY_PROFILE_COLUMNS =
  "id, first_name, date_of_birth, gender, seeking, city_id, other_city, " +
  "relationship_status, religion, languages_undisclosed, phone_verified_at, " +
  "phone_verified_via, onboarding_stage";

/** The CLOSED three-key map every build up to 0.1.7 compiled. */
const LEGACY_LABEL_KEYS = {
  divorced: "onboarding.relationship.divorced",
  separated: "onboarding.relationship.separated",
  widowed: "onboarding.relationship.widowed",
};

/** `packages/i18n`'s `lookup`, before this branch added the non-string guard. */
function legacyLookup(source, key) {
  let node = source;
  for (const segment of key.split(".")) {
    if (typeof node !== "object" || node === null) return undefined;
    node = node[segment];
  }
  return typeof node === "string" ? node : undefined;
}

const LEGACY_DICTIONARY = {
  onboarding: {
    relationship: { divorced: "Divorced", separated: "Separated", widowed: "Widowed" },
  },
};

/**
 * `you/profile.tsx` at the android-v0.1.7 tag, reduced to the one expression
 * that matters. Throws a TypeError on a chapter the map does not carry.
 */
function legacyRenderChapter(status) {
  return status
    ? legacyLookup(LEGACY_DICTIONARY, LEGACY_LABEL_KEYS[status]) ?? ""
    : null;
}

/** True when a legacy build would crash rendering this chapter. */
function legacyWouldCrashOn(status) {
  try {
    legacyRenderChapter(status);
    return false;
  } catch {
    return true;
  }
}

/**
 * The member's own profile, exactly as a legacy build asks for it.
 *
 * Direct table read, not an RPC -- which is the whole reason this surface is
 * dangerous. No capability header, because no build before 0.1.8 sends one.
 */
async function legacyOwnProfileRead(token, id) {
  const r = await asMember(
    token,
    `/rest/v1/profiles?id=eq.${id}&select=${encodeURIComponent(LEGACY_PROFILE_COLUMNS)}`,
    {},
    false,
  );
  const body = await r.json().catch(() => null);
  return { status: r.status, row: Array.isArray(body) ? body[0] ?? null : null };
}

/** A member writing their own chapter, the way a hand-written PATCH would. */
async function patchOwnChapter(token, id, patch, capable = true) {
  const r = await asMember(
    token,
    `/rest/v1/profiles?id=eq.${id}`,
    { method: "PATCH", body: JSON.stringify(patch) },
    capable,
  );
  return { status: r.status, body: await r.text() };
}

async function setSwitch(on) {
  const { error } = await db
    .from("ops_config")
    .update({ value: on, updated_at: new Date().toISOString() })
    .eq("key", "expanded_eligibility_enabled");
  if (error) throw new Error(`switch: ${error.message}`);
}

async function setOpenness(key, value) {
  const { error } = await db
    .from("profiles")
    .update({ open_to_never_married: value })
    .eq("id", ids[key]);
  if (error) throw new Error(`openness ${key}: ${error.message}`);
}

/**
 * The ordered deck of every established fixture, hashed.
 *
 * The ONE measurement that settles "nothing changed for anybody who was already
 * here". Not a count: the order is part of what a member sees, and a rule that
 * reshuffled the deck without removing anybody would be a change nobody could
 * describe but everybody would notice.
 *
 * Only the established viewers are fingerprinted. Including the never-married
 * fixtures would make the hash move whenever the switch moves, which is exactly
 * what it is supposed to detect.
 */
const ESTABLISHED_VIEWERS = ["notAsked", "declined", "divorcedMan", "widowedMan"];

async function deckFingerprint() {
  const parts = [];
  for (const key of ESTABLISHED_VIEWERS) {
    const deck = await deckFor(tokens[key]);
    parts.push(`${key}:${(deck.rows ?? []).map((row) => row.id).join(",")}`);
  }
  const { createHash } = await import("node:crypto");
  return createHash("md5").update(parts.join("|")).digest("hex");
}

async function cleanup() {
  for (const key of Object.keys(ids)) {
    await db.storage.from("profile-photos").remove([photoPathOf(key)]);
    await db.auth.admin.deleteUser(ids[key]).catch(() => {});
  }
  // The switch is left as it was found: shut. A probe that leaves a feature
  // switched on would make the NEXT probe's baseline wrong, and nothing would
  // say so.
  await setSwitch(false).catch(() => {});
}

async function seed() {
  await resolveCities();

  const { data: users } = await db.auth.admin.listUsers({ perPage: 1000 });
  const existing = new Map((users?.users ?? []).map((u) => [u.email, u.id]));

  for (const person of PEOPLE) {
    const email = emailFor(person.key);
    const already = existing.get(email);
    if (already) {
      await db.storage.from("profile-photos").remove([`${already}/photo-0.png`]);
      await db.auth.admin.deleteUser(already).catch(() => {});
    }

    const { data, error } = await db.auth.admin.createUser({
      email,
      email_confirm: true,
    });
    if (error) throw new Error(`${email}: ${error.message}`);
    ids[person.key] = data.user.id;
    byId[data.user.id] = person.key;
  }

  /*
   * ❗ The never-married fixtures are written with the switch ON and everybody
   * else with it off, in two passes.
   *
   * `profiles_guard_expanded_eligibility` refuses a write that moves a profile
   * into `never_married` while the switch is shut, which is the behaviour §1
   * asserts BEFORE this happens. So the seed has to open the switch to build
   * the fixtures, and §3's first fingerprint is taken while they are present
   * but the switch is shut again -- which is the real pre-activation state.
   */
  await setSwitch(true);

  for (const person of PEOPLE) {
    const neverMarried = person.chapter === "never_married";
    const { error } = await db
      .from("profiles")
      .update({
        first_name: person.name,
        gender: person.gender,
        seeking: person.seeking,
        date_of_birth: "1988-04-12",
        city_id: cities[person.city].id,
        relationship_status: person.chapter,
        open_to_never_married: neverMarried ? false : (person.open ?? null),
        expanded_eligibility_acknowledged_at: neverMarried
          ? new Date().toISOString()
          : null,
        onboarding_stage: person.unfinished ? "phone_verified" : "onboarding_completed",
        ...(person.demo ? { account_kind: "demonstration" } : {}),
      })
      .eq("id", ids[person.key]);
    if (error) throw new Error(`${emailFor(person.key)} profile: ${error.message}`);

    tokens[person.key] = await tokenFor(emailFor(person.key));

    const path = photoPathOf(person.key);
    const { error: stErr } = await db.storage
      .from("profile-photos")
      .upload(path, PIXEL, { contentType: "image/png", upsert: true });
    if (stErr) throw new Error(`${path} upload: ${stErr.message}`);
    const { error: rowErr } = await db
      .from("profile_photos")
      .insert({ profile_id: ids[person.key], position: 0, storage_path: path });
    if (rowErr) throw new Error(`${path} row: ${rowErr.message}`);
  }

  // Approve every photograph, so this probe tests eligibility and not the queue.
  const { error: modErr } = await db
    .from("profile_photos")
    .update({
      moderation_state: "approved",
      moderated_at: new Date().toISOString(),
      moderated_by: ids.notAsked,
    })
    .in("profile_id", Object.values(ids));
  if (modErr) throw new Error(`approve: ${modErr.message}`);

  // A pass already taken, a block, and a suspension.
  const { error: iErr } = await db
    .from("member_interests")
    .insert([{ from_id: ids.opened, to_id: ids.passedNm, kind: "passed" }]);
  if (iErr) throw new Error(`interests: ${iErr.message}`);

  const { error: bErr } = await db
    .from("member_blocks")
    .insert({ blocker_id: ids.opened, blocked_id: ids.blockedNm });
  if (bErr) throw new Error(`block: ${bErr.message}`);

  const { error: sErr } = await db
    .from("profiles")
    .update({ suspended_at: new Date().toISOString() })
    .eq("id", ids.suspendedNm);
  if (sErr) throw new Error(`suspend: ${sErr.message}`);

  /*
   * A live connection between `opened` and `nmPartner`, built the way the
   * product builds one -- two reciprocal interests through `express_interest`,
   * not an INSERT into `connections`. §9 depends on this being a connection the
   * triggers accepted rather than one written around them.
   */
  const first = await rpcJson(tokens.nmPartner, "express_interest", {
    target_id: ids.opened,
    decision: "interested",
  });
  if (first.status !== 200) {
    throw new Error(`seed interest nmPartner->opened: ${JSON.stringify(first.body)}`);
  }
  const second = await rpcJson(tokens.opened, "express_interest", {
    target_id: ids.nmPartner,
    decision: "interested",
  });
  if (second.status !== 200 || !second.body) {
    throw new Error(`seed connection: ${JSON.stringify(second.body)}`);
  }
  const connectionId = second.body;

  const { error: mErr } = await db.from("messages").insert({
    connection_id: connectionId,
    sender_id: ids.nmPartner,
    body: "Hello, it is good to meet you.",
  });
  if (mErr) throw new Error(`seed message: ${mErr.message}`);

  await setSwitch(false);

  note(`${PEOPLE.length} fixtures in ${Object.keys(cities).length} cities`);
  note(`connection ${connectionId.slice(0, 8)} between opened and nmPartner`);
  return connectionId;
}

async function main() {
  const connectionId = await seed();

  // -------------------------------------------------------------------------
  section("1. With the switch shut, the value cannot be stored at all");
  // -------------------------------------------------------------------------
  //
  // The safeguard the whole staged rollout rests on. If this fails, applying
  // the migration to production is not inert and every claim about installed
  // Android builds is void.

  const refusedStatus = await db
    .from("profiles")
    .update({
      relationship_status: "never_married",
      expanded_eligibility_acknowledged_at: new Date().toISOString(),
    })
    .eq("id", ids.divorcedMan);
  ok(
    Boolean(refusedStatus.error),
    "a profile cannot move into never_married while the switch is shut",
    refusedStatus.error?.message ?? "the write SUCCEEDED",
  );

  const { data: stillDivorced } = await db
    .from("profiles")
    .select("relationship_status")
    .eq("id", ids.divorcedMan)
    .maybeSingle();
  ok(
    stillDivorced?.relationship_status === "divorced",
    "...and the refused write left the chapter alone",
    String(stillDivorced?.relationship_status),
  );

  const switchOff = await rpcJson(tokens.notAsked, "expanded_eligibility_active");
  ok(
    switchOff.status === 200 && switchOff.body === false,
    "a member can read that the expansion is off",
    `${switchOff.status} ${JSON.stringify(switchOff.body)}`,
  );

  // -------------------------------------------------------------------------
  section("2. The SQL rule and the clients' copy agree, over every combination");
  // -------------------------------------------------------------------------
  //
  // 450 calls: 4 chapters plus null, x 3 openness values, squared, x 2 switch
  // positions. Graded one way only -- SQL is the authority and TypeScript is
  // the copy under test.

  /*
   * ❗ THE REFUSALS ARE ASSERTED COLD, BEFORE THE LOOP, AND AGAIN AFTER IT.
   *
   * Not belt and braces -- the warm one is what found a real defect, and the
   * cold one is what proves the fix.
   *
   * `relationship_statuses_may_meet` was declared `immutable`, which it is, and
   * revoked from `authenticated`, which the ACL confirmed. A member's COLD call
   * was refused 403/42501. After the service role -- which legitimately has
   * EXECUTE -- had called the same statement a dozen times on PostgREST's
   * pooled connection, the same member's call answered 200. The planner had
   * constant-folded the immutable call into the cached plan, so there was no
   * function call left for a privilege check to attach to.
   *
   * The function is now `stable`, which forbids the folding. Running the
   * refusal only once, before the loop, would have passed on the broken
   * version too.
   */
  /*
   * The three functions a member must not reach. Their arguments live here
   * because the refusal is asserted twice -- see the note above -- and two
   * copies of an argument list is how one of them ends up calling something
   * slightly different from the other.
   */
  const FORBIDDEN = {
    relationship_statuses_may_meet: {
      a_status: "divorced",
      a_open_to_never_married: true,
      b_status: "never_married",
      b_open_to_never_married: null,
      expansion_active: true,
    },
    presentable_relationship_status: {
      status: "never_married",
      client_renders_expanded: true,
    },
    accounts_relationship_eligible: { a: ids.opened, b: ids.nmMan },
  };

  for (const [fn, args] of Object.entries(FORBIDDEN)) {
    const cold = await rpcJson(tokens.notAsked, fn, args);
    ok(
      cold.status >= 400,
      `cold: a member cannot call ${fn}`,
      `status ${cold.status} ${JSON.stringify(cold.body)}`,
    );
  }

  const CHAPTERS = ["divorced", "separated", "widowed", "never_married", null];
  const OPENNESS = [true, false, null];

  let compared = 0;
  let disagreements = 0;
  const firstDisagreement = [];

  for (const aChapter of CHAPTERS) {
    for (const aOpen of OPENNESS) {
      for (const bChapter of CHAPTERS) {
        for (const bOpen of OPENNESS) {
          for (const active of [true, false]) {
            const sql = await rpcService("relationship_statuses_may_meet", {
              a_status: aChapter,
              a_open_to_never_married: aOpen,
              b_status: bChapter,
              b_open_to_never_married: bOpen,
              expansion_active: active,
            });
            const mine = chaptersMayMeet(
              { chapter: aChapter, openToNeverMarried: aOpen },
              { chapter: bChapter, openToNeverMarried: bOpen },
              active,
            );
            compared += 1;
            if (sql.body !== mine) {
              disagreements += 1;
              if (firstDisagreement.length < 3) {
                firstDisagreement.push(
                  `${aChapter}/${aOpen} vs ${bChapter}/${bOpen} active=${active}: sql=${JSON.stringify(sql.body)} ts=${mine}`,
                );
              }
            }
          }
        }
      }
    }
  }

  /*
   * 5 chapters (the four values plus null) x 3 openness values = 15 per side;
   * 15 x 15 = 225 pairs; x 2 switch positions = 450. Asserted rather than
   * printed, because a loop that silently stopped early would otherwise report
   * "no disagreements" from a handful of comparisons.
   */
  ok(compared === 450, `every combination was asked (${compared})`, String(compared));
  ok(
    disagreements === 0,
    "❗ packages/eligibility answers exactly what Postgres answers",
    firstDisagreement.join(" | "),
  );

  // The same three, now that the service role has planned every one of them on
  // PostgREST's pooled connection. This is the assertion that bit.
  for (const [fn, args] of Object.entries(FORBIDDEN)) {
    const warm = await rpcJson(tokens.notAsked, fn, args);
    ok(
      warm.status >= 400,
      `❗ warm: a member still cannot call ${fn} after the service role has`,
      `status ${warm.status} ${JSON.stringify(warm.body)}`,
    );
  }

  // -------------------------------------------------------------------------
  section("3. ❗ Nobody who was already here is affected");
  // -------------------------------------------------------------------------

  /*
   * ❗ THE ASSERTION STEP 2 OF THE ROLLOUT RESTS ON, and it was missing until
   * `npm run eligibility:local:mutations` said so.
   *
   * Applying the migrations to production leaves the switch SHUT. The claim
   * that doing so "changes nothing for anybody" is a claim about this exact
   * state, and the fingerprints below cannot make it: they compare one
   * configuration with another, so a rule that emptied every deck while the
   * switch was shut would produce the same hash twice and pass.
   *
   * Reinstating that defect is the third mutation, and before this assertion
   * existed the probe failed it only by noticing the deck CHANGED when the
   * switch opened -- which is the opposite of the point.
   */
  const shutDeck = await deckFor(tokens.notAsked);
  ok(
    (shutDeck.keys ?? []).includes("divorcedMan") &&
      (shutDeck.keys ?? []).includes("widowedMan"),
    "with the expansion SHUT, the established population is still in the deck",
    JSON.stringify(shutDeck.keys),
  );

  const before = await deckFingerprint();
  note(`fingerprint, switch shut, never-married fixtures present: ${before}`);

  await setSwitch(true);
  const afterOn = await deckFingerprint();
  ok(
    afterOn === before,
    "turning the expansion ON changes nobody's deck who did not ask for it",
    `${before} -> ${afterOn}`,
  );

  await setOpenness("notAsked", false);
  const afterDeclining = await deckFingerprint();
  ok(
    afterDeclining === before,
    "...and answering 'no' explicitly is the same deck as never being asked",
    `${before} -> ${afterDeclining}`,
  );
  await setOpenness("notAsked", null);

  const establishedDeck = await deckFor(tokens.notAsked);
  ok(
    establishedDeck.keys?.includes("divorcedMan") &&
      establishedDeck.keys?.includes("widowedMan"),
    "the established population is still in the deck",
    JSON.stringify(establishedDeck.keys),
  );

  // -------------------------------------------------------------------------
  section("4. A never-married member is invisible to anybody who has not chosen it");
  // -------------------------------------------------------------------------

  for (const viewer of ["notAsked", "declined"]) {
    const deck = await deckFor(tokens[viewer]);
    const found = (deck.keys ?? []).filter((k) => k.startsWith("nm"));
    ok(
      found.length === 0,
      `${viewer}: no never-married member in the deck`,
      JSON.stringify(deck.keys),
    );

    const profile = await profileFor(tokens[viewer], "nmMan");
    ok(!profile.row, `${viewer}: cannot open a never-married profile directly`);

    const avail = await availabilityFor(tokens[viewer]);
    ok(
      avail.row !== null && avail.row.in_city >= 1,
      `${viewer}: the counts still describe the established population`,
      JSON.stringify(avail.row),
    );
  }

  // -------------------------------------------------------------------------
  section("5. ...and visible to a member who did choose it");
  // -------------------------------------------------------------------------

  const openedDeck = await deckFor(tokens.opened);
  ok(
    (openedDeck.keys ?? []).includes("nmMan"),
    "opened: a never-married member is in the deck",
    JSON.stringify(openedDeck.keys),
  );
  const nmCard = (openedDeck.rows ?? []).find((row) => row.id === ids.nmMan);
  ok(
    nmCard?.relationship_status === "never_married",
    "...and the card says so, because the client declared it can render it",
    JSON.stringify(nmCard?.relationship_status),
  );

  const openedProfile = await profileFor(tokens.opened, "nmMan");
  ok(
    openedProfile.row?.relationship_status === "never_married",
    "opened: can open the profile, chapter and all",
    `${openedProfile.status} ${JSON.stringify(openedProfile.row?.relationship_status)}`,
  );

  // -------------------------------------------------------------------------
  section("6. ❗ Two never-married members are never introduced");
  // -------------------------------------------------------------------------
  //
  // nmMan and nmWoman are gender-compatible and in the same city, so nothing
  // else in the clause is doing this work.

  const nmManDeck = await deckFor(tokens.nmMan);
  ok(
    !(nmManDeck.keys ?? []).includes("nmWoman"),
    "nmMan's deck does not contain nmWoman",
    JSON.stringify(nmManDeck.keys),
  );
  const nmWomanDeck = await deckFor(tokens.nmWoman);
  ok(
    !(nmWomanDeck.keys ?? []).includes("nmMan"),
    "...and the refusal is symmetric",
    JSON.stringify(nmWomanDeck.keys),
  );
  ok(
    (nmManDeck.keys ?? []).includes("opened"),
    "nmMan does meet the member who opted in",
    JSON.stringify(nmManDeck.keys),
  );
  ok(
    !(nmManDeck.keys ?? []).includes("notAsked") &&
      !(nmManDeck.keys ?? []).includes("declined"),
    "...and nobody who did not",
    JSON.stringify(nmManDeck.keys),
  );

  const nmToNm = await profileFor(tokens.nmMan, "nmWoman");
  ok(!nmToNm.row, "nor can one open the other's profile");

  const nmInterest = await rpcJson(tokens.nmMan, "express_interest", {
    target_id: ids.nmWoman,
    decision: "interested",
  });
  ok(
    nmInterest.status >= 400,
    "...nor express interest in them",
    `${nmInterest.status} ${JSON.stringify(nmInterest.body)}`,
  );

  const opennessRefused = await db
    .from("profiles")
    .update({ open_to_never_married: true })
    .eq("id", ids.nmMan);
  ok(
    Boolean(opennessRefused.error),
    "a never-married member cannot even store 'open to never-married'",
    opennessRefused.error?.message ?? "the write SUCCEEDED",
  );

  // -------------------------------------------------------------------------
  section("7. ❗ The client-capability guard, both ways round");
  // -------------------------------------------------------------------------
  //
  // This is the assertion that proves the mechanism exists. If PostgREST did
  // not expose the header, both calls would answer the same and the feature
  // would be dead for every client including the website.

  const withHeader = await rpcJson(tokens.opened, "client_supports", {
    capability: EXPANDED_STATUSES_CAPABILITY,
  });
  const withoutHeader = await rpcJson(
    tokens.opened,
    "client_supports",
    { capability: EXPANDED_STATUSES_CAPABILITY },
    false,
  );
  ok(
    withHeader.body === true,
    "a declared capability is read from the request header",
    JSON.stringify(withHeader.body),
  );
  ok(
    withoutHeader.body === false,
    "...and its absence is read as absent, not as present",
    JSON.stringify(withoutHeader.body),
  );
  ok(
    withHeader.body !== withoutHeader.body,
    "❗ the two differ, so the header is genuinely what decides",
  );

  const nearMiss = await asMember(
    tokens.opened,
    "/rest/v1/rpc/client_supports",
    {
      method: "POST",
      body: JSON.stringify({ capability: EXPANDED_STATUSES_CAPABILITY }),
      headers: { [CAPABILITY_HEADER]: "no-expanded-statuses,something-else" },
    },
    false,
  ).then((r) => r.json());
  ok(
    nearMiss === false,
    "a capability name that merely CONTAINS the string does not count",
    JSON.stringify(nearMiss),
  );

  const oldDeck = await deckFor(tokens.opened, {}, false);
  ok(
    !(oldDeck.keys ?? []).includes("nmMan"),
    "an undeclared client is offered no never-married member, even opted in",
    JSON.stringify(oldDeck.keys),
  );
  ok(
    (oldDeck.keys ?? []).includes("divorcedMan"),
    "...and still gets exactly the deck it got yesterday",
    JSON.stringify(oldDeck.keys),
  );

  const oldAvail = await availabilityFor(tokens.opened, {}, false);
  const newAvail = await availabilityFor(tokens.opened, {}, true);
  ok(
    oldAvail.row?.in_city < newAvail.row?.in_city,
    "...and the counts agree with the deck it was given, not with somebody else's",
    `${JSON.stringify(oldAvail.row)} vs ${JSON.stringify(newAvail.row)}`,
  );

  const oldProfile = await profileFor(tokens.opened, "nmMan", false);
  ok(
    Boolean(oldProfile.row),
    "an undeclared client can still OPEN a never-married profile it holds an id for",
    `${oldProfile.status}`,
  );
  ok(
    oldProfile.row?.relationship_status === null,
    "❗ ...and is handed NULL for the chapter, which every installed build renders",
    JSON.stringify(oldProfile.row?.relationship_status),
  );
  ok(
    oldProfile.row?.first_name === "Nikhil",
    "...with the rest of the card intact",
    JSON.stringify(oldProfile.row?.first_name),
  );

  // -------------------------------------------------------------------------
  section("8. Interests, connections and the counts");
  // -------------------------------------------------------------------------

  const ineligibleInterest = await rpcJson(tokens.declined, "express_interest", {
    target_id: ids.nmMan,
    decision: "interested",
  });
  ok(
    ineligibleInterest.status >= 400,
    "a member who declined cannot express interest in a never-married member",
    `${ineligibleInterest.status} ${JSON.stringify(ineligibleInterest.body)}`,
  );

  const reverseInterest = await rpcJson(tokens.nmMan, "express_interest", {
    target_id: ids.declined,
    decision: "interested",
  });
  ok(
    reverseInterest.status >= 400,
    "...and the never-married member cannot express interest in them either",
    `${reverseInterest.status} ${JSON.stringify(reverseInterest.body)}`,
  );

  const { error: rawInterest } = await db
    .from("member_interests")
    .insert({ from_id: ids.nmMan2, to_id: ids.declined, kind: "interested" });
  ok(
    Boolean(rawInterest),
    "the trigger refuses an ineligible interest written around express_interest",
    rawInterest?.message ?? "the INSERT SUCCEEDED",
  );

  const { error: rawConnection } = await db.from("connections").insert({
    member_a: ids.declined < ids.nmMan2 ? ids.declined : ids.nmMan2,
    member_b: ids.declined < ids.nmMan2 ? ids.nmMan2 : ids.declined,
  });
  ok(
    Boolean(rawConnection),
    "...and the connections trigger refuses an ineligible pair outright",
    rawConnection?.message ?? "the INSERT SUCCEEDED",
  );

  // An interest the recipient can no longer see.
  const pendingBefore = await rpcJson(tokens.opened, "interests_received_count");
  await db
    .from("member_interests")
    .insert({ from_id: ids.nmMan2, to_id: ids.opened, kind: "interested" });
  const pendingWithNm = await rpcJson(tokens.opened, "interests_received_count");
  ok(
    pendingWithNm.body === pendingBefore.body + 1,
    "an eligible never-married admirer is counted",
    `${pendingBefore.body} -> ${pendingWithNm.body}`,
  );

  await setOpenness("opened", false);
  const pendingAfterClosing = await rpcJson(tokens.opened, "interests_received_count");
  ok(
    pendingAfterClosing.body === pendingBefore.body,
    "...and stops being counted the moment the member closes the door",
    `${pendingWithNm.body} -> ${pendingAfterClosing.body}`,
  );

  // -------------------------------------------------------------------------
  section("9. ❗ A connection that exists is never un-made by a preference");
  // -------------------------------------------------------------------------
  //
  // `opened` has just withdrawn their openness, and they are in a live
  // conversation with `nmPartner`. Requirement 9 in four places.

  const conversations = await rpcJson(tokens.opened, "my_conversations");
  const rows = Array.isArray(conversations.body) ? conversations.body : [];
  const theirs = rows.find((row) => row.connection_id === connectionId);
  ok(
    Boolean(theirs),
    "the conversation is still in the inbox after withdrawing",
    `${rows.length} conversation(s): ${JSON.stringify(rows.map((r) => r.connection_id?.slice(0, 8)))}`,
  );

  const partnerProfile = await profileFor(tokens.opened, "nmPartner");
  ok(
    Boolean(partnerProfile.row),
    "...their profile still opens",
    `${partnerProfile.status}`,
  );
  ok(
    partnerProfile.row?.relationship_status === "never_married",
    "...with their chapter still shown, because this client can render it",
    JSON.stringify(partnerProfile.row?.relationship_status),
  );

  const sendAfter = await asMember(tokens.opened, "/rest/v1/messages", {
    method: "POST",
    body: JSON.stringify({
      connection_id: connectionId,
      sender_id: ids.opened,
      body: "Still here.",
    }),
  });
  ok(
    sendAfter.status < 400,
    "...a message still sends",
    `status ${sendAfter.status} ${await sendAfter.text()}`,
  );

  const partnerPhoto = await downloadAs(tokens.opened, photoPathOf("nmPartner"));
  ok(
    partnerPhoto === 200,
    "...and their photograph is still readable",
    `status ${partnerPhoto}`,
  );

  const strangerPhoto = await downloadAs(tokens.opened, photoPathOf("nmMan"));
  ok(
    strangerPhoto !== 200,
    "while a never-married STRANGER's photograph is now refused",
    `status ${strangerPhoto}`,
  );
  const strangerSign = await signAs(tokens.opened, photoPathOf("nmMan"));
  ok(
    strangerSign.status >= 400 || strangerSign.signed === null,
    "...and no new signature can be minted for it",
    `status ${strangerSign.status}`,
  );

  await setOpenness("opened", true);

  // -------------------------------------------------------------------------
  section("10. Photographs follow the rule, in both directions");
  // -------------------------------------------------------------------------

  const openedSeesNm = await downloadAs(tokens.opened, photoPathOf("nmMan"));
  ok(openedSeesNm === 200, "an opted-in member can read the bytes", `status ${openedSeesNm}`);

  const declinedSeesNm = await downloadAs(tokens.declined, photoPathOf("nmMan"));
  ok(declinedSeesNm !== 200, "a member who declined cannot", `status ${declinedSeesNm}`);

  const nmSeesDeclined = await downloadAs(tokens.nmMan, photoPathOf("declined"));
  ok(nmSeesDeclined !== 200, "...and the refusal runs the other way too", `status ${nmSeesDeclined}`);

  const nmSeesNm = await downloadAs(tokens.nmMan, photoPathOf("nmWoman"));
  ok(nmSeesNm !== 200, "one never-married member cannot read another's", `status ${nmSeesNm}`);

  const ownPhoto = await downloadAs(tokens.nmMan, photoPathOf("nmMan"));
  ok(ownPhoto === 200, "...and everybody can still read their own", `status ${ownPhoto}`);

  const photosRpc = await rpcJson(tokens.declined, "member_photos", {
    member_id: ids.nmMan,
  });
  ok(
    Array.isArray(photosRpc.body) && photosRpc.body.length === 0,
    "member_photos returns nothing for an ineligible member",
    JSON.stringify(photosRpc.body),
  );

  // -------------------------------------------------------------------------
  section("11. Every other rule still bites, with the new population present");
  // -------------------------------------------------------------------------

  const deck = await deckFor(tokens.opened);
  const keys = deck.keys ?? [];

  ok(!keys.includes("blockedNm"), "a blocked never-married member is absent", JSON.stringify(keys));
  ok(!keys.includes("suspendedNm"), "a suspended one is absent");
  ok(!keys.includes("passedNm"), "one already passed over is absent");
  ok(!keys.includes("unfinishedNm"), "one who has not finished onboarding is absent");
  ok(!keys.includes("demoNm"), "a demonstration account is absent");
  ok(!keys.includes("nmWoman"), "a gender-incompatible one is absent");
  ok(keys.includes("farNm"), "one in another state IS present at reach country");

  await db.from("profiles").update({ discovery_reach: "city" }).eq("id", ids.opened);
  const narrowed = await deckFor(tokens.opened);
  ok(
    !(narrowed.keys ?? []).includes("farNm"),
    "...and absent once the reach is narrowed to the city",
    JSON.stringify(narrowed.keys),
  );
  ok(
    (narrowed.keys ?? []).includes("nmMan"),
    "...while the ones in the city remain",
    JSON.stringify(narrowed.keys),
  );
  await db.from("profiles").update({ discovery_reach: "country" }).eq("id", ids.opened);

  const demoDeck = await deckFor(tokens.demoViewer);
  ok(
    (demoDeck.keys ?? []).includes("demoNm") && !(demoDeck.keys ?? []).includes("nmMan"),
    "a demonstration viewer meets only demonstration accounts",
    JSON.stringify(demoDeck.keys),
  );

  const filtered = await deckFor(tokens.opened, { relationship_statuses: ["never_married"] });
  ok(
    (filtered.keys ?? []).every((k) => k.startsWith("nm") || k === "farNm"),
    "the chapter filter still filters, and now has a fourth value",
    JSON.stringify(filtered.keys),
  );
  const filteredOut = await deckFor(tokens.opened, { relationship_statuses: ["divorced"] });
  ok(
    !(filteredOut.keys ?? []).some((k) => k.startsWith("nm")),
    "...and filtering to divorced excludes them",
    JSON.stringify(filteredOut.keys),
  );

  // -------------------------------------------------------------------------
  section("12. The acknowledgement cannot be skipped");
  // -------------------------------------------------------------------------

  const { error: noAck } = await db
    .from("profiles")
    .update({
      relationship_status: "never_married",
      expanded_eligibility_acknowledged_at: null,
    })
    .eq("id", ids.widowedMan);
  ok(
    Boolean(noAck),
    "never_married without the confirmation is refused by the database",
    noAck?.message ?? "the write SUCCEEDED",
  );

  const selfAck = await asMember(tokens.widowedMan, `/rest/v1/profiles?id=eq.${ids.widowedMan}`, {
    method: "PATCH",
    body: JSON.stringify({ relationship_status: "never_married" }),
  });
  const selfAckBody = await selfAck.text();
  ok(
    selfAck.status >= 400,
    "...including through a direct PATCH as the member",
    `status ${selfAck.status}`,
  );
  /*
   * ❗ Which rule refused matters. This member has finished onboarding, so the
   * backward-compatibility rule would refuse them too -- and an assertion that
   * only checked "4xx" would go green with the acknowledgement constraint
   * deleted. Section 16 asserts the onboarding rule on its own terms; this one
   * has to name the constraint.
   */
  ok(
    /only be chosen during onboarding/.test(selfAckBody),
    "...and section 16 owns that refusal, which is the onboarding rule",
    selfAckBody.slice(0, 180),
  );

  const { error: withAck } = await db
    .from("profiles")
    .update({
      relationship_status: "never_married",
      expanded_eligibility_acknowledged_at: new Date().toISOString(),
      open_to_never_married: false,
    })
    .eq("id", ids.widowedMan);
  ok(!withAck, "...and accepted with it", withAck?.message);
  await db
    .from("profiles")
    .update({ relationship_status: "widowed" })
    .eq("id", ids.widowedMan);

  // -------------------------------------------------------------------------
  section("13. The kill switch");
  // -------------------------------------------------------------------------

  await setSwitch(false);

  const afterKill = await deckFor(tokens.opened);
  ok(
    !(afterKill.keys ?? []).some((k) => k.startsWith("nm") || k === "farNm"),
    "shutting the switch removes every never-married member from the deck",
    JSON.stringify(afterKill.keys),
  );
  ok(
    (afterKill.keys ?? []).includes("divorcedMan"),
    "...and nobody else",
    JSON.stringify(afterKill.keys),
  );

  const killedProfile = await profileFor(tokens.opened, "nmMan");
  ok(!killedProfile.row, "...and their profile stops opening");

  const killedConversations = await rpcJson(tokens.opened, "my_conversations");
  const stillThere = (Array.isArray(killedConversations.body) ? killedConversations.body : []).find(
    (row) => row.connection_id === connectionId,
  );
  ok(
    Boolean(stillThere),
    "❗ but the existing conversation survives the kill switch",
    JSON.stringify(killedConversations.body?.length),
  );

  const killedFingerprint = await deckFingerprint();
  ok(
    killedFingerprint === before,
    "...and the established population's decks are exactly where they started",
    `${before} -> ${killedFingerprint}`,
  );

  await setSwitch(true);

  // -------------------------------------------------------------------------
  section("14. Nothing here is behind a paywall, and anon reaches none of it");
  // -------------------------------------------------------------------------
  //
  // Every viewer in this probe is a free member -- no subscription row was ever
  // written -- so §5's pass is itself the entitlement assertion. This states it
  // rather than leaving it implied.

  const { count: subs } = await db
    .from("subscriptions")
    .select("*", { count: "exact", head: true })
    .in("profile_id", Object.values(ids));
  ok(subs === 0, "no fixture has a subscription of any kind", `count ${subs}`);

  const anonActive = await fetch(`${URL_BASE}/rest/v1/rpc/expanded_eligibility_active`, {
    method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json" },
    body: "{}",
  });
  ok(anonActive.status >= 400, "anon cannot read the switch", `status ${anonActive.status}`);

  const anonEligible = await fetch(`${URL_BASE}/rest/v1/rpc/relationship_eligible_for_me`, {
    method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json" },
    body: JSON.stringify({ other: ids.nmMan }),
  });
  ok(anonEligible.status >= 400, "...nor ask about anybody's eligibility", `status ${anonEligible.status}`);

  const anonSupports = await fetch(`${URL_BASE}/rest/v1/rpc/client_supports`, {
    method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json" },
    body: JSON.stringify({ capability: EXPANDED_STATUSES_CAPABILITY }),
  });
  ok(anonSupports.status >= 400, "...nor declare a capability", `status ${anonSupports.status}`);

  // -------------------------------------------------------------------------
  section("15. The new columns do not make an account undeletable");
  // -------------------------------------------------------------------------

  const { error: delErr } = await db.auth.admin.deleteUser(ids.nmMan2);
  ok(!delErr, "a never-married account deletes cleanly", delErr?.message);
  const { data: gone } = await db
    .from("profiles")
    .select("id")
    .eq("id", ids.nmMan2)
    .maybeSingle();
  ok(!gone, "...leaving no profile row behind");
  delete ids.nmMan2;

  // -------------------------------------------------------------------------
  section("16. ❗ The legacy own-profile read, which no card producer can reach");
  // -------------------------------------------------------------------------
  //
  // The one surface the client-capability guard cannot protect: both apps read
  // their OWN row straight from `profiles`. The fix is therefore not a filter
  // but a rule about what may ever be stored -- so this section proves the rule,
  // against real rows, through the request a v0.1.7 bundle actually sends.

  const columnsNow = fs.readFileSync(
    path.join(ROOT, "apps/mobile/src/features/auth/SessionProvider.tsx"),
    "utf8",
  );
  ok(
    columnsNow.includes(LEGACY_PROFILE_COLUMNS.replace(/" \+\n\s*"/g, "")),
    "the legacy select list is still the list this client sends",
    "if this fails, the probe is exercising a request shape nobody sends",
  );

  ok(
    legacyWouldCrashOn("never_married"),
    "❗ control: a v0.1.7 bundle CRASHES on never_married",
    "the reproduction has drifted, so nothing below means anything",
  );
  ok(
    !legacyWouldCrashOn("divorced") && !legacyWouldCrashOn(null),
    "...and does not crash on anything it was built to render",
  );

  // The fix. A finished member cannot enter the chapter, even with a valid
  // acknowledgement, even calling the REST API by hand.
  const completedPatch = await patchOwnChapter(tokens.declined, ids.declined, {
    relationship_status: "never_married",
    expanded_eligibility_acknowledged_at: new Date().toISOString(),
    open_to_never_married: false,
  });
  ok(
    completedPatch.status >= 400,
    "❗ a member who has finished onboarding cannot enter the chapter",
    `status ${completedPatch.status} ${completedPatch.body.slice(0, 160)}`,
  );
  ok(
    /only be chosen during onboarding/.test(completedPatch.body),
    "...and is refused by the onboarding rule, not by a missing acknowledgement",
    completedPatch.body.slice(0, 200),
  );

  // Without the capability header too -- a legacy client sends none, and the
  // refusal must not depend on one.
  const legacyPatch = await patchOwnChapter(
    tokens.notAsked,
    ids.notAsked,
    {
      relationship_status: "never_married",
      expanded_eligibility_acknowledged_at: new Date().toISOString(),
      open_to_never_married: false,
    },
    false,
  );
  ok(
    legacyPatch.status >= 400,
    "...and the refusal does not depend on the capability header",
    `status ${legacyPatch.status}`,
  );

  // And the state it protects: every established member's own read is a value
  // a v0.1.7 bundle can render.
  for (const key of ["notAsked", "opened", "declined", "divorcedMan", "widowedMan"]) {
    const own = await legacyOwnProfileRead(tokens[key], ids[key]);
    ok(
      own.status === 200 && own.row !== null,
      `${key}: the legacy own-profile read still succeeds`,
      `status ${own.status}`,
    );
    ok(
      !legacyWouldCrashOn(own.row?.relationship_status ?? null),
      `${key}: ...and a v0.1.7 bundle renders what it returned`,
      JSON.stringify(own.row?.relationship_status),
    );
  }

  /*
   * ❗ The residual, asserted rather than assumed.
   *
   * A profile that entered the chapter DURING onboarding does hold the value,
   * and its own read hands it back -- so a member in that position who opens a
   * pre-0.1.8 build still meets the crash on that one screen. The bound is what
   * matters and is measured here: it is reachable only for an account that had
   * not finished onboarding, which is an account with no connections,
   * conversations or history, and the web acknowledgement tells them to update
   * the app before they choose. `docs/23-expanded-eligibility.md` carries it.
   */
  const nmOwn = await legacyOwnProfileRead(tokens.nmMan, ids.nmMan);
  ok(
    nmOwn.row?.relationship_status === "never_married",
    "a never-married member's own read does return the value",
    JSON.stringify(nmOwn.row?.relationship_status),
  );
  ok(
    legacyWouldCrashOn(nmOwn.row?.relationship_status),
    "❗ ...so the residual window is real, bounded to accounts that onboarded into it",
  );
  ok(
    nmOwn.row?.onboarding_stage === "onboarding_completed",
    "...and that member is otherwise a normal, usable account",
    JSON.stringify(nmOwn.row?.onboarding_stage),
  );

  // Entering the chapter mid-onboarding still works, which is the path the
  // rule must not block.
  await db
    .from("profiles")
    .update({ onboarding_stage: "onboarding_started", relationship_status: "divorced" })
    .eq("id", ids.widowedMan);
  const midOnboarding = await patchOwnChapter(tokens.widowedMan, ids.widowedMan, {
    relationship_status: "never_married",
    expanded_eligibility_acknowledged_at: new Date().toISOString(),
    open_to_never_married: false,
  });
  ok(
    midOnboarding.status < 400,
    "a member still being onboarded CAN enter the chapter",
    `status ${midOnboarding.status} ${midOnboarding.body.slice(0, 160)}`,
  );
  /*
   * ❗ AND THE SINGLE-STATEMENT FINISH, which is why the guard reads
   * `old.onboarding_stage` and never `new`.
   *
   * A client may legitimately write the chapter and complete onboarding in one
   * PATCH -- the web's `saveRelationshipStatus` already writes both columns
   * together, and `onboarding_stage` is member-writable. A guard testing `new`
   * would refuse an applicant their own last step while refusing nobody it was
   * meant to refuse, and this assertion is the only thing that tells the two
   * mistakes apart. It was added because
   * `npm run eligibility:local:mutations` reported the `new`-vs-`old` mutation
   * as UNCAUGHT: the earlier version of this section patched the chapter alone,
   * which the mutated guard allows too.
   */
  await db
    .from("profiles")
    .update({ onboarding_stage: "onboarding_started", relationship_status: "divorced" })
    .eq("id", ids.widowedMan);
  const finishInOne = await patchOwnChapter(tokens.widowedMan, ids.widowedMan, {
    relationship_status: "never_married",
    expanded_eligibility_acknowledged_at: new Date().toISOString(),
    open_to_never_married: false,
    onboarding_stage: "onboarding_completed",
  });
  ok(
    finishInOne.status < 400,
    "...and may enter it in the same statement that completes onboarding",
    `status ${finishInOne.status} ${finishInOne.body.slice(0, 180)}`,
  );

  await db
    .from("profiles")
    .update({
      relationship_status: "widowed",
      onboarding_stage: "onboarding_completed",
      expanded_eligibility_acknowledged_at: null,
    })
    .eq("id", ids.widowedMan);

  // A member already in the chapter stays fully editable -- the guard tests the
  // transition, not the state.
  const nmEdit = await patchOwnChapter(tokens.nmMan, ids.nmMan, { first_name: "Nikhil" });
  ok(nmEdit.status < 400, "a never-married member can still edit their own profile",
    `status ${nmEdit.status} ${nmEdit.body.slice(0, 120)}`);
  const nmLeaves = await patchOwnChapter(tokens.nmWoman, ids.nmWoman, {
    relationship_status: "divorced",
  });
  ok(nmLeaves.status < 400, "...and can still change away from it",
    `status ${nmLeaves.status} ${nmLeaves.body.slice(0, 120)}`);
  await db
    .from("profiles")
    .update({ relationship_status: "never_married" })
    .eq("id", ids.nmWoman);

  // -------------------------------------------------------------------------
  section("17. Every chapter a legacy client can be handed, rendered by a legacy client");
  // -------------------------------------------------------------------------
  //
  // Requirement 5 as a sweep rather than a list of spot checks. Every surface a
  // pre-0.1.8 build reads is called WITHOUT the capability header, every
  // `relationship_status` that comes back is collected, and each one is put
  // through the v0.1.7 renderer. The claim is the strongest available: nothing
  // any legacy surface can hand such a build is unrenderable by it.

  const seen = new Set();
  const record = (value) => seen.add(value === undefined ? null : value);

  const legacyDeck = await deckFor(tokens.opened, {}, false);
  for (const row of legacyDeck.rows ?? []) record(row.relationship_status);
  ok(legacyDeck.status === 200, "legacy discovery answers", `status ${legacyDeck.status}`);

  const legacyConnected = await profileFor(tokens.opened, "nmPartner", false);
  record(legacyConnected.row?.relationship_status);
  ok(
    Boolean(legacyConnected.row),
    "legacy member_profile answers for a connected never-married member",
  );

  const legacyConversations = await rpcJson(tokens.opened, "my_conversations", {}, false);
  const conversationRows = Array.isArray(legacyConversations.body)
    ? legacyConversations.body
    : [];
  for (const row of conversationRows) record(row.member?.relationship_status);
  ok(
    legacyConversations.status === 200,
    "legacy my_conversations answers",
    `status ${legacyConversations.status}`,
  );
  /*
   * ❗ The field is read, not guessed. `conversation_row.member` is a nested
   * `member_card`, so `row.member.relationship_status` is the path -- and a
   * typo there would record `undefined`, which this sweep treats as null, which
   * is a value that renders. The sweep would go green having inspected nothing.
   * So the row's own shape is asserted first.
   */
  const partnerRow = conversationRows.find(
    (row) => row.connection_id === connectionId,
  );
  ok(
    partnerRow !== undefined && "relationship_status" in (partnerRow.member ?? {}),
    "...and the conversation row carries a member card this sweep can read",
    JSON.stringify(Object.keys(partnerRow?.member ?? {})),
  );
  ok(
    partnerRow?.member?.relationship_status === null,
    "...whose never-married chapter arrives as NULL, which a v0.1.7 bundle renders",
    JSON.stringify(partnerRow?.member?.relationship_status),
  );

  for (const key of ["notAsked", "opened", "declined"]) {
    const own = await legacyOwnProfileRead(tokens[key], ids[key]);
    record(own.row?.relationship_status);
  }

  const values = [...seen];
  note(`chapters a legacy client was handed: ${JSON.stringify(values)}`);
  ok(values.length >= 2, "the sweep collected something to grade", JSON.stringify(values));
  const crashers = values.filter((v) => legacyWouldCrashOn(v));
  ok(
    crashers.length === 0,
    "❗ every chapter a legacy client was handed renders in a v0.1.7 bundle",
    JSON.stringify(crashers),
  );
  ok(
    !values.includes("never_married"),
    "...and never_married was not among them, on any surface",
    JSON.stringify(values),
  );

  // -------------------------------------------------------------------------
  await cleanup();

  console.log(`\n${pass} passed, ${fail} failed.`);
  if (failures.length) {
    console.log("\nFailures:");
    for (const f of failures) console.log(`  - ${f}`);
  }
  process.exit(fail === 0 ? 0 : 1);
}

main().catch(async (error) => {
  console.error(`\nprobe died: ${error.message}`);
  try {
    await cleanup();
  } catch {
    /* best effort */
  }
  process.exit(1);
});
