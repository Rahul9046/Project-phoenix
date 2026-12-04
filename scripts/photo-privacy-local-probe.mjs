/**
 * Does "visible only to mutual connections" actually withhold the bytes?
 *
 * Every assertion below is a live request through the same REST and Storage
 * APIs both clients use. Nothing is asserted about a SQL predicate alone,
 * because this repository has twice shipped a photograph policy that READ
 * correctly and did not work -- an inline `profile_photos` subquery that hid
 * every approved photograph in the product, and an inline `member_blocks`
 * subquery whose "did they block me?" half was dead code. Both were found by a
 * probe like this one and by nothing else.
 *
 * What it covers, in the order the sections run:
 *
 *   the default is the old behaviour, for a profile created after the migration
 *   a member can change the setting through the ordinary own-row route
 *   ...and cannot change anybody else's
 *   a locked-out viewer gets no path, no count, no bytes and no signature
 *   ...but still gets the PROFILE: this withholds a photograph, not a person
 *   a one-sided interest unlocks nothing, in either direction
 *   a live mutual connection unlocks it
 *   an ENDED connection locks it again
 *   blocking, moderation state and account kind each override the preference
 *   the owner and a moderator keep the access they had
 *   suspension neither unlocks nor is unlocked by this
 *   a restricted member with NO photograph is not advertised as having one
 *   a path remembered from before the change serves nothing
 *   ...and the one gap: a signed URL minted before the change, measured
 *   switching back restores visibility
 *
 * LOCAL ONLY, and not overridable. It creates auth users, uploads image bytes,
 * writes interests, connections and blocks, suspends an account and deletes
 * one.
 *
 *   npm run privacy:local
 */

import { createClient } from "@supabase/supabase-js";

import { isLocalTarget } from "./lib/probe-target.mjs";

const URL_BASE = process.env.SUPABASE_URL;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ANON = process.env.SUPABASE_ANON_KEY;

if (!URL_BASE || !SERVICE || !ANON) {
  console.error("Run `npm run privacy:local`, which resolves the local stack for you.");
  process.exit(1);
}
if (!isLocalTarget(URL_BASE)) {
  console.error(`\nREFUSING: ${URL_BASE} is not a local Supabase stack.`);
  console.error("This probe creates accounts, photographs, connections and blocks,");
  console.error("suspends an account and deletes one. There is deliberately no override.\n");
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

const MOD_EMAIL = "pv-moderator@seed.local";

/*
 * Everybody is 1988, Pune, divorced and onboarded, so discovery compatibility
 * is never the reason an assertion moves. `o` is the member whose preference is
 * under test and is a woman seeking men, so every male fixture can see her.
 */
const PEOPLE = [
  { key: "o", email: "pv-owner@seed.local", first_name: "Oviya", gender: "woman", seeking: ["man"] },
  // Never connected to `o`. The viewer the setting is supposed to stop.
  { key: "v", email: "pv-viewer@seed.local", first_name: "Vikram", gender: "man", seeking: ["woman"] },
  // Becomes a live mutual connection.
  { key: "c", email: "pv-connected@seed.local", first_name: "Chandran", gender: "man", seeking: ["woman"] },
  // Connects, then the connection is ended.
  { key: "e", email: "pv-ended@seed.local", first_name: "Elango", gender: "man", seeking: ["woman"] },
  // Expresses interest and is never reciprocated.
  { key: "i", email: "pv-interested@seed.local", first_name: "Ilango", gender: "man", seeking: ["woman"] },
  // Connects and is then blocked, to prove a block beats a connection.
  { key: "b", email: "pv-blocked@seed.local", first_name: "Bharath", gender: "man", seeking: ["woman"] },
  // Stays on the default setting throughout, so "nothing else changed" is
  // asserted rather than assumed.
  { key: "open", email: "pv-open@seed.local", first_name: "Padma", gender: "woman", seeking: ["man"] },
  // Restricts her photographs and has none. Must not be advertised as having
  // one withheld.
  { key: "np", email: "pv-nophoto@seed.local", first_name: "Nalini", gender: "woman", seeking: ["man"], noPhoto: true },
  // The other population, both sides of it.
  { key: "d", email: "pv-demo-a@seed.local", first_name: "Devi", gender: "woman", seeking: ["man"], demo: true },
  { key: "d2", email: "pv-demo-b@seed.local", first_name: "Dinesh", gender: "man", seeking: ["woman"], demo: true },
  { key: "mod", email: MOD_EMAIL, first_name: "Asha", gender: "woman", seeking: ["man"] },
  // Deleted at the end, to prove the new column does not make an account
  // undeletable.
  { key: "del", email: "pv-deleted@seed.local", first_name: "Divya", gender: "woman", seeking: ["man"] },
];

const ids = {};
const tokens = {};
const paths = {};

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  "base64",
);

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

const rpc = (token, fn, args = {}) =>
  asMember(token, `/rest/v1/rpc/${fn}`, { method: "POST", body: JSON.stringify(args) });

async function rpcJson(token, fn, args = {}) {
  const r = await rpc(token, fn, args);
  const body = await r.json().catch(() => null);
  return { status: r.status, body };
}

/** Direct object download, exactly as a client fetches bytes it is entitled to. */
const downloadAs = (token, path) =>
  fetch(`${URL_BASE}/storage/v1/object/profile-photos/${path}`, {
    headers: { apikey: ANON, Authorization: `Bearer ${token}` },
  }).then((r) => r.status);

/** Mint a signed URL, which is how both clients actually load a face. */
async function signAs(token, path) {
  const r = await asMember(token, `/storage/v1/object/sign/profile-photos/${path}`, {
    method: "POST",
    body: JSON.stringify({ expiresIn: 3600 }),
  });
  const body = await r.json().catch(() => null);
  return { status: r.status, signed: body?.signedURL ?? body?.signedUrl ?? null };
}

/** Fetch a previously minted signed URL, with no session at all. */
const fetchSigned = (signed) =>
  fetch(`${URL_BASE}/storage/v1${signed}`).then((r) => r.status);

/**
 * Batch signing, which is what the web actually calls for a whole list.
 *
 * ❗ `anySigned` is computed here rather than at the call site, because the
 * shape of the answer is not stable. On success Storage returns an ARRAY of
 * per-path results; on a refusal, and on a policy that raises, it returns an
 * OBJECT with an error in it. The first version of this probe did
 * `(body ?? []).some(...)` at the call site and died with `.some is not a
 * function` the moment a mutation made the policy raise -- which the mutation
 * harness correctly refused to grade, because a probe that crashes proves
 * nothing either way. A probe has to survive a broken database in order to
 * report on one.
 */
async function signManyAs(token, pathList) {
  const r = await asMember(token, "/storage/v1/object/sign/profile-photos", {
    method: "POST",
    body: JSON.stringify({ expiresIn: 3600, paths: pathList }),
  });
  const body = await r.json().catch(() => null);
  const rows = Array.isArray(body) ? body : [];
  return {
    status: r.status,
    body,
    anySigned: rows.some((row) => row?.signedURL || row?.signedUrl),
  };
}

/** Listing a folder, in case the path itself can be discovered. */
async function listFolderAs(token, prefix) {
  const r = await asMember(token, "/storage/v1/object/list/profile-photos", {
    method: "POST",
    body: JSON.stringify({ prefix, limit: 100, offset: 0 }),
  });
  const body = await r.json().catch(() => null);
  return { status: r.status, rows: Array.isArray(body) ? body : [] };
}

const anonDownload = (path) =>
  fetch(`${URL_BASE}/storage/v1/object/profile-photos/${path}`, {
    headers: { apikey: ANON, Authorization: `Bearer ${ANON}` },
  }).then((r) => r.status);

const anonSign = (path) =>
  fetch(`${URL_BASE}/storage/v1/object/sign/profile-photos/${path}`, {
    method: "POST",
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${ANON}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ expiresIn: 3600 }),
  }).then((r) => r.status);

/** The route both clients use to change this setting: an own-row PATCH. */
const setVisibilityAs = (token, meId, value) =>
  asMember(token, `/rest/v1/profiles?id=eq.${meId}`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ photo_visibility: value }),
  });

/** A member reads their own setting back. */
async function readVisibilityAs(token, meId) {
  const r = await asMember(
    token,
    `/rest/v1/profiles?id=eq.${meId}&select=photo_visibility`,
  );
  const body = await r.json().catch(() => null);
  return { status: r.status, value: Array.isArray(body) ? body[0]?.photo_visibility : null };
}

const blockAs = (token, targetId, me) =>
  asMember(token, "/rest/v1/member_blocks", {
    method: "POST",
    body: JSON.stringify({ blocker_id: me, blocked_id: targetId }),
  }).then((r) => r.status);

/** One card, as a member sees it. */
async function cardFor(token, memberId) {
  const { body } = await rpcJson(token, "member_profile", { member_id: memberId });
  return Array.isArray(body) ? (body[0] ?? null) : null;
}

/** The whole discovery page, so the row can be looked for in it. */
async function discoverAs(token) {
  const { body } = await rpcJson(token, "discover_members", { max_results: 50 });
  return Array.isArray(body) ? body : [];
}

/** Both sides choose each other, which is what opens a connection. */
async function connect(aKey, bKey) {
  await rpc(tokens[aKey], "express_interest", { target_id: ids[bKey] });
  await rpc(tokens[bKey], "express_interest", { target_id: ids[aKey] });
  const { data } = await db
    .from("connections")
    .select("id, ended_at")
    .eq("member_a", ids[aKey] < ids[bKey] ? ids[aKey] : ids[bKey])
    .eq("member_b", ids[aKey] < ids[bKey] ? ids[bKey] : ids[aKey])
    .maybeSingle();
  return data;
}

/** Either member ends it, through the UPDATE policy the clients use. */
const endConnectionAs = (token, connectionId, me) =>
  asMember(token, `/rest/v1/connections?id=eq.${connectionId}`, {
    method: "PATCH",
    body: JSON.stringify({ ended_at: new Date().toISOString(), ended_by: me }),
  }).then((r) => r.status);

/**
 * The columns a moderation decision has to set together.
 *
 * `profile_photos_decision_is_attributed` requires a reviewer and a timestamp
 * for approved/rejected and forbids both otherwise; `..._rejection_reason_
 * matches_state` requires a reason for rejected and forbids one otherwise.
 * Getting any of it wrong is refused by a constraint before a policy is
 * consulted -- which is how a probe ends up asserting nothing.
 */
const moderationFields = (state) => ({
  moderation_state: state,
  moderated_at: state === "approved" || state === "rejected" ? new Date().toISOString() : null,
  moderated_by: state === "approved" || state === "rejected" ? ids.mod : null,
  rejection_reason: state === "rejected" ? "unclear" : null,
});

async function setState(profileKey, state) {
  const { error } = await db
    .from("profile_photos")
    .update(moderationFields(state))
    .eq("profile_id", ids[profileKey]);
  if (error) throw new Error(`moderation state ${state}: ${error.message}`);
}

async function setup() {
  const { data: list } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
  for (const person of PEOPLE) {
    const existing = list?.users?.find((u) => u.email === person.email);
    if (existing) {
      // Clear any attribution first, or GoTrue answers "Database error
      // deleting user" -- see the teardown note.
      await db
        .from("profile_photos")
        .update({
          moderation_state: "grandfathered",
          moderated_at: null,
          moderated_by: null,
          rejection_reason: null,
        })
        .eq("moderated_by", existing.id);
      await db.auth.admin.deleteUser(existing.id);
    }

    const { data, error } = await db.auth.admin.createUser({
      email: person.email,
      email_confirm: true,
    });
    if (error) throw new Error(`${person.email}: ${error.message}`);
    ids[person.key] = data.user.id;

    const { error: upErr } = await db
      .from("profiles")
      .update({
        first_name: person.first_name,
        gender: person.gender,
        seeking: person.seeking,
        date_of_birth: "1988-04-12",
        other_city: "Pune",
        relationship_status: "divorced",
        onboarding_stage: "onboarding_completed",
        ...(person.demo ? { account_kind: "demonstration" } : {}),
      })
      .eq("id", data.user.id);
    if (upErr) throw new Error(`${person.email} profile: ${upErr.message}`);

    tokens[person.key] = await tokenFor(person.email);

    if (person.noPhoto) continue;

    // Uploaded by the service role, so the object exists whatever the read
    // policies say. This probe is about reading.
    const path = `${data.user.id}/photo-0.png`;
    paths[person.key] = path;
    const { error: stErr } = await db.storage
      .from("profile-photos")
      .upload(path, PIXEL, { contentType: "image/png", upsert: true });
    if (stErr) throw new Error(`${person.email} upload: ${stErr.message}`);
    const { error: rowErr } = await db
      .from("profile_photos")
      .insert({ profile_id: data.user.id, position: 0, storage_path: path });
    if (rowErr) throw new Error(`${person.email} photo row: ${rowErr.message}`);
  }

  // Approve everything, so this probe tests the PREFERENCE and not the queue.
  // The moderation section below sets a state back deliberately.
  const { error } = await db
    .from("profile_photos")
    .update(moderationFields("approved"))
    .in("profile_id", Object.values(ids));
  if (error) throw new Error(`approve: ${error.message}`);

  const { error: cfgErr } = await db
    .from("ops_config")
    .upsert({ key: "moderation_admins", value: [MOD_EMAIL] }, { onConflict: "key" });
  if (cfgErr) throw new Error(`ops_config: ${cfgErr.message}`);
}

/**
 * Remove the fixtures, in an order that can actually succeed.
 *
 * Deleting an account that has MODERATED a photograph needs its attribution
 * cleared first -- `profile_photos_guard_moderation()` refuses an UPDATE that
 * carries no JWT, and GoTrue's own connection is in that position. Done through
 * PostgREST as the service role, which the guard allows.
 */
async function teardown() {
  const everyone = Object.values(ids).filter(Boolean);
  if (everyone.length) {
    await db
      .from("profile_photos")
      .update({
        moderation_state: "grandfathered",
        moderated_at: null,
        moderated_by: null,
        rejection_reason: null,
      })
      .in("moderated_by", everyone);
  }
  for (const person of PEOPLE) {
    if (ids[person.key]) await db.auth.admin.deleteUser(ids[person.key]).catch(() => {});
  }
}

async function wipeRelationships() {
  const everyone = Object.values(ids).filter(Boolean);
  await db.from("member_blocks").delete().in("blocker_id", everyone);
  await db.from("connections").delete().in("member_a", everyone);
  await db.from("connections").delete().in("member_b", everyone);
  await db.from("member_interests").delete().in("from_id", everyone);
}

// ---------------------------------------------------------------------------

async function main() {
  await setup();

  console.log("fixtures: O (the owner whose setting is under test, one approved photograph),");
  console.log("          V (never connected), C (connects), E (connects then ends it),");
  console.log("          I (one-sided interest), B (connects then blocked), P (stays on the");
  console.log("          default), N (restricts, owns no photograph), two demonstration");
  console.log("          accounts, a moderator, and one account deleted at the end.\n");

  // =======================================================================
  section("1. The default is the behaviour the product already had");
  //
  // Requirement 2. These profiles were created AFTER the migration, so they
  // prove the column default rather than a backfill -- and the existing members
  // in production get the identical value from the same default.
  {
    const { value } = await readVisibilityAs(tokens.o, ids.o);
    ok(value === "eligible_members", "a new profile's setting is eligible_members", `got ${value}`);

    ok((await downloadAs(tokens.v, paths.o)) < 300, "an unconnected member can download O's photograph");
    ok((await signAs(tokens.v, paths.o)).status < 300, "...and sign it");

    const card = await cardFor(tokens.v, ids.o);
    ok(Boolean(card?.photo_path), "O's card carries a photo path");
    ok(card?.photo_count === 1, "...and the real count", `got ${card?.photo_count}`);
    ok(card?.photos_restricted === false, "...and photos_restricted is false", `got ${card?.photos_restricted}`);

    const { body } = await rpcJson(tokens.v, "member_photos", { member_id: ids.o });
    ok(Array.isArray(body) && body.length === 1, "member_photos lists it");
  }

  // =======================================================================
  section("2. A member can change the setting -- and only their own");
  //
  // Requirement 3. Through the ordinary own-row PATCH, which is how every other
  // profile field is written: no new grant, no privileged RPC, nothing for a
  // future migration to forget to re-grant.
  {
    const r = await setVisibilityAs(tokens.o, ids.o, "connections_only");
    ok(r.status < 300, "O sets connections_only through the route the clients use", `http ${r.status}`);

    const { value } = await readVisibilityAs(tokens.o, ids.o);
    ok(value === "connections_only", "...and reads it back -- the preference persists", `got ${value}`);

    // The own-row UPDATE policy is the whole defence here, and it is worth one
    // assertion: a settings screen that could write somebody else's row would
    // let any member un-restrict anybody's photographs.
    const hostile = await setVisibilityAs(tokens.v, ids.o, "eligible_members");
    const after = await readVisibilityAs(tokens.o, ids.o);
    ok(
      after.value === "connections_only",
      "V cannot change O's setting",
      `patch answered ${hostile.status}, O is now ${after.value}`,
    );

    const { value: peeked } = await readVisibilityAs(tokens.v, ids.o);
    ok(peeked === undefined || peeked === null, "V cannot even read O's row", `got ${peeked}`);
  }

  // =======================================================================
  section("3. ❗ A locked-out viewer gets nothing: no bytes, no signature, no path");
  {
    ok((await downloadAs(tokens.v, paths.o)) >= 400, "V cannot download O's photograph");
    ok((await signAs(tokens.v, paths.o)).status >= 400, "...nor mint a signed URL for it");

    const batch = await signManyAs(tokens.v, [paths.o]);
    ok(!batch.anySigned, "...nor get one out of the BATCH sign call the web uses", `http ${batch.status}`);

    const { body } = await rpcJson(tokens.v, "member_photos", { member_id: ids.o });
    ok(Array.isArray(body) && body.length === 0, "member_photos hands V no path to try");

    const listed = await listFolderAs(tokens.v, `${ids.o}/`);
    ok(listed.rows.length === 0, "...and the folder cannot be listed", `${listed.rows.length} rows`);

    ok((await anonDownload(paths.o)) >= 400, "an anonymous caller cannot download it");
    ok((await anonSign(paths.o)) >= 400, "...nor sign it");
  }

  // =======================================================================
  section("4. ...but the PROFILE is untouched. This withholds a photograph, not a person");
  {
    const card = await cardFor(tokens.v, ids.o);
    ok(Boolean(card), "V can still open O's profile");
    ok(card?.first_name === "Oviya", "...with her name");
    ok(card?.age === new Date().getFullYear() - 1988 || typeof card?.age === "number", "...her age");
    ok(card?.city === "Pune", "...her city");
    ok(card?.email_verified === true, "...and the verification mark she had");

    ok(card?.photo_path === null, "photo_path is null", `got ${card?.photo_path}`);
    ok(card?.photo_count === 0, "photo_count is 0, not the real number", `got ${card?.photo_count}`);
    ok(card?.photos_restricted === true, "photos_restricted says why", `got ${card?.photos_restricted}`);

    const rows = await discoverAs(tokens.v);
    const inDiscovery = rows.find((row) => row.id === ids.o);
    ok(Boolean(inDiscovery), "O is still in V's discovery -- she is not hidden");
    ok(inDiscovery?.photo_path === null, "...with no path on the discovery card");
    ok(inDiscovery?.photos_restricted === true, "...and the same explanatory bit");

    const open = rows.find((row) => row.id === ids.open);
    ok(open?.photos_restricted === false, "P, on the default, is unaffected");
    ok(Boolean(open?.photo_path), "...and still carries her path");
  }

  // =======================================================================
  section("5. ❗ A one-sided interest unlocks nothing -- in either direction");
  //
  // Requirement 4. If interest unlocked a photograph the product would have
  // invented a currency: interest spent to see a face. Both people choose, or
  // nobody sees anything.
  await wipeRelationships();
  {
    const sent = await rpc(tokens.i, "express_interest", { target_id: ids.o });
    ok(sent.status < 300, "I expresses interest in O", `http ${sent.status}`);

    ok((await downloadAs(tokens.i, paths.o)) >= 400, "I still cannot download O's photograph");
    ok((await signAs(tokens.i, paths.o)).status >= 400, "...nor sign it");
    const card = await cardFor(tokens.i, ids.o);
    ok(card?.photos_restricted === true, "...and the card still says restricted");

    // The other direction: the OWNER being interested in somebody does not
    // publish her photographs to them either.
    const back = await rpc(tokens.o, "express_interest", { target_id: ids.v });
    ok(back.status < 300, "O expresses interest in V", `http ${back.status}`);
    ok((await downloadAs(tokens.v, paths.o)) >= 400, "V still cannot download O's photograph");
    ok((await signAs(tokens.v, paths.o)).status >= 400, "...nor sign it");
  }

  // =======================================================================
  section("6. ❗ A live mutual connection unlocks it");
  await wipeRelationships();
  {
    const connection = await connect("o", "c");
    ok(Boolean(connection?.id), "O and C choose each other and a connection opens");
    ok(connection?.ended_at === null, "...and it is live");

    ok((await downloadAs(tokens.c, paths.o)) < 300, "C can download O's photograph");
    const { status, signed } = await signAs(tokens.c, paths.o);
    ok(status < 300 && Boolean(signed), "...and sign it");
    ok((await fetchSigned(signed)) < 300, "...and the signed URL resolves");

    const card = await cardFor(tokens.c, ids.o);
    ok(Boolean(card?.photo_path), "C's card carries the path again");
    ok(card?.photo_count === 1, "...and the real count", `got ${card?.photo_count}`);
    ok(card?.photos_restricted === false, "...and photos_restricted is false");

    const { body } = await rpcJson(tokens.c, "member_photos", { member_id: ids.o });
    ok(Array.isArray(body) && body.length === 1, "member_photos lists it for C");

    // The connection is symmetric, and so is the unlock: C is on the default,
    // so this only confirms nothing broke the other way.
    ok((await downloadAs(tokens.o, paths.c)) < 300, "O can download C's photograph too");
  }

  // =======================================================================
  section("7. ❗ An ENDED connection locks it again");
  //
  // The documented product decision. `connections` keeps the row because the
  // conversation it held is part of what happened, and `ended_at is null` is
  // what `photos_are_unlocked` requires -- so a member who walks away is not
  // still showing their face to the person they walked away from.
  await wipeRelationships();
  {
    const connection = await connect("o", "e");
    ok(Boolean(connection?.id), "O and E connect");
    ok((await downloadAs(tokens.e, paths.o)) < 300, "E can download it while connected");

    const ended = await endConnectionAs(tokens.e, connection.id, ids.e);
    ok(ended < 300, "E ends the connection", `http ${ended}`);

    ok((await downloadAs(tokens.e, paths.o)) >= 400, "E can no longer download it");
    ok((await signAs(tokens.e, paths.o)).status >= 400, "...nor sign it");
    const card = await cardFor(tokens.e, ids.o);
    ok(card?.photos_restricted === true, "...and the conversation shows the placeholder again");

    // And it comes back when the connection does. `express_interest` revives an
    // ended connection by `on conflict ... set ended_at = null`.
    const revived = await rpc(tokens.e, "express_interest", { target_id: ids.o });
    ok(revived.status < 300, "E expresses interest again, reviving it", `http ${revived.status}`);
    const { data: row } = await db
      .from("connections")
      .select("ended_at")
      .eq("id", connection.id)
      .maybeSingle();
    if (row?.ended_at === null) {
      ok((await downloadAs(tokens.e, paths.o)) < 300, "...and the photograph is visible again");
    } else {
      note("reviving needs both sides here; the lock correctly stayed on");
      ok((await downloadAs(tokens.e, paths.o)) >= 400, "...and until it is live again, it stays locked");
    }
  }

  // =======================================================================
  section("8. ❗ Blocking overrides a connection");
  //
  // Requirement 6. The new clause is ANDed after `not_blocked`, so it can only
  // narrow -- but "can only narrow" is a claim about a predicate, and this is
  // the measurement.
  await wipeRelationships();
  {
    const connection = await connect("o", "b");
    ok(Boolean(connection?.id), "O and B connect");
    ok((await downloadAs(tokens.b, paths.o)) < 300, "B can download it while connected");

    ok((await blockAs(tokens.o, ids.b, ids.o)) < 300, "O blocks B");
    ok((await downloadAs(tokens.b, paths.o)) >= 400, "B can no longer download it");
    ok((await signAs(tokens.b, paths.o)).status >= 400, "...nor sign it");

    // And the other direction -- the one an inline subquery could not see.
    await wipeRelationships();
    const second = await connect("o", "b");
    ok(Boolean(second?.id), "they connect again");
    ok((await blockAs(tokens.b, ids.o, ids.b)) < 300, "this time B blocks O");
    ok((await downloadAs(tokens.b, paths.o)) >= 400, "B cannot download O's photograph");
    ok((await downloadAs(tokens.o, paths.b)) >= 400, "and O cannot download B's");
  }

  // =======================================================================
  section("9. ❗ Moderation state overrides a connection");
  await wipeRelationships();
  {
    const connection = await connect("o", "c");
    ok(Boolean(connection?.id), "O and C are connected");
    ok((await downloadAs(tokens.c, paths.o)) < 300, "C can download the approved photograph");

    await setState("o", "pending");
    ok((await downloadAs(tokens.c, paths.o)) >= 400, "a PENDING photograph is refused to C anyway");
    ok((await signAs(tokens.c, paths.o)).status >= 400, "...and cannot be signed");
    ok((await downloadAs(tokens.o, paths.o)) < 300, "...but O can still see her own, waiting");

    await setState("o", "rejected");
    ok((await downloadAs(tokens.c, paths.o)) >= 400, "a REJECTED photograph is refused to C");
    ok((await downloadAs(tokens.mod, paths.o)) < 300, "...and a moderator can still see it");

    await setState("o", "approved");
    ok((await downloadAs(tokens.c, paths.o)) < 300, "approving it again restores C's access");
  }

  // =======================================================================
  section("10. ❗ Account-kind isolation overrides everything, in both populations");
  await wipeRelationships();
  {
    ok((await downloadAs(tokens.d, paths.o)) >= 400, "a demonstration account cannot download a member's photograph");
    ok((await signAs(tokens.d, paths.o)).status >= 400, "...nor sign it");
    ok((await downloadAs(tokens.o, paths.d)) >= 400, "a member cannot download a demonstration account's");

    // The feature is available to the other population too -- it is not a
    // member-only setting, and a demonstration account must not be able to
    // bypass another demonstration account's choice.
    ok((await downloadAs(tokens.d2, paths.d)) < 300, "one demonstration account can see the other's by default");
    const set = await setVisibilityAs(tokens.d, ids.d, "connections_only");
    ok(set.status < 300, "a demonstration account restricts hers", `http ${set.status}`);
    ok((await downloadAs(tokens.d2, paths.d)) >= 400, "...and the other one is locked out");
    await setVisibilityAs(tokens.d, ids.d, "eligible_members");
  }

  // =======================================================================
  section("11. The owner and a moderator keep the access they had");
  //
  // Requirement 5.
  await wipeRelationships();
  {
    ok((await downloadAs(tokens.o, paths.o)) < 300, "O can download her own photograph");
    const { status, signed } = await signAs(tokens.o, paths.o);
    ok(status < 300 && Boolean(signed), "...and sign it");
    ok((await fetchSigned(signed)) < 300, "...and load it");

    const { body: mine } = await rpcJson(tokens.o, "my_photos");
    ok(Array.isArray(mine) && mine.length === 1, "my_photos() still lists it", `${mine?.length} rows`);

    ok((await downloadAs(tokens.mod, paths.o)) < 300, "a moderator can download a restricted photograph");
    ok((await signAs(tokens.mod, paths.o)).status < 300, "...and sign it");

    await setState("o", "pending");
    const { body: queue } = await rpcJson(tokens.mod, "photo_review_queue", { max_results: 200 });
    ok(
      Array.isArray(queue) && queue.some((row) => row.profile_id === ids.o),
      "...and the review queue still carries her pending photograph",
    );
    await setState("o", "approved");
  }

  // =======================================================================
  section("12. Suspension neither unlocks this nor is unlocked by it");
  await wipeRelationships();
  {
    const { error: susErr } = await db
      .from("profiles")
      .update({ suspended_at: new Date().toISOString() })
      .eq("id", ids.o);
    ok(!susErr, "O is suspended", susErr?.message ?? "");

    ok((await downloadAs(tokens.v, paths.o)) >= 400, "a suspended owner's restricted photograph stays locked to V");
    const suspendedRows = await discoverAs(tokens.v);
    ok(
      !suspendedRows.some((row) => row.id === ids.o),
      "...and a suspended member is absent from discovery, as before",
    );

    await db.from("profiles").update({ suspended_at: null }).eq("id", ids.o);

    // Now suspend the VIEWER. Suspension has never gated photograph reads, and
    // this does not change that -- what matters is that it does not become a
    // way around the preference.
    await db.from("profiles").update({ suspended_at: new Date().toISOString() }).eq("id", ids.v);
    ok((await downloadAs(tokens.v, paths.o)) >= 400, "a suspended viewer is still locked out");
    await db.from("profiles").update({ suspended_at: null }).eq("id", ids.v);
  }

  // =======================================================================
  section("13. A restricted member with no photograph is not advertised as having one");
  //
  // "Photographs are visible once you connect", shown on somebody who has none,
  // is a promise the product cannot keep. `photos_withheld` is false here.
  {
    const set = await setVisibilityAs(tokens.np, ids.np, "connections_only");
    ok(set.status < 300, "N restricts her photographs, having none", `http ${set.status}`);

    const card = await cardFor(tokens.v, ids.np);
    ok(Boolean(card), "V can open N's profile");
    ok(card?.photo_path === null, "...there is no path");
    ok(card?.photo_count === 0, "...and no count");
    ok(
      card?.photos_restricted === false,
      "...and photos_restricted is FALSE: nothing is being withheld",
      `got ${card?.photos_restricted}`,
    );
  }

  // =======================================================================
  section("14. A path remembered from before the change serves nothing");
  //
  // The realistic attack: the viewer recorded the path while it was open, so
  // there is nothing to discover afterwards.
  await wipeRelationships();
  {
    await setVisibilityAs(tokens.o, ids.o, "eligible_members");
    const { body: rows } = await rpcJson(tokens.v, "member_photos", { member_id: ids.o });
    const remembered = rows?.[0]?.storage_path ?? paths.o;
    ok(Array.isArray(rows) && rows.length === 1, "V lists O's photographs while they are open");

    await setVisibilityAs(tokens.o, ids.o, "connections_only");
    ok((await downloadAs(tokens.v, remembered)) >= 400, "the remembered path no longer serves bytes");
    ok((await signAs(tokens.v, remembered)).status >= 400, "...and cannot be signed");
  }

  // =======================================================================
  section("15. ❗ The one gap: a signed URL minted BEFORE the change");
  //
  // Measured rather than assumed, and asserted so that the day the signed-URL
  // model changes, this fails and the documentation gets revisited.
  await wipeRelationships();
  {
    await setVisibilityAs(tokens.o, ids.o, "eligible_members");
    const { status, signed } = await signAs(tokens.v, paths.o);
    ok(status < 300 && Boolean(signed), "V mints a signed URL while O's photographs are open");
    ok((await fetchSigned(signed)) < 300, "...and it resolves");

    const changed = await setVisibilityAs(tokens.o, ids.o, "connections_only");
    ok(changed.status < 300, "O restricts her photographs");

    const after = await fetchSigned(signed);
    note(`the already-issued signed URL still returns ${after} -- expected, and NOT closed here`);
    ok(
      after < 300,
      "a signed URL issued before the change KEEPS WORKING until it expires",
      "if this ever fails, the signed-URL model changed and the docs need revisiting",
    );

    // Read the expiry out of the token rather than trusting the client that
    // asked for it: the bound in the documentation has to be the real one.
    const payload = (() => {
      try {
        const jwt = new URL(`http://x${signed}`).searchParams.get("token") ?? "";
        return JSON.parse(Buffer.from(jwt.split(".")[1] ?? "", "base64url").toString("utf8"));
      } catch {
        return null;
      }
    })();
    const ttl = payload?.exp ? payload.exp - Math.floor(Date.now() / 1000) : null;
    note(`that URL expires in ${ttl ?? "?"}s -- the whole of the exposure window`);
    ok(
      typeof ttl === "number" && ttl > 0 && ttl <= 3600,
      "...and the window is bounded by the one-hour signature, not indefinite",
      `ttl ${ttl}`,
    );

    ok((await signAs(tokens.v, paths.o)).status >= 400, "no NEW signed URL can be minted");
    ok((await downloadAs(tokens.v, paths.o)) >= 400, "and the bytes are not fetchable directly");
  }

  // =======================================================================
  section("16. Switching back restores visibility");
  {
    const back = await setVisibilityAs(tokens.o, ids.o, "eligible_members");
    ok(back.status < 300, "O switches back to eligible_members", `http ${back.status}`);

    const { value } = await readVisibilityAs(tokens.o, ids.o);
    ok(value === "eligible_members", "...the preference persists", `got ${value}`);

    ok((await downloadAs(tokens.v, paths.o)) < 300, "V can download her photograph again");
    const card = await cardFor(tokens.v, ids.o);
    ok(Boolean(card?.photo_path), "...and the card carries the path again");
    ok(card?.photos_restricted === false, "...with photos_restricted false");
  }

  // =======================================================================
  section("17. The new column does not make an account undeletable");
  {
    const restricted = await setVisibilityAs(tokens.del, ids.del, "connections_only");
    ok(restricted.status < 300, "the throwaway account restricts its photographs");

    const { error } = await db.auth.admin.deleteUser(ids.del);
    ok(!error, "...and the account still deletes cleanly", error?.message ?? "");
    ids.del = null;

    const { data: left } = await db
      .from("profiles")
      .select("id")
      .eq("first_name", "Divya")
      .maybeSingle();
    ok(!left, "...leaving no profile row behind");
  }

  // =======================================================================
  // ❗ The trailing full stop is load-bearing: `photo-privacy-mutation-check.mjs`
  // refuses to grade a mutation unless it can match this exact line, so that a
  // probe which DIED IN SETUP is never read as "stayed green".
  console.log(`\n${pass} passed, ${fail} failed.`);
  if (failures.length) {
    console.log("\nfailures:");
    for (const f of failures) console.log(`  - ${f}`);
  }
}

main()
  .catch((error) => {
    console.error(`\nprobe aborted: ${error.message}`);
    fail += 1;
  })
  .finally(async () => {
    await teardown().catch(() => {});
    process.exit(fail === 0 ? 0 : 1);
  });
