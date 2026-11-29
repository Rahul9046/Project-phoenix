/**
 * Does blocking somebody actually stop them fetching your photographs?
 *
 * ❗ Until `20261126120100_photograph_block_enforcement.sql` it did not, in one
 * direction, and that direction is the one that matters.
 *
 * The `storage.objects` SELECT policy checked `member_blocks` in both
 * directions with an inline subquery. But a policy predicate is evaluated as
 * the CALLING MEMBER, and `member_blocks` RLS is
 * `(select auth.uid()) = blocker_id` -- a member may read only the blocks they
 * created. So the second branch,
 *
 *     b.blocked_id = auth.uid() and b.blocker_id = <the folder owner>
 *
 * could never match a row the caller was allowed to see. It was dead code.
 * The consequence:
 *
 *   A blocks B  ->  A cannot fetch B's photographs.      (worked)
 *   B blocks A  ->  A CAN STILL fetch B's photographs.   (the defect)
 *
 * The person who blocks is the person who wants to disappear, so the broken
 * direction was the whole point of the feature. Discovery and `member_profile`
 * were never affected -- they are `security definer` and can read every block
 * row -- which is why this stayed invisible: the blocked member cannot FIND the
 * path again, but one they already recorded went on working.
 *
 * Every assertion below is a live request through the same REST and Storage
 * APIs both clients use. Nothing is asserted about a SQL predicate alone,
 * because the defect was in how a predicate is evaluated rather than in how it
 * reads.
 *
 * Runs on BOTH schema shapes and says which: with content moderation absent
 * (what production has) and applied (what it will have).
 *
 * LOCAL ONLY, and not overridable. It creates auth users, uploads image bytes,
 * writes blocks and deletes an account.
 *
 *   npm run blocks:local
 */

import { createClient } from "@supabase/supabase-js";

import { isLocalTarget } from "./lib/probe-target.mjs";

const URL_BASE = process.env.SUPABASE_URL;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ANON = process.env.SUPABASE_ANON_KEY;

if (!URL_BASE || !SERVICE || !ANON) {
  console.error("Run `npm run blocks:local`, which resolves the local stack for you.");
  process.exit(1);
}
if (!isLocalTarget(URL_BASE)) {
  console.error(`\nREFUSING: ${URL_BASE} is not a local Supabase stack.`);
  console.error("This probe creates accounts, photographs, blocks, and deletes an account.");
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

const MOD_EMAIL = "blk-moderator@seed.local";

const PEOPLE = [
  // The pair the block is tested on. Compatible, so they can see each other.
  { key: "a", email: "blk-a@seed.local", first_name: "Arun", gender: "man", seeking: ["woman"] },
  { key: "b", email: "blk-b@seed.local", first_name: "Bina", gender: "woman", seeking: ["man"] },
  // A third member, never blocked, who must keep working throughout.
  { key: "c", email: "blk-c@seed.local", first_name: "Chitra", gender: "woman", seeking: ["man"] },
  // The other population.
  { key: "d", email: "blk-d@seed.local", first_name: "Dev", gender: "man", seeking: ["woman"], demo: true },
  { key: "e", email: "blk-e@seed.local", first_name: "Esha", gender: "woman", seeking: ["man"], demo: true },
  // A moderator, who must keep seeing everything.
  { key: "mod", email: MOD_EMAIL, first_name: "Asha", gender: "woman", seeking: ["man"] },
  // Deleted at the end, to prove a block does not outlive its account.
  { key: "del", email: "blk-del@seed.local", first_name: "Divya", gender: "woman", seeking: ["man"] },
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
  const signed = body?.signedURL ?? body?.signedUrl ?? null;
  return { status: r.status, signed };
}

/** Fetch a previously minted signed URL, with no session at all. */
const fetchSigned = (signed) =>
  fetch(`${URL_BASE}/storage/v1${signed}`).then((r) => r.status);

const anonDownload = (path) =>
  fetch(`${URL_BASE}/storage/v1/object/profile-photos/${path}`, {
    headers: { apikey: ANON, Authorization: `Bearer ${ANON}` },
  }).then((r) => r.status);

const anonSign = (path) =>
  fetch(`${URL_BASE}/storage/v1/object/sign/profile-photos/${path}`, {
    method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json" },
    body: JSON.stringify({ expiresIn: 3600 }),
  }).then((r) => r.status);

/** A member blocks another, through the route both clients use. */
const blockAs = (token, targetId, me) =>
  asMember(token, "/rest/v1/member_blocks", {
    method: "POST",
    body: JSON.stringify({ blocker_id: me, blocked_id: targetId }),
  }).then((r) => r.status);

let moderationPresent = false;

/**
 * The columns a moderation decision has to set together.
 *
 * `profile_photos_decision_is_attributed` requires a reviewer and a timestamp
 * for `approved`/`rejected` and forbids both for `pending`/`grandfathered`;
 * `profile_photos_rejection_reason_matches_state` requires a reason for
 * `rejected` and forbids one otherwise. Getting any of that wrong is refused by
 * a constraint before a policy is ever consulted -- which is how a probe ends
 * up asserting nothing.
 */
const moderationFields = (state) => ({
  moderation_state: state,
  moderated_at: state === "approved" || state === "rejected" ? new Date().toISOString() : null,
  moderated_by: state === "approved" || state === "rejected" ? ids.mod : null,
  rejection_reason: state === "rejected" ? "unclear" : null,
});

async function setup() {
  const { data: list } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
  for (const person of PEOPLE) {
    const existing = list?.users?.find((u) => u.email === person.email);
    if (existing) await db.auth.admin.deleteUser(existing.id);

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

    // Uploaded by the service role, so the object exists whatever the read
    // policies say. The probe is about reading, not uploading.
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

  // Which shape are we on?
  moderationPresent = (await db.from("profile_photos").select("moderation_state").limit(1)).error === null;
  if (moderationPresent) {
    // Approve everything, so this probe tests BLOCKS rather than the queue.
    const { error } = await db
      .from("profile_photos")
      .update(moderationFields("approved"))
      .in("profile_id", Object.values(ids));
    if (error) throw new Error(`approve: ${error.message}`);
  }

  const { error } = await db
    .from("ops_config")
    .upsert({ key: "moderation_admins", value: [MOD_EMAIL] }, { onConflict: "key" });
  if (error) throw new Error(`ops_config: ${error.message}`);
}

/**
 * Remove the fixtures, in an order that can actually succeed.
 *
 * ❗ On the moderation shape, deleting an account that has MODERATED a
 * photograph fails outright. `profile_photos.moderated_by` is
 * `on delete set null`, that referential action issues an UPDATE, and
 * `profile_photos_guard_moderation()` raises `photo moderation state is not
 * yours to set` because the cascade carries no JWT -- so `auth.role()` is
 * neither `service_role` nor a moderator. GoTrue's own connection is in the
 * same position, which is why the Admin API returns "Database error deleting
 * user".
 *
 * That is a real latent defect in `20261127100100_content_moderation.sql`, not
 * a quirk of this probe, and it is reported rather than fixed here. The probe
 * works around it by clearing the attribution first, through PostgREST as the
 * service role -- which the guard does allow.
 */
async function teardown() {
  const everyone = Object.values(ids).filter(Boolean);
  if (moderationPresent && everyone.length) {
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

async function wipeBlocks() {
  const { error } = await db.from("member_blocks").delete().in("blocker_id", Object.values(ids));
  if (error) throw new Error(`wipe blocks: ${error.message}`);
}

// ---------------------------------------------------------------------------

async function main() {
  await setup();
  console.log(
    `schema shape: content moderation is ${moderationPresent ? "APPLIED" : "ABSENT (production's shape today)"}\n`,
  );
  console.log("fixtures: A+B (the blocked pair), C (never blocked), D+E (demonstration),");
  console.log("          a moderator, and one account deleted at the end. One photograph each.\n");

  // =======================================================================
  section("1. Baseline, nobody blocked");
  await wipeBlocks();
  {
    ok((await downloadAs(tokens.a, paths.b)) < 300, "A can download B's photograph");
    ok((await signAs(tokens.a, paths.b)).status < 300, "A can sign B's photograph");
    ok((await downloadAs(tokens.b, paths.a)) < 300, "B can download A's photograph");
    ok((await downloadAs(tokens.a, paths.a)) < 300, "A can download its OWN photograph");
    ok((await signAs(tokens.a, paths.a)).status < 300, "...and sign it");
    ok((await downloadAs(tokens.mod, paths.b)) < 300, "a moderator can download B's photograph");
    ok((await anonDownload(paths.b)) >= 400, "an anonymous caller cannot download it", `status`);
    ok((await anonSign(paths.b)) >= 400, "...nor sign it");
  }

  // =======================================================================
  section("2. Account-kind isolation still holds (unchanged by this fix)");
  {
    ok((await downloadAs(tokens.d, paths.b)) >= 400, "a demonstration account cannot download a member's photograph");
    ok((await signAs(tokens.d, paths.b)).status >= 400, "...nor sign it");
    ok((await downloadAs(tokens.a, paths.d)) >= 400, "a member cannot download a demonstration account's photograph");
    ok((await signAs(tokens.a, paths.d)).status >= 400, "...nor sign it");
    ok((await downloadAs(tokens.d, paths.e)) < 300, "a demonstration account CAN download the other one's photograph");
  }

  // =======================================================================
  section("3. ❗ A blocks B -- the direction that already worked");
  await wipeBlocks();
  {
    const status = await blockAs(tokens.a, ids.b, ids.a);
    ok(status < 300, "A's block on B is recorded through the route the clients use", `http ${status}`);
    ok((await downloadAs(tokens.a, paths.b)) >= 400, "A (the blocker) cannot download B's photograph");
    ok((await signAs(tokens.a, paths.b)).status >= 400, "...nor sign it");
  }

  // =======================================================================
  section("4. ❗ ...and the direction that did NOT -- the blocked member reading the blocker");
  //
  // This is the defect. A has blocked B; B is the blocked party, so the block
  // row belongs to A and `member_blocks` RLS hides it from B entirely.
  {
    ok(
      (await downloadAs(tokens.b, paths.a)) >= 400,
      "B (the blocked party) cannot download A's photograph",
      "the inline block subquery cannot see a row it does not own",
    );
    ok(
      (await signAs(tokens.b, paths.a)).status >= 400,
      "...nor mint a new signed URL for it",
    );
    ok(
      (await rpc(tokens.b, "member_photos", { member_id: ids.a })).ok &&
        (await (await rpc(tokens.b, "member_photos", { member_id: ids.a })).json()).length === 0,
      "...and member_photos() hands B no path to try (this half always worked)",
    );
  }

  // =======================================================================
  section("5. The mirror: B blocks A");
  await wipeBlocks();
  {
    ok((await blockAs(tokens.b, ids.a, ids.b)) < 300, "B's block on A is recorded");
    ok((await downloadAs(tokens.b, paths.a)) >= 400, "B (the blocker) cannot download A's photograph");
    ok(
      (await downloadAs(tokens.a, paths.b)) >= 400,
      "A (the blocked party) cannot download B's photograph",
      "the same defect, the other way round",
    );
    ok((await signAs(tokens.a, paths.b)).status >= 400, "...nor sign it");
  }

  // =======================================================================
  section("6. A path learned BEFORE the block");
  //
  // The realistic attack. The blocked member recorded the path while they were
  // still allowed to see it, so nothing needs to be discovered afterwards.
  await wipeBlocks();
  {
    const listed = await rpc(tokens.a, "member_photos", { member_id: ids.b });
    const rows = listed.ok ? await listed.json() : [];
    const remembered = rows[0]?.storage_path ?? paths.b;
    ok(rows.length > 0, "A can list B's photographs while unblocked, and remembers a path");

    ok((await blockAs(tokens.b, ids.a, ids.b)) < 300, "B then blocks A");
    ok(
      (await downloadAs(tokens.a, remembered)) >= 400,
      "the remembered path no longer serves bytes to A",
      "this is what the defect left open",
    );
    ok((await signAs(tokens.a, remembered)).status >= 400, "...and cannot be signed either");
  }

  // =======================================================================
  section("7. A signed URL minted BEFORE the block -- the documented limitation");
  await wipeBlocks();
  {
    const { status, signed } = await signAs(tokens.a, paths.b);
    ok(status < 300 && signed, "A mints a signed URL for B's photograph while unblocked");
    ok((await fetchSigned(signed)) < 300, "...and it resolves");

    ok((await blockAs(tokens.b, ids.a, ids.b)) < 300, "B blocks A");

    const after = await fetchSigned(signed);
    note(`the already-issued signed URL still returns ${after} -- expected, and NOT fixed here`);
    ok(
      after < 300,
      "a signed URL issued before the block KEEPS WORKING until it expires",
      "if this ever fails, the signed-URL model changed and the docs need revisiting",
    );
    ok(
      (await signAs(tokens.a, paths.b)).status >= 400,
      "❗ but no NEW signed URL can be minted after the block",
    );
    note("both clients sign for 3600s, so the window is up to one hour. Nothing");
    note("recalls a URL already handed out, and nothing recalls a cached image.");
  }

  // =======================================================================
  section("8. An unblocked third member is unaffected throughout");
  {
    // Block still in place from section 7: B has blocked A.
    ok((await downloadAs(tokens.c, paths.a)) < 300, "C can still download A's photograph");
    ok((await downloadAs(tokens.c, paths.b)) < 300, "...and B's");
    ok((await downloadAs(tokens.a, paths.c)) < 300, "A can still download C's photograph");
    ok((await signAs(tokens.c, paths.b)).status < 300, "...and C can still sign B's");
    ok((await downloadAs(tokens.mod, paths.a)) < 300, "a moderator still sees A's photograph");
    ok((await downloadAs(tokens.mod, paths.b)) < 300, "...and B's, with the block in place");
  }

  // =======================================================================
  section("9. Blocks inside the demonstration population");
  await wipeBlocks();
  {
    ok((await blockAs(tokens.d, ids.e, ids.d)) < 300, "D blocks E");
    ok((await downloadAs(tokens.d, paths.e)) >= 400, "D cannot download E's photograph");
    ok(
      (await downloadAs(tokens.e, paths.d)) >= 400,
      "E cannot download D's photograph either",
      "block enforcement is not a member-only feature",
    );
    ok((await downloadAs(tokens.e, paths.e)) < 300, "E can still download its own");
  }

  // =======================================================================
  section("10. Unblocking restores exactly what was authorized, and nothing more");
  await wipeBlocks();
  {
    ok((await blockAs(tokens.b, ids.a, ids.b)) < 300, "B blocks A");
    ok((await downloadAs(tokens.a, paths.b)) >= 400, "A is refused");
    const { error } = await db
      .from("member_blocks")
      .delete()
      .eq("blocker_id", ids.b)
      .eq("blocked_id", ids.a);
    if (error) throw new Error(`unblock: ${error.message}`);
    ok((await downloadAs(tokens.a, paths.b)) < 300, "after unblocking, A can download B's photograph again");
    ok((await signAs(tokens.a, paths.b)).status < 300, "...and sign it");
    ok(
      (await downloadAs(tokens.a, paths.d)) >= 400,
      "but unblocking restores NOTHING across the account-kind boundary",
    );
    ok((await anonDownload(paths.b)) >= 400, "...and nothing to an anonymous caller");
  }

  // =======================================================================
  section("11. Account deletion");
  await wipeBlocks();
  {
    ok((await blockAs(tokens.del, ids.a, ids.del)) < 300, "the account about to be deleted blocks A");
    ok((await downloadAs(tokens.a, paths.del)) >= 400, "A is refused its photograph");

    const { error } = await db.auth.admin.deleteUser(ids.del);
    if (error) throw new Error(`delete: ${error.message}`);

    const { count: blocksLeft } = await db
      .from("member_blocks")
      .select("*", { count: "exact", head: true })
      .or(`blocker_id.eq.${ids.del},blocked_id.eq.${ids.del}`);
    ok(blocksLeft === 0, "the block row went with the account (FK cascade)", `left=${blocksLeft}`);

    const { count: profileLeft } = await db
      .from("profiles")
      .select("*", { count: "exact", head: true })
      .eq("id", ids.del);
    ok(profileLeft === 0, "and so did the profile");

    ok(
      (await downloadAs(tokens.a, paths.del)) >= 400,
      "a deleted account's photograph is still refused -- may_meet fails closed on a missing profile",
    );
    ok((await downloadAs(tokens.a, paths.c)) < 300, "and A's ordinary access is unharmed");
  }

  // =======================================================================
  if (moderationPresent) {
    section("12. Moderation states, with blocks in place");
    await wipeBlocks();
    {
      const setState = async (key, state) => {
        const { error } = await db
          .from("profile_photos")
          .update(moderationFields(state))
          .eq("profile_id", ids[key]);
        if (error) throw new Error(`${key} -> ${state}: ${error.message}`);
      };

      await setState("b", "pending");
      ok((await downloadAs(tokens.a, paths.b)) >= 400, "a PENDING photograph is refused to another member");
      ok((await downloadAs(tokens.b, paths.b)) < 300, "...but its owner still sees it");
      ok((await downloadAs(tokens.mod, paths.b)) < 300, "...and so does a moderator");

      await setState("b", "rejected");
      ok((await downloadAs(tokens.a, paths.b)) >= 400, "a REJECTED photograph is refused to another member");
      ok((await downloadAs(tokens.b, paths.b)) < 300, "...but its owner still sees it");

      await setState("b", "grandfathered");
      ok((await downloadAs(tokens.a, paths.b)) < 300, "a GRANDFATHERED photograph is visible to an eligible member");
      ok((await blockAs(tokens.b, ids.a, ids.b)) < 300, "B blocks A");
      ok(
        (await downloadAs(tokens.a, paths.b)) >= 400,
        "❗ ...and a grandfathered photograph then respects the block",
      );
      await wipeBlocks();

      await setState("b", "approved");
      ok((await downloadAs(tokens.a, paths.b)) < 300, "an APPROVED photograph is visible to an eligible member");
      ok((await blockAs(tokens.b, ids.a, ids.b)) < 300, "B blocks A again");
      ok(
        (await downloadAs(tokens.a, paths.b)) >= 400,
        "❗ ...and an approved photograph respects the block too",
      );
      ok(
        (await downloadAs(tokens.d, paths.b)) >= 400,
        "...while account-kind isolation also survives moderation",
      );
      await wipeBlocks();
    }

  } else {
    section("12. Moderation is absent on this shape");
    note("pending/rejected/approved/grandfathered states are not testable here;");
    note("re-run this probe after applying 20261127100100 -- the runner does both.");
  }

  await teardown();

  console.log(`\n${pass} passed, ${fail} failed.`);
  if (failures.length) {
    console.log("\nFailures:");
    for (const f of failures) console.log(`  - ${f}`);
  }
  console.log(
    `\nSchema shape: content moderation ${moderationPresent ? "APPLIED" : "ABSENT"}. ` +
      "Every assertion above is a live Storage or REST request.",
  );
  process.exit(fail ? 1 : 0);
}

main().catch(async (e) => {
  console.error("\nPROBE ERROR:\n" + (e?.stack ?? e?.message ?? e));
  await teardown().catch(() => {});
  process.exit(3);
});
