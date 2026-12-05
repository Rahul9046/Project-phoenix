/**
 * Does the stored discovery reach actually decide what a member is shown, and
 * does widening it recycle nobody and relax nothing?
 *
 * Run through `npm run reach:local`, which resolves the local stack and strips
 * the remote escape hatch from this process's environment. There is no override
 * and no way to point this at production: it creates accounts, writes
 * interests, blocks, suspends an account and deletes several.
 *
 * ---------------------------------------------------------------------------
 * What this is for
 * ---------------------------------------------------------------------------
 * `20261205100100_discovery_reach.sql` adds a preference that can only ever
 * REMOVE people from a member's deck. Two things therefore have to be true, and
 * neither is visible by reading the SQL:
 *
 *   1. The tiers are the tiers. Reach `city` must mean the member's own city
 *      and not "the first page of a nationwide query", which is what the
 *      ordering already produced and which would make the whole feature a
 *      no-op that reads as working.
 *
 *   2. ❗ Nothing is recycled. A member who was passed over must not reappear
 *      when the reach widens. `member_interests` holds a row per decision
 *      regardless of kind, and `discovery_candidates` must not inspect the kind
 *      -- but a single `and i.kind = 'interested'` added in a later edit would
 *      resurrect every passed profile the moment somebody looked further away,
 *      and no type, lint or build would notice.
 *
 * Everything else is a regression check. The eligibility clause MOVED in that
 * migration, from the body of `discover_members` into
 * `discovery_candidates`, and a clause that moves is a clause that can lose a
 * term on the way. Relationship eligibility, gender compatibility, blocks,
 * suspension, demonstration isolation and photograph privacy are all asserted
 * here for that reason, not because this feature touches them.
 */

import { createClient } from "@supabase/supabase-js";

import { isLocalTarget } from "./lib/probe-target.mjs";
// The clients' own rule, graded here against what the database actually
// returned. Imported rather than copied: a second implementation that agreed
// with this file and not with SQL would pass and prove nothing.
import { localityTier } from "../packages/discovery/src/index.ts";

const URL_BASE = process.env.SUPABASE_URL;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ANON = process.env.SUPABASE_ANON_KEY;

if (!URL_BASE || !SERVICE || !ANON) {
  console.error("Run `npm run reach:local`, which resolves the local stack for you.");
  process.exit(1);
}
if (!isLocalTarget(URL_BASE)) {
  console.error(`\nREFUSING: ${URL_BASE} is not a local Supabase stack.`);
  console.error("This probe creates accounts, writes decisions and blocks, suspends");
  console.error("an account and deletes several. There is deliberately no override.\n");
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
// Geography
// ---------------------------------------------------------------------------
//
// Real rows from the shipped city dataset rather than invented ones, because
// the tier is computed from `cities.state` and a fabricated city with a null
// state would quietly land every fixture in tier 2 and make the whole run
// agree with itself about nothing.

const cities = {};

async function resolveCities() {
  const { data, error } = await db
    .from("cities")
    .select("id, name, state")
    .in("name", ["Pune", "Nashik", "Bengaluru"])
    .eq("is_active", true);
  if (error) throw new Error(`cities: ${error.message}`);

  for (const row of data ?? []) cities[row.name] = row;

  for (const name of ["Pune", "Nashik", "Bengaluru"]) {
    if (!cities[name]) throw new Error(`city dataset is missing ${name}`);
  }
  if (cities.Pune.state !== cities.Nashik.state) {
    throw new Error("Pune and Nashik are expected to share a state");
  }
  if (cities.Pune.state === cities.Bengaluru.state) {
    throw new Error("Pune and Bengaluru are expected to be in different states");
  }
  note(
    `Pune + Nashik in ${cities.Pune.state}; Bengaluru in ${cities.Bengaluru.state}`,
  );
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------
//
// Everybody is 1988 and divorced so that age and relationship status are never
// the reason an assertion moves. `me` is a woman seeking men; every fixture
// expected to be visible is a man seeking women.

const PEOPLE = [
  { key: "me", first_name: "Oviya", gender: "woman", seeking: ["man"], city: "Pune" },

  // The three tiers.
  { key: "sameCity", first_name: "Pranav", gender: "man", seeking: ["woman"], city: "Pune" },
  { key: "sameState", first_name: "Nitin", gender: "man", seeking: ["woman"], city: "Nashik" },
  { key: "faraway", first_name: "Bhaskar", gender: "man", seeking: ["woman"], city: "Bengaluru" },
  { key: "faraway2", first_name: "Girish", gender: "man", seeking: ["woman"], city: "Bengaluru" },

  // Already decided. Must never come back, at any reach.
  { key: "passedNear", first_name: "Pramod", gender: "man", seeking: ["woman"], city: "Pune" },
  { key: "passedFar", first_name: "Farhan", gender: "man", seeking: ["woman"], city: "Bengaluru" },
  { key: "likedFar", first_name: "Lalit", gender: "man", seeking: ["woman"], city: "Bengaluru" },

  // Must never appear for reasons that have nothing to do with geography.
  { key: "blockedFar", first_name: "Bimal", gender: "man", seeking: ["woman"], city: "Bengaluru" },
  { key: "suspendedFar", first_name: "Suresh", gender: "man", seeking: ["woman"], city: "Bengaluru" },
  { key: "incompatible", first_name: "Ishita", gender: "woman", seeking: ["woman"], city: "Pune" },
  { key: "unfinished", first_name: "Umesh", gender: "man", seeking: ["woman"], city: "Pune", unfinished: true },

  // The other population, both sides of it.
  { key: "demoMe", first_name: "Devi", gender: "woman", seeking: ["man"], city: "Pune", demo: true },
  { key: "demoFar", first_name: "Dinesh", gender: "man", seeking: ["woman"], city: "Bengaluru", demo: true },

  // Restricts her photographs, to prove the deck still withholds them.
  { key: "shy", first_name: "Shanti", gender: "woman", seeking: ["man"], city: "Pune" },
];

const ids = {};
const tokens = {};
const byId = {};

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  "base64",
);

const emailFor = (key) => `reach-${key.toLowerCase()}@seed.local`;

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

async function rpcJson(token, fn, args = {}) {
  const r = await asMember(token, `/rest/v1/rpc/${fn}`, {
    method: "POST",
    body: JSON.stringify(args),
  });
  const body = await r.json().catch(() => null);
  return { status: r.status, body };
}

/**
 * Which tier a returned card actually belongs to, from the card's own city and
 * state rather than from the fixture's name.
 *
 * ❗ This probe is not alone on the stack. Other fixtures live here -- men in
 * Pune, a man in Bengaluru -- and they are legitimately eligible, so they enter
 * the deck and the counts. An earlier version of this file classified rows by
 * looking the id up in its own fixture table and defaulting anything unknown to
 * tier 2, which made `in_city agrees with the deck` fail at 2 vs 1 for a reason
 * that had nothing to do with the code under test. Deriving the tier from the
 * row makes every assertion below true of whatever else happens to be here,
 * which is the only way a probe on a shared stack can mean anything.
 *
 * It is also exactly what the clients do to label a card, so the rule gets
 * exercised here as well as unit-tested.
 */
const TIER_NUMBER = { city: 0, state: 1, elsewhere: 2 };

function tierOfRow(row) {
  const viewer = { city: cities.Pune.name, state: cities.Pune.state };
  return TIER_NUMBER[localityTier(viewer, { city: row.city, state: row.state })];
}

/** The deck, as a list of fixture keys in the order the database returned. */
async function deckFor(token, args = {}) {
  const { status, body } = await rpcJson(token, "discover_members", {
    max_results: 50,
    ...args,
  });
  if (status !== 200 || !Array.isArray(body)) {
    return { status, keys: null, rows: null };
  }
  return {
    status,
    keys: body.map((row) => byId[row.id] ?? `?${row.id.slice(0, 8)}`),
    rows: body,
  };
}

async function availabilityFor(token, args = {}) {
  const { status, body } = await rpcJson(token, "discovery_availability", args);
  const row = Array.isArray(body) ? body[0] : body;
  return { status, row: row ?? null };
}

async function setReach(key, reach) {
  const { error } = await db
    .from("profiles")
    .update({ discovery_reach: reach })
    .eq("id", ids[key]);
  if (error) throw new Error(`set reach ${reach}: ${error.message}`);
}

async function seed() {
  await resolveCities();

  for (const person of PEOPLE) {
    const email = emailFor(person.key);

    const { data: existing } = await db
      .from("profiles")
      .select("id")
      .eq("id", (await db.auth.admin.listUsers()).data.users.find((u) => u.email === email)?.id ?? "00000000-0000-0000-0000-000000000000")
      .maybeSingle();
    if (existing?.id) {
      await db.storage.from("profile-photos").remove([`${existing.id}/photo-0.png`]);
      await db.auth.admin.deleteUser(existing.id);
    }

    const { data, error } = await db.auth.admin.createUser({
      email,
      email_confirm: true,
    });
    if (error) throw new Error(`${email}: ${error.message}`);
    ids[person.key] = data.user.id;
    byId[data.user.id] = person.key;

    const { error: upErr } = await db
      .from("profiles")
      .update({
        first_name: person.first_name,
        gender: person.gender,
        seeking: person.seeking,
        date_of_birth: "1988-04-12",
        city_id: cities[person.city].id,
        relationship_status: "divorced",
        onboarding_stage: person.unfinished ? "phone_verified" : "onboarding_completed",
        ...(person.demo ? { account_kind: "demonstration" } : {}),
      })
      .eq("id", data.user.id);
    if (upErr) throw new Error(`${email} profile: ${upErr.message}`);

    tokens[person.key] = await tokenFor(email);

    const path = `${data.user.id}/photo-0.png`;
    const { error: stErr } = await db.storage
      .from("profile-photos")
      .upload(path, PIXEL, { contentType: "image/png", upsert: true });
    if (stErr) throw new Error(`${email} upload: ${stErr.message}`);
    const { error: rowErr } = await db
      .from("profile_photos")
      .insert({ profile_id: data.user.id, position: 0, storage_path: path });
    if (rowErr) throw new Error(`${email} photo row: ${rowErr.message}`);
  }

  // Approve every photograph, so this probe tests reach and not the queue.
  const { error: modErr } = await db
    .from("profile_photos")
    .update({
      moderation_state: "approved",
      moderated_at: new Date().toISOString(),
      moderated_by: ids.me,
    })
    .in("profile_id", Object.values(ids));
  if (modErr) throw new Error(`approve: ${modErr.message}`);

  // Decisions already taken by `me`: two passes and one interest.
  const { error: iErr } = await db.from("member_interests").insert([
    { from_id: ids.me, to_id: ids.passedNear, kind: "passed" },
    { from_id: ids.me, to_id: ids.passedFar, kind: "passed" },
    { from_id: ids.me, to_id: ids.likedFar, kind: "interested" },
  ]);
  if (iErr) throw new Error(`interests: ${iErr.message}`);

  const { error: bErr } = await db
    .from("member_blocks")
    .insert({ blocker_id: ids.me, blocked_id: ids.blockedFar });
  if (bErr) throw new Error(`block: ${bErr.message}`);

  const { error: sErr } = await db
    .from("profiles")
    .update({ suspended_at: new Date().toISOString() })
    .eq("id", ids.suspendedFar);
  if (sErr) throw new Error(`suspend: ${sErr.message}`);

  const { error: pvErr } = await db
    .from("profiles")
    .update({ photo_visibility: "connections_only" })
    .eq("id", ids.shy);
  if (pvErr) throw new Error(`photo visibility: ${pvErr.message}`);
}

async function cleanup() {
  for (const id of Object.values(ids)) {
    await db.storage.from("profile-photos").remove([`${id}/photo-0.png`]);
    await db.from("profile_photos").update({ moderated_by: null }).eq("moderated_by", id);
    await db.auth.admin.deleteUser(id);
  }
}

// ---------------------------------------------------------------------------

async function main() {
  section("0. Fixtures");
  await seed();
  ok(Object.keys(ids).length === PEOPLE.length, `${PEOPLE.length} accounts created`);

  // -------------------------------------------------------------------------
  section("1. The default is the behaviour the product already had");

  const { data: fresh } = await db
    .from("profiles")
    .select("discovery_reach")
    .eq("id", ids.me)
    .maybeSingle();
  ok(fresh?.discovery_reach === "country", "a new profile defaults to reach 'country'",
    `got ${fresh?.discovery_reach}`);

  const wide = await deckFor(tokens.me);
  ok(wide.status === 200, "the deck loads at the default reach", `status ${wide.status}`);
  ok(
    ["sameCity", "sameState", "faraway", "faraway2"].every((k) => wide.keys?.includes(k)),
    "all three tiers are present by default -- nobody was narrowed by this migration",
    JSON.stringify(wide.keys),
  );

  // -------------------------------------------------------------------------
  section("2. Nearest first, which is what makes widening cost nothing");

  const visibleTiers = (wide.rows ?? []).map(tierOfRow);
  ok(
    visibleTiers.every((t, i) => i === 0 || visibleTiers[i - 1] <= t),
    "own city, then own state, then further away -- the ordering is unchanged",
    JSON.stringify(visibleTiers),
  );
  ok(
    tierOfRow(wide.rows?.[0] ?? {}) === 0,
    "the first person offered is in the member's own city",
  );

  // -------------------------------------------------------------------------
  section("3. Everything that was already excluded still is");

  for (const [key, why] of [
    ["passedNear", "a profile passed over, in the member's own city"],
    ["passedFar", "a profile passed over, further away"],
    ["likedFar", "a profile already expressed interest in"],
    ["blockedFar", "a blocked profile"],
    ["suspendedFar", "a suspended profile"],
    ["incompatible", "a profile whose gender preferences do not match"],
    ["unfinished", "a profile that never finished onboarding"],
    ["demoFar", "a demonstration account, in a real member's deck"],
  ]) {
    ok(!wide.keys?.includes(key), `${why} is absent`);
  }
  ok(!wide.keys?.includes("me"), "the member is not introduced to themselves");

  // -------------------------------------------------------------------------
  section("4. Reach 'state' drops the far tier and keeps the rest");

  await setReach("me", "state");
  const stateOnly = await deckFor(tokens.me);
  ok(stateOnly.keys?.includes("sameCity"), "own city is still offered");
  ok(stateOnly.keys?.includes("sameState"), "elsewhere in own state is still offered");
  ok(!stateOnly.keys?.includes("faraway"), "a profile in another state is gone");
  ok(!stateOnly.keys?.includes("faraway2"), "...both of them");
  ok(
    (stateOnly.rows ?? []).every((r) => tierOfRow(r) <= 1),
    "no row from outside the member's own state survives at reach 'state'",
    JSON.stringify((stateOnly.rows ?? []).map((r) => `${r.city}/${r.state}`)),
  );

  // -------------------------------------------------------------------------
  section("5. Reach 'city' drops the state tier too");

  await setReach("me", "city");
  const cityOnly = await deckFor(tokens.me);
  ok(cityOnly.keys?.includes("sameCity"), "own city is offered");
  ok(!cityOnly.keys?.includes("sameState"), "elsewhere in own state is gone");
  ok(!cityOnly.keys?.includes("faraway"), "another state is gone");
  ok(
    (cityOnly.rows ?? []).every((r) => tierOfRow(r) === 0),
    "nothing outside the member's own city survives -- every row, not just the fixtures",
    JSON.stringify((cityOnly.rows ?? []).map((r) => `${r.city}/${r.state}`)),
  );

  // -------------------------------------------------------------------------
  section("6. ❗ Narrowing and widening recycles nobody");
  //
  // The assertion the feature lives or dies on. A pass is a decision, and
  // looking further away is not a reason to re-ask it.

  for (const reach of ["city", "state", "country"]) {
    await setReach("me", reach);
    const deck = await deckFor(tokens.me);
    ok(
      !deck.keys?.includes("passedNear") && !deck.keys?.includes("passedFar"),
      `at reach '${reach}', no passed profile reappears`,
      JSON.stringify(deck.keys),
    );
    ok(
      !deck.keys?.includes("likedFar"),
      `at reach '${reach}', a profile already decided on does not reappear`,
    );
  }

  await setReach("me", "country");
  const restored = await deckFor(tokens.me);
  ok(
    JSON.stringify(restored.keys) === JSON.stringify(wide.keys),
    "widening back to 'country' returns exactly the original deck, in the original order",
    `${JSON.stringify(restored.keys)} vs ${JSON.stringify(wide.keys)}`,
  );

  // -------------------------------------------------------------------------
  section("7. An explicitly chosen city overrides the reach");
  //
  // A member who picks cities by hand has stated their geography more precisely
  // than a reach can. Intersecting the two would hand them an empty deck for
  // asking a narrower question.

  await setReach("me", "city");
  const explicitFar = await deckFor(tokens.me, {
    city_ids: [cities.Bengaluru.id],
  });
  ok(
    explicitFar.keys?.includes("faraway"),
    "reach 'city' + an explicit far city returns the far city's members",
    JSON.stringify(explicitFar.keys),
  );
  ok(
    !explicitFar.keys?.includes("sameCity"),
    "...and only those: the explicit filter is honoured exactly, not widened",
  );
  ok(
    !explicitFar.keys?.includes("passedFar"),
    "...and an explicit filter still does not recycle a passed profile",
  );

  const explicitOwn = await deckFor(tokens.me, { city_ids: [cities.Pune.id] });
  ok(
    explicitOwn.keys?.includes("sameCity") && !explicitOwn.keys?.includes("sameState"),
    "an explicit own-city filter behaves the same as it did before this migration",
  );

  // -------------------------------------------------------------------------
  section("8. The counts tell the truth, and keep telling it when narrowed");

  await setReach("me", "country");
  const availWide = await availabilityFor(tokens.me);
  ok(availWide.status === 200, "discovery_availability answers an authenticated member");

  const deckCounts = (wide.rows ?? []).reduce(
    (acc, row) => {
      acc[tierOfRow(row)] += 1;
      return acc;
    },
    { 0: 0, 1: 0, 2: 0 },
  );
  ok(
    availWide.row?.in_city === deckCounts[0],
    `in_city agrees with the deck (${availWide.row?.in_city} vs ${deckCounts[0]})`,
  );
  ok(
    availWide.row?.in_state === deckCounts[1],
    `in_state agrees with the deck (${availWide.row?.in_state} vs ${deckCounts[1]})`,
  );
  ok(
    availWide.row?.elsewhere === deckCounts[2],
    `elsewhere agrees with the deck (${availWide.row?.elsewhere} vs ${deckCounts[2]})`,
  );

  await setReach("me", "city");
  const availNarrow = await availabilityFor(tokens.me);
  ok(
    availNarrow.row?.elsewhere === availWide.row?.elsewhere &&
      availNarrow.row?.in_state === availWide.row?.in_state,
    "narrowing the reach does not change the counts -- their job is to describe what is beyond it",
    JSON.stringify(availNarrow.row),
  );
  note("which is what lets an empty city deck say how many people lie further away");

  const availFiltered = await availabilityFor(tokens.me, { min_age: 90 });
  ok(
    availFiltered.row?.in_city === 0 &&
      availFiltered.row?.in_state === 0 &&
      availFiltered.row?.elsewhere === 0,
    "the counts honour the member's own filters rather than describing somebody else's search",
    JSON.stringify(availFiltered.row),
  );

  // -------------------------------------------------------------------------
  section("9. Photograph privacy is still applied inside the deck");

  await setReach("me", "country");
  const shyRow = (await deckFor(tokens.me)).rows?.find((r) => r.id === ids.shy);
  // `shy` is a woman seeking men, so she is not in `me`'s deck; the assertion
  // belongs to a viewer who can see her.
  const shySeenBy = await deckFor(tokens.sameCity);
  const shyCard = shySeenBy.rows?.find((r) => r.id === ids.shy);
  ok(shyRow === undefined, "a profile whose gender preferences do not match is still absent");
  ok(Boolean(shyCard), "a member who restricted her photographs is still introduced", "she is not hidden, only her photographs are");
  ok(shyCard?.photo_path === null, "...with no photograph path");
  ok(shyCard?.photo_count === 0, "...and a count of zero rather than the real number");
  ok(shyCard?.photos_restricted === true, "...and photos_restricted set, so a client can say why");

  // -------------------------------------------------------------------------
  section("10. Demonstration isolation survives the clause moving");

  const demoDeck = await deckFor(tokens.demoMe);
  const memberFixtures = PEOPLE.filter((p) => !p.demo).map((p) => p.key);
  ok(
    !(demoDeck.keys ?? []).some((k) => memberFixtures.includes(k)),
    "a demonstration account meets only demonstration accounts",
    JSON.stringify(demoDeck.keys),
  );
  ok(
    demoDeck.keys?.includes("demoFar"),
    "...and reach 'country' reaches the far one, so the tiers work there too",
  );

  await setReach("demoMe", "city");
  const demoCity = await deckFor(tokens.demoMe);
  ok(
    !demoCity.keys?.includes("demoFar"),
    "a narrowed demonstration account is narrowed the same way",
  );

  // -------------------------------------------------------------------------
  section("11. The preference is the member's own, and nobody else's");

  const theirs = await asMember(tokens.sameCity, `/rest/v1/profiles?id=eq.${ids.me}`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ discovery_reach: "city" }),
  });
  const theirsBody = await theirs.json().catch(() => null);
  ok(
    theirs.status >= 400 || (Array.isArray(theirsBody) && theirsBody.length === 0),
    "a member cannot write somebody else's discovery_reach",
    `status ${theirs.status} ${JSON.stringify(theirsBody)}`,
  );

  const { data: untouched } = await db
    .from("profiles")
    .select("discovery_reach")
    .eq("id", ids.me)
    .maybeSingle();
  ok(untouched?.discovery_reach === "country", "...and the value really is unchanged");

  const mine = await asMember(tokens.me, `/rest/v1/profiles?id=eq.${ids.me}`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ discovery_reach: "state" }),
  });
  ok(mine.status < 400, "a member can write their own, through the ordinary profile policy",
    `status ${mine.status}`);

  // -------------------------------------------------------------------------
  section("12. The internal clause is not a client surface");

  const candidatesAsMember = await rpcJson(tokens.me, "discovery_candidates", {});
  ok(
    candidatesAsMember.status >= 400,
    "authenticated cannot call discovery_candidates -- it returns ids with no limit",
    `status ${candidatesAsMember.status}`,
  );

  const availAnon = await fetch(`${URL_BASE}/rest/v1/rpc/discovery_availability`, {
    method: "POST",
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${ANON}`,
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  ok(availAnon.status >= 400, "anon cannot call discovery_availability",
    `status ${availAnon.status}`);

  // -------------------------------------------------------------------------
  section("13. A suspended member still discovers nobody");

  await db
    .from("profiles")
    .update({ suspended_at: new Date().toISOString() })
    .eq("id", ids.me);
  const suspendedDeck = await deckFor(tokens.me);
  ok(
    suspendedDeck.keys?.length === 0,
    "a suspended member's own deck is empty at every reach",
    JSON.stringify(suspendedDeck.keys),
  );
  const suspendedAvail = await availabilityFor(tokens.me);
  ok(
    suspendedAvail.row?.in_city === 0 &&
      suspendedAvail.row?.in_state === 0 &&
      suspendedAvail.row?.elsewhere === 0,
    "...and the counts do not offer them a reason to widen",
    JSON.stringify(suspendedAvail.row),
  );
  await db.from("profiles").update({ suspended_at: null }).eq("id", ids.me);

  // -------------------------------------------------------------------------
  section("14. The new column does not make an account undeletable");

  await setReach("faraway2", "city");
  const { error: delErr } = await db.auth.admin.deleteUser(ids.faraway2);
  ok(!delErr, "an account that narrowed its reach still deletes cleanly", delErr?.message);
  const { data: gone } = await db
    .from("profiles")
    .select("id")
    .eq("id", ids.faraway2)
    .maybeSingle();
  ok(!gone, "...leaving no profile row behind");
  delete ids.faraway2;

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
