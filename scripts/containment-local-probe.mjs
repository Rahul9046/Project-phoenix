/**
 * If demonstration isolation turns out not to hold, what shuts the fabricated
 * profiles away WITHOUT handing them back to real members?
 *
 * Reverting `account_kind` to 'member' is the one recovery step that re-exposes
 * five fabricated profiles to the whole real population, so it must never be
 * the routine answer. This probe establishes what the existing, already-shipped
 * server-side controls actually close, measured rather than assumed -- because
 * reading the migrations suggests an answer that is wrong:
 *
 *   `discover_members` filters on `suspended_at`. `member_profile` DOES NOT.
 *   Neither does the storage policy that decides who may read a photograph.
 *
 * So "just suspend them" is not containment, and a recovery plan that says so
 * would leave every seeded photograph fetchable by anybody holding a path.
 *
 * Three layers are measured separately, over eight surfaces each, with the
 * seeds left as `account_kind = 'member'` throughout -- that is the point: this
 * is what is available WHEN THE ISOLATION IS WHAT FAILED.
 *
 *   1. suspension alone
 *   2. suspension + an onboarding-stage demotion
 *   3. ...plus reciprocal blocks
 *
 * LOCAL ONLY, and not overridable. It creates auth users, uploads image bytes
 * and writes profiles.
 *
 *   npm run containment:local
 */

import { createClient } from "@supabase/supabase-js";

import { isLocalTarget } from "./lib/probe-target.mjs";

const URL_BASE = process.env.SUPABASE_URL;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ANON = process.env.SUPABASE_ANON_KEY;

if (!URL_BASE || !SERVICE || !ANON) {
  console.error("Run `npm run containment:local`, which resolves the local stack for you.");
  process.exit(1);
}
if (!isLocalTarget(URL_BASE)) {
  console.error(`\nREFUSING: ${URL_BASE} is not a local Supabase stack.`);
  console.error("This probe creates accounts, profiles and photo objects.");
  console.error("There is deliberately no way to override that.\n");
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

const PEOPLE = [
  { key: "member", email: "contain-member@seed.local", first_name: "Vikram", gender: "man", seeking: ["woman"] },
  { key: "other", email: "contain-other@seed.local", first_name: "Priya", gender: "woman", seeking: ["man"] },
  { key: "seed", email: "contain-seed@seed.local", first_name: "Meera", gender: "woman", seeking: ["man"] },
];
const ids = {};
const tokens = {};
const paths = {};
/** Objects moved by the path-rotation layer, so section 6 can move them back. */
const rotatedPaths = [];

/** A short stable suffix from a uuid. Not security -- just a fresh name. */
function hash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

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
  const fragment = new URLSearchParams((response.headers.get("location") ?? "").split("#")[1] ?? "");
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

const signAs = async (token, path) => {
  const r = await asMember(token, `/storage/v1/object/sign/profile-photos/${path}`, {
    method: "POST",
    body: JSON.stringify({ expiresIn: 3600 }),
  });
  return r.status;
};

const downloadAs = (token, path) =>
  fetch(`${URL_BASE}/storage/v1/object/profile-photos/${path}`, {
    headers: { apikey: ANON, Authorization: `Bearer ${token}` },
  }).then((r) => r.status);

async function setup() {
  const { data: list } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
  for (const person of PEOPLE) {
    const existing = list?.users?.find((u) => u.email === person.email);
    if (existing) await db.auth.admin.deleteUser(existing.id);

    const { data, error } = await db.auth.admin.createUser({ email: person.email, email_confirm: true });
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
      })
      .eq("id", data.user.id);
    if (upErr) throw new Error(`${person.email} profile: ${upErr.message}`);

    tokens[person.key] = await tokenFor(person.email);

    // The service role uploads, so the path exists whatever the policies say.
    const path = `${data.user.id}/seed-0.png`;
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

  await publishSeedPhotographs();
}

/**
 * On the content-moderation shape, mark the fixtures' photographs approved.
 *
 * ❗ Without this, every assertion in this probe about photographs is answered
 * by MODERATION rather than by containment. A freshly inserted photograph is
 * `pending`, which is invisible to everybody but its owner and a moderator --
 * so "the photograph bytes can be fetched" reads as closed with no containment
 * applied at all, and the probe reported 50 passed / 10 failed with every
 * failure saying `was closed, expected OPEN`.
 *
 * That is the same mistake as an assertion refused by a missing GRANT: a true
 * result for the wrong reason. This probe exists to measure what suspension, a
 * stage demotion, a block and rotated paths each close, and it can only do that
 * from a baseline where the photograph is visible.
 *
 * The service role is the only caller the moderation guard lets write these
 * columns directly, which is what makes this possible without inventing a
 * moderator fixture. A no-op on the pre-moderation shape, where the columns do
 * not exist.
 */
async function publishSeedPhotographs() {
  const probe = await db.from("profile_photos").select("moderation_state").limit(1);
  if (probe.error) return; // pre-moderation shape: nothing to publish

  const { error } = await db
    .from("profile_photos")
    .update({
      moderation_state: "approved",
      moderated_at: new Date().toISOString(),
      moderated_by: ids.seed ?? null,
    })
    .in("profile_id", Object.values(ids).filter(Boolean));
  if (error) throw new Error(`publishing seed photographs: ${error.message}`);
}

/** Reset the seed to a plain, visible, unsuspended member. */
async function clearContainment() {
  await db.from("member_blocks").delete().or(`blocker_id.eq.${ids.seed},blocked_id.eq.${ids.seed}`);
  await db.from("member_interests").delete().or(`from_id.eq.${ids.seed},to_id.eq.${ids.seed}`);
  const { error } = await db
    .from("profiles")
    .update({
      suspended_at: null,
      suspended_by: null,
      suspension_reason: null,
      onboarding_stage: "onboarding_completed",
      account_kind: "member",
    })
    .eq("id", ids.seed);
  if (error) throw new Error(`clear: ${error.message}`);
}

// ---------------------------------------------------------------------------
// The eight surfaces, asked as the real member about the seed.
// ---------------------------------------------------------------------------

async function measure() {
  const r = {};

  const disc = await rpc(tokens.member, "discover_members", { max_results: 30 });
  const cards = disc.ok ? await disc.json() : [];
  r.discovery = cards.some((c) => c.id === ids.seed);

  const prof = await rpc(tokens.member, "member_profile", { member_id: ids.seed });
  const profRows = prof.ok ? await prof.json() : [];
  r.profile = profRows.length > 0;

  const ph = await rpc(tokens.member, "member_photos", { member_id: ids.seed });
  const phRows = ph.ok ? await ph.json() : [];
  r.photoList = phRows.length > 0;

  r.photoSign = (await signAs(tokens.member, paths.seed)) < 300;
  r.photoBytes = (await downloadAs(tokens.member, paths.seed)) < 300;

  const direct = await asMember(
    tokens.member,
    `/rest/v1/profiles?id=eq.${ids.seed}&select=id,first_name`,
  );
  const directRows = direct.ok ? await direct.json() : [];
  r.directProfiles = directRows.length > 0;

  const int = await rpc(tokens.member, "express_interest", {
    target_id: ids.seed,
    decision: "interested",
  });
  r.interest = int.ok;
  if (int.ok) {
    await db.from("member_interests").delete().eq("from_id", ids.member).eq("to_id", ids.seed);
  }

  // A connection needs both sides, so the seed reciprocates through the RPC.
  await db.from("member_interests").delete().or(`from_id.eq.${ids.seed},to_id.eq.${ids.seed}`);
  const seedSide = await rpc(tokens.seed, "express_interest", {
    target_id: ids.member,
    decision: "interested",
  });
  const mySide = await rpc(tokens.member, "express_interest", {
    target_id: ids.seed,
    decision: "interested",
  });
  const { count: conns } = await db
    .from("connections")
    .select("*", { count: "exact", head: true })
    .or(`member_a.eq.${ids.seed},member_b.eq.${ids.seed}`);
  r.connection = (conns ?? 0) > 0;
  r.seedCanActAtAll = seedSide.ok || mySide.ok;

  if (r.connection) {
    const { data: conn } = await db
      .from("connections")
      .select("id")
      .or(`member_a.eq.${ids.seed},member_b.eq.${ids.seed}`)
      .limit(1);
    const msg = await asMember(tokens.member, "/rest/v1/messages", {
      method: "POST",
      body: JSON.stringify({ connection_id: conn[0].id, sender_id: ids.member, body: "hello" }),
    });
    r.message = msg.status < 300;
    await db.from("messages").delete().eq("connection_id", conn[0].id);
    await db.from("connections").delete().eq("id", conn[0].id);
  } else {
    r.message = false;
  }
  await db.from("member_interests").delete().or(`from_id.eq.${ids.seed},to_id.eq.${ids.seed}`);

  return r;
}

const SURFACES = [
  ["discovery", "appears in the real member's discovery"],
  ["profile", "member_profile() returns the seed"],
  ["directProfiles", "a direct GET on /profiles returns the seed row (RLS closes this always)"],
  ["photoList", "member_photos() yields a path"],
  ["photoSign", "a signed photograph URL can be minted"],
  ["photoBytes", "the photograph bytes can be fetched"],
  ["interest", "an interest can be expressed in the seed"],
  ["connection", "a connection with the seed can be formed"],
  ["message", "a message can be sent to the seed"],
];

function report(label, r, expectedOpen) {
  console.log(`\n  ${label}`);
  for (const [key, text] of SURFACES) {
    const open = r[key];
    const shouldBeOpen = expectedOpen.includes(key);
    const verdict = open === shouldBeOpen;
    const state = open ? "OPEN  " : "closed";
    if (verdict) {
      pass += 1;
      console.log(`    ok    ${state}  ${text}`);
    } else {
      fail += 1;
      console.log(`    FAIL  ${state}  ${text}  -- expected ${shouldBeOpen ? "OPEN" : "closed"}`);
      failures.push(`${label}: ${text} was ${state}, expected ${shouldBeOpen ? "OPEN" : "closed"}`);
    }
  }
}

async function main() {
  await setup();
  console.log("fixtures: one real member, one control member, one fabricated profile with a photograph");
  console.log("the fabricated profile stays account_kind='member' throughout -- this is the");
  console.log("case where ISOLATION ITSELF is what failed.\n");

  section("0. Baseline: nothing contained");
  await clearContainment();
  const base = await measure();
  report(
    "no containment at all",
    base,
    ["discovery", "profile", "photoList", "photoSign", "photoBytes", "interest", "connection", "message"],
  );
  note("every surface open -- which is what the probe needs, or it would prove nothing");

  section("1. Suspension alone");
  await clearContainment();
  {
    const { error } = await db
      .from("profiles")
      .update({ suspended_at: new Date().toISOString(), suspension_reason: "containment drill" })
      .eq("id", ids.seed);
    if (error) throw new Error(`suspend: ${error.message}`);
  }
  const susp = await measure();
  report("suspended_at set", susp, ["profile", "photoList", "photoSign", "photoBytes"]);
  note("❗ suspension closes discovery, interest, connection and messaging --");
  note("   and leaves the profile and every photograph byte reachable.");

  section("2. Suspension + an onboarding-stage demotion");
  await clearContainment();
  {
    const { error } = await db
      .from("profiles")
      .update({
        suspended_at: new Date().toISOString(),
        suspension_reason: "containment drill",
        onboarding_stage: "onboarding_started",
      })
      .eq("id", ids.seed);
    if (error) throw new Error(`demote: ${error.message}`);
  }
  const demoted = await measure();
  report("suspended + stage demoted", demoted, ["photoSign", "photoBytes"]);
  note("member_profile() gates on onboarding_stage, and member_photos() reaches the");
  note("profile through it, so demotion closes the profile and the photo LIST.");
  note("❗ The bytes are still reachable by anybody who already holds the path,");
  note("   and the path is `<profile id>/seed-N.jpg` -- guessable from an id.");

  section("3. ...plus a block from the seed against everybody  [works since 20261126120100]");
  //
  // ❗ THIS LAYER USED TO BE A DEAD END, and the correction is worth keeping in
  // view. The storage policy always checked `member_blocks` in both
  // directions -- but with an inline subquery, evaluated as the CALLING MEMBER,
  // and `member_blocks` RLS is `auth.uid() = blocker_id`. A row saying the seed
  // blocked this member was invisible to that member, so `not exists (...)` was
  // trivially true and the photograph was served anyway.
  //
  // `20261126120100_photograph_block_enforcement.sql` replaced that subquery
  // with `public.not_blocked(uuid)`, a `security definer` function that can see
  // a block row the caller does not own. Blocking is therefore a real
  // containment layer now, and this section asserts the new behaviour.
  {
    const { data: everyone } = await db
      .from("profiles")
      .select("id")
      .neq("id", ids.seed)
      .eq("onboarding_stage", "onboarding_completed");
    const rows = (everyone ?? []).map((p) => ({ blocker_id: ids.seed, blocked_id: p.id }));
    if (rows.length) {
      const { error } = await db.from("member_blocks").insert(rows);
      if (error) throw new Error(`blocks: ${error.message}`);
    }
    note(`${rows.length} block row(s) inserted, one per onboarded account`);
  }
  const blocked = await measure();
  report("suspended + demoted + blocked", blocked, []);
  note("every surface closed, including the photograph bytes.");
  note("Before 20261126120100 the last two lines read OPEN, and that was the");
  note("photograph-privacy defect: a block made BY an account did not withhold");
  note("its photographs from the account it had blocked.");
  await db.from("member_blocks").delete().eq("blocker_id", ids.seed);

  section("4. ...or rotating the photograph paths instead  [no longer required]");
  //
  // Kept, but demoted. Layer 3 now closes the bytes on its own, so this is no
  // longer the only thing that does -- it is the belt to that braces, and it
  // remains the one layer that works WITHOUT depending on a block row or on any
  // policy being correct, which is worth having if the policy is what is in
  // doubt.
  //
  // Not a deletion: each object is MOVED to a fresh name inside the same folder
  // and `profile_photos.storage_path` is updated to match, so the account's own
  // app is unaffected and the change is reversible. A path somebody recorded
  // earlier stops resolving, and the only surface that hands out the new one is
  // `member_photos()`, which layer 2 has already closed.
  {
    const { data: rows } = await db
      .from("profile_photos")
      .select("id, storage_path")
      .eq("profile_id", ids.seed);
    for (const row of rows ?? []) {
      const rotated = `${ids.seed}/contained-${Math.abs(hash(row.id))}.png`;
      const { error: mvErr } = await db.storage.from("profile-photos").move(row.storage_path, rotated);
      if (mvErr) throw new Error(`move: ${mvErr.message}`);
      const { error: rowErr } = await db
        .from("profile_photos")
        .update({ storage_path: rotated })
        .eq("id", row.id);
      if (rowErr) throw new Error(`storage_path: ${rowErr.message}`);
      rotatedPaths.push({ from: rotated, to: row.storage_path, id: row.id });
    }
    note(`${rotatedPaths.length} object(s) moved; the old path no longer resolves`);
  }
  const rotatedState = await measure();
  report("suspended + demoted + paths rotated", rotatedState, []);
  note("every surface closed, nothing deleted, and account_kind untouched.");

  section("5. What the real member keeps throughout");
  {
    const disc = await rpc(tokens.member, "discover_members", { max_results: 30 });
    const cards = disc.ok ? await disc.json() : [];
    ok(cards.some((c) => c.id === ids.other), "the control member is still discoverable");
    const prof = await rpc(tokens.member, "member_profile", { member_id: ids.other });
    ok(prof.ok && (await prof.json()).length === 1, "...and their profile still opens");
    ok((await signAs(tokens.member, paths.other)) < 300, "...and their photograph still signs");
  }

  section("6. Reversibility -- containment destroys nothing");
  {
    for (const r of rotatedPaths) {
      const { error } = await db.storage.from("profile-photos").move(r.from, r.to);
      if (error) throw new Error(`move back: ${error.message}`);
      await db.from("profile_photos").update({ storage_path: r.to }).eq("id", r.id);
    }
    await clearContainment();
    const restored = await measure();
    ok(
      restored.discovery && restored.profile && restored.photoBytes,
      "lifting every layer restores the seed exactly, with no row deleted",
    );
    const { count: photoRows } = await db
      .from("profile_photos")
      .select("*", { count: "exact", head: true })
      .eq("profile_id", ids.seed);
    ok(photoRows === 1, "the photograph row survived every layer", `rows=${photoRows}`);
    const { data: obj } = await db.storage.from("profile-photos").list(ids.seed);
    ok((obj ?? []).length === 1, "and so did the object", `objects=${(obj ?? []).length}`);
  }

  section("7. And the boundary itself still works, for comparison");
  {
    await clearContainment();
    const { error } = await db
      .from("profiles")
      .update({ account_kind: "demonstration" })
      .eq("id", ids.seed);
    if (error) throw new Error(`convert: ${error.message}`);
    const converted = await measure();
    report("account_kind = 'demonstration', nothing else", converted, []);
    note("isolation closes more than suspension does, with no data touched --");
    note("which is why containment is the FALLBACK and not the plan.");
  }

  // Leave nothing behind.
  for (const person of PEOPLE) {
    if (ids[person.key]) await db.auth.admin.deleteUser(ids[person.key]);
  }

  console.log(`\n${pass} passed, ${fail} failed.`);
  if (failures.length) {
    console.log("\nFailures:");
    for (const f of failures) console.log(`  - ${f}`);
  }
  process.exit(fail ? 1 : 0);
}

main().catch(async (e) => {
  console.error("\nPROBE ERROR:\n" + (e?.stack ?? e?.message ?? e));
  for (const person of PEOPLE) {
    if (ids[person.key]) await db.auth.admin.deleteUser(ids[person.key]).catch(() => {});
  }
  process.exit(3);
});
