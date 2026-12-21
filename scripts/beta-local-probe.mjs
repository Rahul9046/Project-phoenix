/**
 * Does the beta rewards programme actually behave the way it reads?
 *
 * Run through `npm run beta:local`, which resolves the local stack and strips
 * the remote escape hatch from this process's environment. There is no
 * override and no way to point this at production: it creates accounts,
 * registers them for a campaign, forges timestamps, uploads an image, grants a
 * complimentary subscription and deletes everything it made.
 *
 * ---------------------------------------------------------------------------
 * Why a runtime probe and not more structural checks
 * ---------------------------------------------------------------------------
 * `npm run security:invariants` reads the migrations and asserts that the
 * shape is right. It cannot tell whether a policy refuses a real request, and
 * this repository has shipped a client-side auth guard and a dead drag handler
 * that passed every static check while broken. Everything below needs a
 * running Postgres, a real JWT, and in two places several sockets open at
 * once.
 *
 * ---------------------------------------------------------------------------
 * The six things no static check could have reached
 * ---------------------------------------------------------------------------
 *
 *   1. ❗ THE PROMISE THAT REQUIREMENTS CANNOT BE TIGHTENED UNDER SOMEBODY.
 *      §5 registers a participant, then edits the campaign in both directions
 *      and reads `beta_agreed_terms` back each time. A snapshot that was
 *      merely stored and never compared would pass a structural check and fail
 *      here the moment the campaign got stricter.
 *
 *   2. ❗ THE PARTICIPANT LIMIT UNDER CONCURRENCY. `beta_register` takes a row
 *      lock on the campaign BEFORE counting. §4 fires six simultaneous
 *      registrations at a campaign with a limit of two and counts the rows --
 *      the same shape of race that `record_session_open` lost in December,
 *      where an `if exists then insert` produced three rows from eight calls.
 *
 *   3. ❗ TWO MODERATORS DECIDING ONE REWARD AT ONCE. §8 fires an approve and
 *      a decline together and requires exactly one decision to stand, with its
 *      author recorded.
 *
 *   4. ❗ THAT CLOSING REGISTRATION DOES NOT CLOSE THE PROGRAMME. §6 closes
 *      the campaign and then requires an already-registered participant to be
 *      able to report a step and submit feedback.
 *
 *   5. ❗ THE INDIAN DAY. "Three distinct days" and "fourteen days of testing"
 *      are counted in Asia/Kolkata. §7 backdates a start date and forges
 *      submission timestamps either side of an IST midnight, so the boundary
 *      is measured rather than read.
 *
 *   6. ❗ THAT APPROVAL GRANTS NOTHING. §9 approves a reward and asserts no
 *      subscription and no payment row exist, then turns the ops_config switch
 *      on, activates, and asserts a subscription with provider `none` exists
 *      and `payments` is still empty. A reward must never appear in the sales
 *      figures.
 *
 * Every member request below goes through PostgREST with a real member JWT.
 * The service role is used only for fixtures and for the places that need to
 * forge a timestamp or read a column no member can.
 */

import { createClient } from "@supabase/supabase-js";

import { isLocalTarget } from "./lib/probe-target.mjs";

const URL_BASE = process.env.SUPABASE_URL;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ANON = process.env.SUPABASE_ANON_KEY;

if (!URL_BASE || !SERVICE || !ANON) {
  console.error("Run `npm run beta:local`, which resolves the local stack for you.");
  process.exit(1);
}
if (!isLocalTarget(URL_BASE)) {
  console.error(`\nREFUSING: ${URL_BASE} is not a local Supabase stack.`);
  console.error("This probe creates accounts, grants a complimentary subscription");
  console.error("and deletes several accounts. There is deliberately no override.\n");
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

/* ------------------------------------------------------------------------ */
/* Fixtures                                                                   */
/* ------------------------------------------------------------------------ */
//
// Everybody is 1988 and in one city, because nothing here is about discovery.
// Seven accounts, each doing one job, so a failure names a cause:
//
//   tester     the ordinary participant: registration, steps, feedback, reward
//   second     a second participant, for duplicate and privacy assertions
//   racerA..D  fresh accounts used only by §4's concurrency burst, so the row
//              count there cannot be contaminated by anybody else
//   outsider   registers for nothing; used for "a member cannot read another
//              member's registration" and for the unauthorised-admin calls
//   moderator  on the ops_config allowlist for the length of this run
//   demo       an account converted to `demonstration`, which must be refused
//   suspended  a suspended account, which must be refused

const PEOPLE = [
  { key: "tester", name: "Tara" },
  { key: "second", name: "Sunil" },
  { key: "outsider", name: "Omar" },
  { key: "moderator", name: "Meera" },
  { key: "demo", name: "Deepa" },
  { key: "suspended", name: "Suresh" },
  { key: "racerA", name: "Ravi" },
  { key: "racerB", name: "Rhea" },
  { key: "racerC", name: "Rakesh" },
  { key: "racerD", name: "Ritu" },
  { key: "racerE", name: "Rina" },
  { key: "racerF", name: "Rohan" },
];

const ids = {};
const tokens = {};
let city = null;
let campaignId = null;
let originalAdmins = null;
/** How many registrations exist, set by §4 and read by §10. */
let registered = 0;

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  "base64",
);

const emailFor = (key) => `beta-${key.toLowerCase()}@seed.local`;
const playEmailFor = (key) => `beta.${key.toLowerCase()}@gmail.test`;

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

async function rpc(token, name, body = {}) {
  const response = token
    ? await asMember(token, `/rest/v1/rpc/${name}`, {
        method: "POST",
        body: JSON.stringify(body),
      })
    : await asVisitor(`/rest/v1/rpc/${name}`, {
        method: "POST",
        body: JSON.stringify(body),
      });

  let payload = null;
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }
  return { status: response.status, body: payload };
}

/** Did this call fail with this exact raised code? */
function raised(result, code) {
  const message = JSON.stringify(result.body ?? "");
  return result.status >= 400 && message.includes(code);
}

const IST_OFFSET_MINUTES = 5 * 60 + 30;

/** Today's date in Asia/Kolkata, as `YYYY-MM-DD`. */
function istToday() {
  const now = new Date();
  const shifted = new Date(now.getTime() + IST_OFFSET_MINUTES * 60_000);
  return shifted.toISOString().slice(0, 10);
}

/** `YYYY-MM-DD`, `n` days before today in Asia/Kolkata. */
function istDaysAgo(n) {
  const now = new Date();
  const shifted = new Date(now.getTime() + IST_OFFSET_MINUTES * 60_000 - n * 86_400_000);
  return shifted.toISOString().slice(0, 10);
}

/** Set the current campaign's columns directly. Fixtures only. */
async function setCampaign(patch) {
  const { error } = await db.from("beta_campaigns").update(patch).eq("id", campaignId);
  if (error) throw new Error(`campaign update: ${error.message}`);
}

/** Open the window around now, so the phase is `open`. */
const WINDOW_OPEN = () => ({
  status: "open",
  registration_opens_at: new Date(Date.now() - 86_400_000).toISOString(),
  registration_closes_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
  testing_start_deadline: new Date(Date.now() + 32 * 86_400_000).toISOString(),
  final_feedback_deadline: new Date(Date.now() + 60 * 86_400_000).toISOString(),
});

async function participantOf(key) {
  const { data } = await db
    .from("beta_participants")
    .select("*")
    .eq("profile_id", ids[key])
    .maybeSingle();
  return data;
}

async function cleanup() {
  for (const key of Object.keys(ids)) {
    await db.storage.from("beta-screenshots").remove([`${ids[key]}/shot.png`]);
    await db.from("product_events").delete().eq("actor", ids[key]);
    await db.auth.admin.deleteUser(ids[key]).catch(() => {});
  }
  if (originalAdmins !== null) {
    await db
      .from("ops_config")
      .update({ value: originalAdmins })
      .eq("key", "moderation_admins");
  }
  await db
    .from("ops_config")
    .update({ value: false })
    .eq("key", "beta_rewards_activation_enabled");
}

async function seed() {
  const { data: cities, error: cityError } = await db
    .from("cities")
    .select("id, name")
    .eq("name", "Pune")
    .eq("is_active", true)
    .limit(1);
  if (cityError) throw new Error(`cities: ${cityError.message}`);
  city = cities?.[0];
  if (!city) throw new Error("the city dataset is missing Pune");

  const { data: campaign, error: campaignError } = await db
    .from("beta_campaigns")
    .select("id, slug, status")
    .eq("is_current", true)
    .maybeSingle();
  if (campaignError) throw new Error(`campaign: ${campaignError.message}`);
  if (!campaign) throw new Error("no current campaign -- is the migration applied?");
  campaignId = campaign.id;

  const { data: users } = await db.auth.admin.listUsers({ perPage: 1000 });
  const existing = new Map((users?.users ?? []).map((u) => [u.email, u.id]));

  for (const person of PEOPLE) {
    const email = emailFor(person.key);
    const already = existing.get(email);
    if (already) await db.auth.admin.deleteUser(already).catch(() => {});

    const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true });
    if (error) throw new Error(`${email}: ${error.message}`);
    ids[person.key] = data.user.id;
  }

  for (const person of PEOPLE) {
    const { error } = await db
      .from("profiles")
      .update({
        first_name: person.name,
        gender: "woman",
        seeking: ["man"],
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

  await db.from("profiles").update({ account_kind: "demonstration" }).eq("id", ids.demo);
  await db
    .from("profiles")
    .update({ suspended_at: new Date().toISOString(), suspension_reason: "probe" })
    .eq("id", ids.suspended);

  /*
   * The moderator, added to the allowlist for the length of this run and
   * restored in `cleanup`. `is_moderator()` reads `ops_config`, so there is no
   * other way to have one -- and hardcoding a real operator's address into a
   * probe would make the probe a second place that decides who may moderate.
   */
  const { data: config } = await db
    .from("ops_config")
    .select("value")
    .eq("key", "moderation_admins")
    .maybeSingle();
  originalAdmins = config?.value ?? [];
  await db
    .from("ops_config")
    .update({ value: [...(originalAdmins ?? []), emailFor("moderator")] })
    .eq("key", "moderation_admins");

  // Clear anything a previous run left on the campaign.
  await db.from("beta_participants").delete().eq("campaign_id", campaignId);
  await db.from("beta_announcements").delete().eq("campaign_id", campaignId);
  await db
    .from("ops_config")
    .update({ value: false })
    .eq("key", "beta_rewards_activation_enabled");
}

/* ------------------------------------------------------------------------ */

async function main() {
  await seed();
  note(`campaign ${campaignId}`);

  /*
   * What the fixtures already wrote, so §15 can tell the feature's events
   * from onboarding's. Signup and onboarding each fire a trigger.
   */
  const { count: baselineEvents } = await db
    .from("product_events")
    .select("id", { count: "exact", head: true })
    .eq("actor", ids.tester);
  note(`${baselineEvents} product event(s) written by the fixtures`);

  // ---------------------------------------------------------------------
  section("§1  A draft campaign announces nothing");
  // ---------------------------------------------------------------------

  await setCampaign({ status: "draft" });

  {
    const visitor = await rpc(null, "beta_public_campaign");
    ok(
      visitor.status === 200 && Array.isArray(visitor.body) && visitor.body.length === 0,
      "a visitor sees no campaign while it is a draft",
      `status ${visitor.status}, ${JSON.stringify(visitor.body).slice(0, 120)}`,
    );
  }

  {
    const read = await asVisitor(
      "/rest/v1/beta_campaigns?select=id,status&limit=5",
    );
    const rows = await read.json().catch(() => null);
    ok(
      read.status === 200 && Array.isArray(rows) && rows.length === 0,
      "❗ a draft is invisible through PostgREST too, not only through the function",
      `status ${read.status}, ${JSON.stringify(rows).slice(0, 120)}`,
    );
  }

  {
    const attempt = await rpc(tokens.tester, "beta_register", {
      p_play_email: playEmailFor("tester"),
      p_android: true,
      p_adult: true,
      p_india: true,
      p_terms_version: "2026-12-21",
    });
    ok(
      raised(attempt, "beta_registration_not_open"),
      "registration is refused while the campaign is a draft",
      `status ${attempt.status}`,
    );
  }

  // ---------------------------------------------------------------------
  section("§2  The phase comes from the status and the clock together");
  // ---------------------------------------------------------------------

  await setCampaign({
    ...WINDOW_OPEN(),
    registration_opens_at: new Date(Date.now() + 86_400_000).toISOString(),
  });

  {
    const visitor = await rpc(null, "beta_public_campaign");
    const row = Array.isArray(visitor.body) ? visitor.body[0] : null;
    ok(row?.phase === "upcoming", "an open campaign before its window reads `upcoming`", String(row?.phase));

    const attempt = await rpc(tokens.tester, "beta_register", {
      p_play_email: playEmailFor("tester"),
      p_android: true,
      p_adult: true,
      p_india: true,
      p_terms_version: row?.terms_version ?? "x",
    });
    ok(
      raised(attempt, "beta_registration_not_open"),
      "❗ and refuses registrations, though its status says open",
    );
  }

  await setCampaign(WINDOW_OPEN());

  let termsVersion = "2026-12-21";
  {
    const visitor = await rpc(null, "beta_public_campaign");
    const row = Array.isArray(visitor.body) ? visitor.body[0] : null;
    termsVersion = row?.terms_version ?? termsVersion;
    ok(row?.phase === "open", "inside the window it reads `open`", String(row?.phase));

    ok(
      row !== null && !("play_optin_url" in row) && !("instructions_note" in row),
      "❗ the public read withholds the Play opt-in URL and the operator note",
      Object.keys(row ?? {}).join(","),
    );
  }

  {
    await setCampaign({ play_optin_url: "https://play.google.com/apps/testing/app.eraya" });
    const read = await asVisitor("/rest/v1/beta_campaigns?select=play_optin_url&limit=1");
    const body = await read.text();
    /*
     * ❗ Asserted on the status AND on the absence of the value, because a
     * check on the status alone would pass against a 200 that happened to
     * return an empty array -- and this repository's rule is to assert on a
     * parsed value rather than on a string missing from a response.
     *
     * This failed when it was first run: the migration granted SELECT on the
     * whole table and PostgREST handed the opt-in URL to an anonymous caller,
     * because a function withholding a column does nothing about a direct
     * table read. The grant is column-level now.
     */
    ok(
      read.status >= 400 && !body.includes("play.google.com"),
      "❗ and a direct PostgREST select of that column is refused by the column grant",
      `status ${read.status}, body ${body.slice(0, 80)}`,
    );
  }

  await setCampaign({
    registration_closes_at: new Date(Date.now() - 3600_000).toISOString(),
    testing_start_deadline: new Date(Date.now() + 86_400_000).toISOString(),
    final_feedback_deadline: new Date(Date.now() + 60 * 86_400_000).toISOString(),
  });
  {
    const visitor = await rpc(null, "beta_public_campaign");
    const row = Array.isArray(visitor.body) ? visitor.body[0] : null;
    ok(row?.phase === "closed", "past its window it reads `closed`, whatever the status says");
  }

  await setCampaign({ status: "paused", ...WINDOW_OPEN(), status: "paused" });
  {
    const visitor = await rpc(null, "beta_public_campaign");
    const row = Array.isArray(visitor.body) ? visitor.body[0] : null;
    ok(row?.phase === "paused", "paused reads `paused` even inside the window");
  }

  await setCampaign(WINDOW_OPEN());

  // ---------------------------------------------------------------------
  section("§3  Registering, and the five ways it is refused");
  // ---------------------------------------------------------------------

  {
    const result = await rpc(tokens.tester, "beta_register", {
      p_play_email: ` ${playEmailFor("tester").toUpperCase()} `,
      p_android: true,
      p_adult: true,
      p_india: true,
      p_terms_version: termsVersion,
    });
    ok(result.status === 200 && typeof result.body === "string", "a member registers", `status ${result.status}`);

    const row = await participantOf("tester");
    ok(
      row?.play_email === playEmailFor("tester"),
      "❗ the Play address is normalised, so the uniqueness promise is about the account",
      String(row?.play_email),
    );
    ok(
      row?.agreed_min_testing_days === 14 &&
        row?.agreed_min_interim_days === 3 &&
        row?.agreed_reward_months === 12,
      "the requirements are snapshot onto the row at registration",
      JSON.stringify({
        d: row?.agreed_min_testing_days,
        i: row?.agreed_min_interim_days,
        r: row?.agreed_reward_months,
      }),
    );
  }

  {
    const again = await rpc(tokens.tester, "beta_register", {
      p_play_email: "someone.else@gmail.test",
      p_android: true,
      p_adult: true,
      p_india: true,
      p_terms_version: termsVersion,
    });
    ok(raised(again, "beta_already_registered"), "the same member cannot register twice");
  }

  {
    const clash = await rpc(tokens.second, "beta_register", {
      p_play_email: playEmailFor("tester"),
      p_android: true,
      p_adult: true,
      p_india: true,
      p_terms_version: termsVersion,
    });
    ok(
      raised(clash, "beta_play_email_taken"),
      "❗ a second Eraya account cannot claim the same Google address",
    );
  }

  {
    const unticked = await rpc(tokens.second, "beta_register", {
      p_play_email: playEmailFor("second"),
      p_android: true,
      p_adult: false,
      p_india: true,
      p_terms_version: termsVersion,
    });
    ok(raised(unticked, "beta_confirmations_required"), "a missing confirmation is refused");
  }

  {
    const bad = await rpc(tokens.second, "beta_register", {
      p_play_email: "not-an-address",
      p_android: true,
      p_adult: true,
      p_india: true,
      p_terms_version: termsVersion,
    });
    ok(raised(bad, "beta_play_email_invalid"), "an address that is not one is refused");
  }

  {
    const stale = await rpc(tokens.second, "beta_register", {
      p_play_email: playEmailFor("second"),
      p_android: true,
      p_adult: true,
      p_india: true,
      p_terms_version: "1999-01-01",
    });
    ok(
      raised(stale, "beta_terms_version_mismatch"),
      "❗ a stale tab cannot record an acceptance of terms nobody saw",
    );
  }

  {
    const demo = await rpc(tokens.demo, "beta_register", {
      p_play_email: playEmailFor("demo"),
      p_android: true,
      p_adult: true,
      p_india: true,
      p_terms_version: termsVersion,
    });
    ok(raised(demo, "beta_not_a_member_account"), "a demonstration account cannot take part");
  }

  {
    const suspended = await rpc(tokens.suspended, "beta_register", {
      p_play_email: playEmailFor("suspended"),
      p_android: true,
      p_adult: true,
      p_india: true,
      p_terms_version: termsVersion,
    });
    ok(raised(suspended, "beta_account_suspended"), "a suspended account cannot take part");
  }

  {
    const anon = await rpc(null, "beta_register", {
      p_play_email: "anon@gmail.test",
      p_android: true,
      p_adult: true,
      p_india: true,
      p_terms_version: termsVersion,
    });
    ok(anon.status === 401 || anon.status === 403, "anon cannot register at all", `status ${anon.status}`);
  }

  // Second registers properly, for the privacy assertions below.
  {
    const result = await rpc(tokens.second, "beta_register", {
      p_play_email: playEmailFor("second"),
      p_android: true,
      p_adult: true,
      p_india: true,
      p_terms_version: termsVersion,
    });
    ok(result.status === 200, "a second member registers", `status ${result.status}`);
  }

  // ---------------------------------------------------------------------
  section("§4  The participant limit, under six simultaneous registrations");
  // ---------------------------------------------------------------------
  //
  // ❗ `beta_register` locks the campaign row and then counts inside the lock.
  // The counting-then-locking version of this passes every structural check
  // and over-admits here.
  //
  // ONE free place, and FOUR rounds. Both numbers are corrections, and the
  // reason each was needed is worth recording because the first two versions
  // of this section were assertions that measured nothing:
  //
  //   TWO free places was not enough. With six racers against a limit of two,
  //   a function that counts before it locks admitted three -- one over -- on
  //   some runs and exactly two on others, because only some of the six reach
  //   the count before the first commits. One free place makes ANY two
  //   concurrent counts an over-admission.
  //
  //   ONE ROUND was not enough either. Measured directly against the mutated
  //   function, three consecutive runs admitted 1, 6 and 4 of six -- so a
  //   single round misses the defect about one time in three. The arrival
  //   pattern depends on how many PostgREST connections happen to be open,
  //   which nothing here controls.
  //
  // Four rounds makes the miss rate roughly one in eighty while costing a
  // quarter of a second. Under the real function every round admits exactly
  // one, because the lock guarantees it rather than because the timing was
  // kind -- which is the difference this section exists to measure.

  {
    const racers = ["racerA", "racerB", "racerC", "racerD", "racerE", "racerF"];
    const before = 2; // tester and second
    await setCampaign({ participant_limit: before + 1 });

    const rounds = [];

    for (let round = 0; round < 4; round += 1) {
      // Everyone but the two from §3, so each round starts with one free place.
      await db
        .from("beta_participants")
        .delete()
        .in("profile_id", racers.map((key) => ids[key]));

      /*
       * The pool is warmed first. PostgREST opens database connections
       * lazily, and six `fetch` calls against a cold pool are answered by one
       * or two connections and therefore run in series -- which makes a
       * broken implementation look correct. Six concurrent reads of a
       * function that touches nothing open six connections, and are discarded.
       */
      await Promise.all(racers.map(() => rpc(null, "beta_public_campaign")));

      const results = await Promise.all(
        racers.map((key) =>
          rpc(tokens[key], "beta_register", {
            p_play_email: playEmailFor(key),
            p_android: true,
            p_adult: true,
            p_india: true,
            p_terms_version: termsVersion,
          }),
        ),
      );

      const { count } = await db
        .from("beta_participants")
        .select("id", { count: "exact", head: true })
        .eq("campaign_id", campaignId);

      rounds.push({
        accepted: results.filter((r) => r.status === 200).length,
        refused: results.filter((r) => raised(r, "beta_campaign_full")).length,
        rows: count,
      });
    }

    note(
      `four bursts of six against one free place: ${rounds
        .map((r) => `${r.accepted}/${r.rows}`)
        .join("  ")}  (accepted/rows, limit ${before + 1})`,
    );

    ok(
      rounds.every((r) => r.accepted === 1),
      "exactly one of the six is accepted, every time",
      rounds.map((r) => r.accepted).join(","),
    );
    ok(
      rounds.every((r) => r.refused === 5),
      "and the other five are told the campaign is full",
      rounds.map((r) => r.refused).join(","),
    );
    ok(
      rounds.every((r) => r.rows === before + 1),
      "❗ the table never holds more rows than the limit allows",
      rounds.map((r) => r.rows).join(","),
    );

    /*
     * §10 counts against this rather than against a literal. The number of
     * participants is decided by the bursts above, and hardcoding it meant
     * that changing the limit broke four administration assertions that have
     * nothing to do with limits.
     */
    registered = rounds[rounds.length - 1].rows;

    const visitor = await rpc(null, "beta_public_campaign");
    const row = Array.isArray(visitor.body) ? visitor.body[0] : null;
    ok(row?.spaces_left === 0, "and the public page reports no places left", String(row?.spaces_left));
  }

  await setCampaign({ participant_limit: null });
  {
    const visitor = await rpc(null, "beta_public_campaign");
    const row = Array.isArray(visitor.body) ? visitor.body[0] : null;
    ok(row?.spaces_left === null, "clearing the limit reports unlimited rather than a number");
  }

  // ---------------------------------------------------------------------
  section("§5  A campaign edit can relax a requirement and cannot tighten one");
  // ---------------------------------------------------------------------

  const testerRow = await participantOf("tester");

  async function agreed() {
    const { data, error } = await db.rpc("beta_agreed_terms", {
      p_participant: testerRow.id,
    });
    if (error) throw new Error(`agreed terms: ${error.message}`);
    return data;
  }

  {
    await setCampaign({ min_testing_days: 30, min_interim_feedback_days: 10 });
    const terms = await agreed();
    ok(
      terms.min_testing_days === 14 && terms.min_interim_days === 3,
      "❗ tightening the testing and feedback requirements reaches nobody already registered",
      JSON.stringify(terms),
    );
  }

  {
    await setCampaign({ min_testing_days: 7, min_interim_feedback_days: 1 });
    const terms = await agreed();
    ok(
      terms.min_testing_days === 7 && terms.min_interim_days === 1,
      "relaxing them reaches everybody, including people who registered earlier",
      JSON.stringify(terms),
    );
    await setCampaign({ min_testing_days: 14, min_interim_feedback_days: 3 });
  }

  {
    await setCampaign({ reward_months: 6 });
    let terms = await agreed();
    ok(terms.reward_months === 12, "❗ shortening the reward cannot shorten one already agreed");

    await setCampaign({ reward_months: 18 });
    terms = await agreed();
    ok(terms.reward_months === 18, "lengthening it reaches everybody");
    await setCampaign({ reward_months: 12 });
  }

  {
    /*
     * The whole sequence moves, not just the final deadline. The table's
     * `beta_campaigns_dates_ordered` constraint requires registration to close
     * on or before the testing deadline, so pulling the end forward without
     * pulling the window in is refused — which is the constraint doing its job
     * and not something to work around with a looser check.
     */
    const earlier = new Date(Date.now() + 5 * 86_400_000).toISOString();
    await setCampaign({
      registration_closes_at: new Date(Date.now() + 86_400_000 / 2).toISOString(),
      testing_start_deadline: new Date(Date.now() + 86_400_000).toISOString(),
      final_feedback_deadline: earlier,
    });
    const terms = await agreed();
    ok(
      new Date(terms.final_deadline).getTime() > new Date(earlier).getTime(),
      "❗ pulling the deadline forward leaves an existing participant with the later one",
      `${terms.final_deadline} vs ${earlier}`,
    );
    await setCampaign(WINDOW_OPEN());
  }

  {
    await setCampaign({ final_feedback_required: false });
    const terms = await agreed();
    ok(terms.final_feedback_required === false, "dropping the final write-up relaxes it for everybody");
    await setCampaign({ final_feedback_required: true });
  }

  // ---------------------------------------------------------------------
  section("§6  Closing registration does not close the programme");
  // ---------------------------------------------------------------------

  await setCampaign({ status: "closed" });

  {
    const step = await rpc(tokens.tester, "beta_report_step", { p_step: "enrolled" });
    ok(step.status === 200, "❗ an existing participant can still report enrolment", `status ${step.status}`);

    const feedback = await rpc(tokens.tester, "beta_submit_feedback", {
      p_kind: "interim",
      p_category: "install_login",
      p_description: "The opt-in link opened fine and the install took about a minute.",
    });
    ok(feedback.status === 200, "❗ and can still submit feedback", `status ${feedback.status}`);

    const newcomer = await rpc(tokens.outsider, "beta_register", {
      p_play_email: playEmailFor("outsider"),
      p_android: true,
      p_adult: true,
      p_india: true,
      p_terms_version: termsVersion,
    });
    ok(raised(newcomer, "beta_registration_not_open"), "but nobody new may join");
  }

  await setCampaign(WINDOW_OPEN());

  // ---------------------------------------------------------------------
  section("§7  The testing clock, counted in Indian days");
  // ---------------------------------------------------------------------

  {
    const first = await rpc(tokens.tester, "beta_report_step", { p_step: "installed" });
    ok(first.status === 200, "reporting an install is accepted");

    let row = await participantOf("tester");
    ok(
      row?.testing_started_on === istToday() && row?.testing_start_source === "self_reported",
      "it starts the clock today, in Asia/Kolkata, as a self-report",
      `${row?.testing_started_on} / ${row?.testing_start_source}`,
    );

    // Backdate, then report again. A second press must not restart anybody.
    await db
      .from("beta_participants")
      .update({ testing_started_on: istDaysAgo(5) })
      .eq("id", testerRow.id);

    await rpc(tokens.tester, "beta_report_step", { p_step: "installed" });
    row = await participantOf("tester");
    ok(
      row?.testing_started_on === istDaysAgo(5),
      "❗ a second install report does not restart the fourteen days",
      String(row?.testing_started_on),
    );
  }

  {
    // Day 13 of 14 is not complete; day 14 is. Counted inclusively, so a
    // start 13 days ago is the fourteenth day today.
    await db
      .from("beta_participants")
      .update({ testing_started_on: istDaysAgo(12) })
      .eq("id", testerRow.id);

    let { data: state } = await db.rpc("beta_participant_state", {
      p_participant: testerRow.id,
    });
    ok(
      state.testing.days_done === 13 && state.testing.complete === false,
      "thirteen days in is day 13 and not complete",
      JSON.stringify(state.testing),
    );

    await db
      .from("beta_participants")
      .update({ testing_started_on: istDaysAgo(13) })
      .eq("id", testerRow.id);

    ({ data: state } = await db.rpc("beta_participant_state", {
      p_participant: testerRow.id,
    }));
    ok(
      state.testing.days_done === 14 && state.testing.complete === true,
      "❗ the fourteenth day completes the period, counted inclusively",
      JSON.stringify(state.testing),
    );
  }

  // ---------------------------------------------------------------------
  section("§8  Feedback: the floor, the rate limit, the distinct days");
  // ---------------------------------------------------------------------

  {
    const short = await rpc(tokens.tester, "beta_submit_feedback", {
      p_kind: "interim",
      p_category: "messaging",
      p_description: "broken",
    });
    ok(short.status >= 400, "a seven-character report is refused by the table's own check", `status ${short.status}`);

    const wrong = await rpc(tokens.tester, "beta_submit_feedback", {
      p_kind: "interim",
      p_category: "not_a_category",
      p_description: "This category does not exist and the insert must be refused.",
    });
    ok(wrong.status >= 400, "a category outside the list is refused");

    const fast = await rpc(tokens.tester, "beta_submit_feedback", {
      p_kind: "interim",
      p_category: "performance",
      p_description: "Scrolling the discovery deck stutters on an older phone.",
    });
    ok(
      raised(fast, "beta_feedback_too_fast"),
      "❗ two submissions twenty seconds apart are rate limited",
      `status ${fast.status}`,
    );
  }

  {
    /*
     * Distinct DAYS, not submissions. Three rows on one day is one day, and
     * the requirement counts `submitted_on` -- which is generated from
     * `submitted_at` in Asia/Kolkata and cannot be passed by a caller.
     */
    await db.from("beta_feedback").delete().eq("participant_id", testerRow.id);

    const rows = [
      { day: 4, text: "Could not tell which photograph was waiting to be looked at." },
      { day: 4, text: "The same screen again, with a second thing I noticed on it." },
      { day: 3, text: "Signing in with the six digit code took three tries." },
    ];
    for (const row of rows) {
      const at = new Date(Date.now() - row.day * 86_400_000).toISOString();
      const { error } = await db.from("beta_feedback").insert({
        participant_id: testerRow.id,
        kind: "interim",
        category: "other",
        description: row.text,
        submitted_at: at,
      });
      if (error) throw new Error(`feedback fixture: ${error.message}`);
    }

    const { data: state } = await db.rpc("beta_participant_state", {
      p_participant: testerRow.id,
    });
    ok(
      state.feedback.interim_days === 2,
      "❗ three submissions across two days count as two days, not three",
      JSON.stringify(state.feedback),
    );
    ok(state.feedback.interim_complete === false, "and two of three days is not complete");

    await db.from("beta_feedback").insert({
      participant_id: testerRow.id,
      kind: "interim",
      category: "discovery",
      description: "Nobody new appeared for two days running, which I did not expect.",
      submitted_at: new Date(Date.now() - 2 * 86_400_000).toISOString(),
    });

    const { data: after } = await db.rpc("beta_participant_state", {
      p_participant: testerRow.id,
    });
    ok(after.feedback.interim_days === 3 && after.feedback.interim_complete === true,
      "a third day completes it");
  }

  {
    // The daily cap. Twelve on one IST day, then the thirteenth is refused.
    const today = istToday();
    const stamps = Array.from({ length: 12 }, (_, i) =>
      new Date(Date.now() - i * 60_000).toISOString(),
    );
    for (const at of stamps) {
      await db.from("beta_feedback").insert({
        participant_id: testerRow.id,
        kind: "interim",
        category: "other",
        description: `Filling today's allowance so the cap can be measured, number ${at}.`,
        submitted_at: at,
      });
    }
    const { count } = await db
      .from("beta_feedback")
      .select("id", { count: "exact", head: true })
      .eq("participant_id", testerRow.id)
      .eq("submitted_on", today);

    const over = await rpc(tokens.tester, "beta_submit_feedback", {
      p_kind: "interim",
      p_category: "other",
      p_description: "One more than today's allowance, which must be refused by the cap.",
    });
    ok(
      count >= 12 && raised(over, "beta_feedback_rate_limited"),
      "❗ the thirteenth submission in one Indian day is refused",
      `today ${count}, status ${over.status}`,
    );

    // Clear today's rows so later sections are not rate limited.
    await db.from("beta_feedback").delete().eq("participant_id", testerRow.id).eq("submitted_on", today);
  }

  {
    const { data: state } = await db.rpc("beta_participant_state", {
      p_participant: testerRow.id,
    });
    ok(state.testing.complete === true, "the tester's testing period is complete", JSON.stringify(state.testing));

    const final = await rpc(tokens.tester, "beta_submit_feedback", {
      p_kind: "final",
      p_category: "other",
      p_description:
        "Two weeks in: the app is steady, the discovery deck is thin, and the photograph wait is the thing I would fix.",
    });
    ok(final.status === 200, "the final write-up is accepted once the period is complete", `status ${final.status}`);

    /*
     * A second final is refused twice over, and the ORDER is worth knowing:
     * the twenty-second rate limit fires first, before the insert is ever
     * attempted. So the RPC is asserted to be refused, and the partial unique
     * index -- the rule that actually makes "one final write-up" true -- is
     * measured separately with a direct insert that the rate limit cannot
     * reach. Asserting only the RPC here would have passed with the index
     * dropped.
     */
    const twice = await rpc(tokens.tester, "beta_submit_feedback", {
      p_kind: "final",
      p_category: "other",
      p_description: "A second final write-up, which must be refused one way or another.",
    });
    ok(twice.status >= 400, "a second one is refused", `status ${twice.status}`);

    const direct = await db.from("beta_feedback").insert({
      participant_id: testerRow.id,
      kind: "final",
      category: "other",
      description: "A second final row inserted past the rate limit, for the index to refuse.",
    });
    ok(
      direct.error !== null &&
        String(direct.error.message).includes("beta_feedback_one_final"),
      "❗ and the partial unique index is what makes one final write-up true",
      String(direct.error?.message ?? "the insert succeeded").slice(0, 90),
    );
  }

  {
    // `second` has not finished testing, so their final must be refused.
    const early = await rpc(tokens.second, "beta_submit_feedback", {
      p_kind: "final",
      p_category: "other",
      p_description: "Writing the final report on day one, which the rule must refuse.",
    });
    ok(
      raised(early, "beta_testing_period_not_finished"),
      "❗ a final write-up before the testing period is refused",
    );
  }

  {
    // A screenshot path pointing at somebody else's folder.
    const forged = await db.from("beta_feedback").insert({
      participant_id: testerRow.id,
      kind: "interim",
      category: "other",
      description: "A row pointing at a screenshot in another member's storage folder.",
      screenshot_path: `${ids.second}/shot.png`,
    });
    ok(
      forged.error !== null &&
        String(forged.error.message).includes("beta_screenshot_path_not_yours"),
      "❗ a feedback row cannot point at another member's screenshot",
      String(forged.error?.message).slice(0, 80),
    );
  }

  // ---------------------------------------------------------------------
  section("§9  Privacy and authorisation");
  // ---------------------------------------------------------------------

  {
    const read = await asMember(
      tokens.outsider,
      `/rest/v1/beta_participants?select=id,play_email&profile_id=eq.${ids.tester}`,
    );
    const rows = await read.json().catch(() => null);
    ok(
      Array.isArray(rows) && rows.length === 0,
      "❗ a member cannot read another member's registration or Play address",
      JSON.stringify(rows).slice(0, 120),
    );
  }

  {
    const own = await asMember(
      tokens.tester,
      "/rest/v1/beta_participants?select=id,play_email",
    );
    const rows = await own.json().catch(() => null);
    ok(
      Array.isArray(rows) && rows.length === 1 && rows[0].play_email === playEmailFor("tester"),
      "a member can read their own registration",
      JSON.stringify(rows).slice(0, 120),
    );
  }

  {
    const note = await asMember(tokens.tester, "/rest/v1/beta_participants?select=admin_note");
    ok(
      note.status === 403 || note.status === 400,
      "❗ and cannot read the operational note on their own row",
      `status ${note.status}`,
    );
  }

  {
    const write = await asMember(tokens.tester, "/rest/v1/beta_participants", {
      method: "POST",
      body: JSON.stringify({ campaign_id: campaignId, profile_id: ids.tester }),
    });
    ok(write.status >= 400, "a member cannot insert a registration directly", `status ${write.status}`);

    const update = await asMember(
      tokens.tester,
      `/rest/v1/beta_participants?id=eq.${testerRow.id}`,
      { method: "PATCH", body: JSON.stringify({ invited_at: new Date().toISOString() }) },
    );
    ok(update.status >= 400, "❗ and cannot mark themselves invited", `status ${update.status}`);
  }

  {
    const feedback = await asMember(tokens.outsider, "/rest/v1/beta_feedback?select=id,description");
    const rows = await feedback.json().catch(() => null);
    ok(
      Array.isArray(rows) && rows.length === 0,
      "a member who is not a participant reads no feedback at all",
      JSON.stringify(rows).slice(0, 120),
    );
  }

  {
    const reward = await asMember(tokens.tester, "/rest/v1/beta_rewards", {
      method: "POST",
      body: JSON.stringify({
        participant_id: testerRow.id,
        campaign_id: campaignId,
        profile_id: ids.tester,
        status: "approved",
        months: 12,
      }),
    });
    ok(reward.status >= 400, "❗ a participant cannot award themselves a reward", `status ${reward.status}`);
  }

  {
    const events = await asMember(tokens.moderator, "/rest/v1/beta_events?select=id");
    ok(events.status >= 400 || (await events.json().catch(() => []))?.length === 0,
      "the audit table is unreachable from a client, moderator or not");
  }

  {
    const admin = [
      ["admin_beta_overview", {}],
      ["admin_beta_participants", {}],
      ["admin_beta_play_emails", {}],
      ["admin_beta_feedback", {}],
      ["admin_beta_mark_invited", { p_participants: [testerRow.id] }],
      ["admin_beta_confirm_enrolment", { p_participants: [testerRow.id] }],
      ["admin_beta_set_status", { p_status: "closed" }],
      ["admin_beta_update_campaign", { p_patch: { reward_months: 99 } }],
      ["admin_beta_review_reward", { p_participant: testerRow.id, p_decision: "approved" }],
      ["admin_beta_activate_reward", { p_reward: testerRow.id }],
      ["admin_beta_announce", { p_title: "x", p_body: "y" }],
      ["admin_beta_respond", { p_feedback: testerRow.id, p_response: "hello" }],
      ["admin_beta_set_note", { p_participant: testerRow.id, p_note: "x" }],
      ["admin_beta_set_testing_start", { p_participant: testerRow.id, p_date: istToday() }],
      ["admin_beta_announcements", {}],
      ["admin_beta_set_announcement_published", { p_announcement: testerRow.id, p_published: true }],
    ];

    let refusedAll = true;
    for (const [name, body] of admin) {
      const result = await rpc(tokens.outsider, name, body);
      if (!raised(result, "not_authorised")) {
        refusedAll = false;
        note(`${name} answered ${result.status}: ${JSON.stringify(result.body).slice(0, 90)}`);
      }
    }
    ok(refusedAll, `❗ all ${admin.length} admin functions refuse an ordinary member`);

    let anonRefused = true;
    for (const [name, body] of admin) {
      const result = await rpc(null, name, body);
      if (result.status < 400) {
        anonRefused = false;
        note(`anon reached ${name}`);
      }
    }
    ok(anonRefused, "and all of them refuse an anonymous caller");
  }

  {
    const member = await rpc(tokens.outsider, "beta_my_status");
    ok(member.status === 200, "a signed-in non-participant may read their own (empty) status");
    const anon = await rpc(null, "beta_my_status");
    ok(anon.status === 401 || anon.status === 403, "anon cannot", `status ${anon.status}`);

    const feedback = await rpc(null, "beta_my_feedback");
    ok(
      feedback.status === 401 || feedback.status === 403,
      "❗ nor call beta_my_feedback, which is revoked from public and not only from anon",
      `status ${feedback.status}`,
    );
  }

  // The campaign status was changed by one of the refused calls above only if
  // the refusal failed; re-assert the window regardless so §10 is clean.
  await setCampaign(WINDOW_OPEN());

  // ---------------------------------------------------------------------
  section("§10  The administrator's side");
  // ---------------------------------------------------------------------

  {
    const overview = await rpc(tokens.moderator, "admin_beta_overview");
    ok(overview.status === 200, "a moderator can read the overview", `status ${overview.status}`);
    ok(
      overview.body?.counts?.registered === registered,
      "and it counts every registration",
      JSON.stringify(overview.body?.counts ?? {}),
    );
    ok(
      overview.body?.activation_enabled === false,
      "❗ reward activation reports as switched off, which is how it ships",
    );
  }

  {
    const emails = await rpc(tokens.moderator, "admin_beta_play_emails", {
      p_only_uninvited: true,
    });
    ok(
      Array.isArray(emails.body) && emails.body.length === registered,
      "the export offers every uninvited address",
      String(emails.body?.length),
    );

    const marked = await rpc(tokens.moderator, "admin_beta_mark_invited", {
      p_participants: [testerRow.id],
      p_invited: true,
    });
    ok(marked.body === 1, "marking one invited changes one row", JSON.stringify(marked.body));

    const again = await rpc(tokens.moderator, "admin_beta_mark_invited", {
      p_participants: [testerRow.id],
      p_invited: true,
    });
    ok(again.body === 0, "❗ marking the same person again changes nothing and logs nothing", JSON.stringify(again.body));

    const { count } = await db
      .from("beta_events")
      .select("id", { count: "exact", head: true })
      .eq("participant_id", testerRow.id)
      .eq("event", "invited");
    ok(count === 1, "so the audit holds one `invited` row, not two", `rows ${count}`);

    const after = await rpc(tokens.moderator, "admin_beta_play_emails", {
      p_only_uninvited: true,
    });
    ok(
      after.body?.length === registered - 1,
      "and the export now offers one fewer",
      String(after.body?.length),
    );
  }

  {
    const confirmed = await rpc(tokens.moderator, "admin_beta_confirm_enrolment", {
      p_participants: [testerRow.id],
      p_confirmed: true,
    });
    ok(confirmed.body === 1, "confirming enrolment is a separate act from inviting");

    const row = await participantOf("tester");
    ok(
      row?.invited_at !== null && row?.enrolment_confirmed_at !== null && row?.enrolment_confirmed_by === ids.moderator,
      "❗ both are recorded separately, with the moderator attributed",
      JSON.stringify({
        invited: Boolean(row?.invited_at),
        confirmed: Boolean(row?.enrolment_confirmed_at),
        by: row?.enrolment_confirmed_by === ids.moderator,
      }),
    );
  }

  {
    const list = await rpc(tokens.moderator, "admin_beta_participants", {
      p_filter: "all",
      p_limit: 2,
      p_offset: 0,
    });
    ok(Array.isArray(list.body) && list.body.length === 2, "the list pages", String(list.body?.length));
    ok(
      Number(list.body?.[0]?.total_count) === registered,
      "and carries the unpaged total",
      String(list.body?.[0]?.total_count),
    );

    const fields = Object.keys(list.body?.[0] ?? {});
    ok(
      !fields.some((f) => ["about", "looking_for", "city_id", "date_of_birth", "religion", "relationship_status"].includes(f)),
      "❗ and carries no profile information beyond a first name",
      fields.join(","),
    );

    const searched = await rpc(tokens.moderator, "admin_beta_participants", {
      p_search: playEmailFor("second"),
    });
    ok(searched.body?.length === 1, "search finds one by Play address", String(searched.body?.length));
  }

  {
    const announce = await rpc(tokens.moderator, "admin_beta_announce", {
      p_title: "The next build is on the track",
      p_body: "Version 0.1.10 is live. Nothing is needed from you; it updates itself.",
      p_publish: false,
    });
    ok(announce.status === 200, "a moderator can draft an announcement");

    const toParticipant = await rpc(tokens.tester, "beta_my_announcements");
    ok(
      Array.isArray(toParticipant.body) && toParticipant.body.length === 0,
      "❗ a draft is invisible to participants",
      JSON.stringify(toParticipant.body).slice(0, 100),
    );

    const { data: drafts } = await db
      .from("beta_announcements")
      .select("id")
      .eq("campaign_id", campaignId);
    await rpc(tokens.moderator, "admin_beta_set_announcement_published", {
      p_announcement: drafts[0].id,
      p_published: true,
    });

    const published = await rpc(tokens.tester, "beta_my_announcements");
    ok(published.body?.length === 1, "publishing it makes it visible");

    const stranger = await rpc(tokens.outsider, "beta_my_announcements");
    ok(
      stranger.body?.length === 0,
      "❗ and a member who is not a participant still sees nothing",
      JSON.stringify(stranger.body).slice(0, 100),
    );
  }

  {
    const { data: rows } = await db
      .from("beta_feedback")
      .select("id")
      .eq("participant_id", testerRow.id)
      .limit(1);

    await rpc(tokens.moderator, "admin_beta_respond", {
      p_feedback: rows[0].id,
      p_response: "Thank you — the photograph wait is the next thing being worked on.",
    });

    const mine = await rpc(tokens.tester, "beta_my_feedback");
    const answered = (mine.body ?? []).filter((r) => r.admin_response);
    ok(answered.length === 1, "the reply reaches the participant's own list", String(answered.length));

    const othersee = await rpc(tokens.second, "beta_my_feedback");
    ok(
      !(othersee.body ?? []).some((r) => r.id === rows[0].id),
      "❗ and nobody else's list",
    );
  }

  {
    const deletion = await db.from("beta_campaigns").delete().eq("id", campaignId);
    ok(
      deletion.error !== null &&
        String(deletion.error.message).includes("beta_campaign_has_participants"),
      "❗ a campaign with participants cannot be deleted, even by the service role",
      String(deletion.error?.message).slice(0, 80),
    );

    const redraft = await rpc(tokens.moderator, "admin_beta_set_status", { p_status: "draft" });
    ok(
      raised(redraft, "beta_cannot_redraft_with_participants"),
      "and cannot be returned to draft under the people in it",
    );
  }

  // ---------------------------------------------------------------------
  section("§11  Reward review");
  // ---------------------------------------------------------------------

  {
    const early = await rpc(tokens.moderator, "admin_beta_review_reward", {
      p_participant: (await participantOf("second")).id,
      p_decision: "approved",
    });
    ok(
      raised(early, "beta_requirements_not_met"),
      "❗ approving somebody who has not finished is refused against the published criteria",
    );
  }

  {
    const { data: state } = await db.rpc("beta_participant_state", {
      p_participant: testerRow.id,
    });
    ok(state.ready_for_review === true, "the tester is ready for review", JSON.stringify({
      install: Boolean(state.self_reported.installed_at),
      testing: state.testing.complete,
      interim: state.feedback.interim_complete,
      final: state.feedback.final_complete,
    }));
    ok(
      state.reward.status === "awaiting_review",
      "and their reward reads `awaiting_review` before any row exists",
      state.reward.status,
    );
  }

  {
    const noReason = await rpc(tokens.moderator, "admin_beta_review_reward", {
      p_participant: testerRow.id,
      p_decision: "declined",
    });
    ok(raised(noReason, "beta_decision_needs_a_reason"), "declining with no reason is refused");
  }

  {
    const approved = await rpc(tokens.moderator, "admin_beta_review_reward", {
      p_participant: testerRow.id,
      p_decision: "approved",
      p_note: "Fourteen days, four feedback days and a thoughtful write-up.",
    });
    ok(approved.status === 200 && approved.body?.status === "approved", "approving works", JSON.stringify(approved.body).slice(0, 120));
    ok(approved.body?.months === 12, "and snapshots the agreed reward length", String(approved.body?.months));
    ok(approved.body?.decided_by === ids.moderator, "attributed to the moderator who decided it");

    const twice = await rpc(tokens.moderator, "admin_beta_review_reward", {
      p_participant: testerRow.id,
      p_decision: "approved",
    });
    ok(
      twice.status === 200 && twice.body?.status === "approved",
      "❗ a double click is idempotent rather than an error",
      `status ${twice.status}`,
    );

    const { count } = await db
      .from("beta_rewards")
      .select("id", { count: "exact", head: true })
      .eq("participant_id", testerRow.id);
    ok(count === 1, "and leaves exactly one reward row", `rows ${count}`);
  }

  {
    const mine = await rpc(tokens.tester, "beta_my_status");
    ok(
      mine.body?.participant?.reward?.status === "approved",
      "the participant sees the approval in their own dashboard",
      JSON.stringify(mine.body?.participant?.reward ?? {}),
    );

    const theirs = await asMember(tokens.outsider, "/rest/v1/beta_rewards?select=id,status");
    const rows = await theirs.json().catch(() => null);
    ok(Array.isArray(rows) && rows.length === 0, "and nobody else does");
  }

  {
    // ❗ Two moderators, one reward, at the same moment.
    const second = await participantOf("second");
    await db
      .from("beta_participants")
      .update({
        install_self_reported_at: new Date().toISOString(),
        testing_started_on: istDaysAgo(20),
        testing_start_source: "administrator",
      })
      .eq("id", second.id);
    for (const day of [6, 5, 4]) {
      await db.from("beta_feedback").insert({
        participant_id: second.id,
        kind: "interim",
        category: "other",
        description: `A note written on day ${day} of the testing period, long enough to pass.`,
        submitted_at: new Date(Date.now() - day * 86_400_000).toISOString(),
      });
    }
    await db.from("beta_feedback").insert({
      participant_id: second.id,
      kind: "final",
      category: "other",
      description: "The final write-up for the second participant, written after the period.",
      submitted_at: new Date(Date.now() - 86_400_000).toISOString(),
    });

    const [a, b] = await Promise.all([
      rpc(tokens.moderator, "admin_beta_review_reward", {
        p_participant: second.id,
        p_decision: "approved",
      }),
      rpc(tokens.moderator, "admin_beta_review_reward", {
        p_participant: second.id,
        p_decision: "declined",
        p_note: "A simultaneous, contradictory decision.",
      }),
    ]);

    const { data: rows } = await db
      .from("beta_rewards")
      .select("id, status")
      .eq("participant_id", second.id);

    ok(rows.length === 1, "❗ two simultaneous decisions leave one reward row", `rows ${rows.length}`);
    ok(
      ["approved", "declined"].includes(rows[0].status),
      "and it holds one of the two decisions, not a mixture",
      rows[0].status,
    );
    ok(
      a.status < 400 || b.status < 400,
      "at least one of the two callers is told it worked",
      `${a.status}/${b.status}`,
    );
  }

  // ---------------------------------------------------------------------
  section("§12  Approval grants nothing; activation is switched off");
  // ---------------------------------------------------------------------

  {
    const { count: subs } = await db
      .from("subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("profile_id", ids.tester);
    const { count: pays } = await db
      .from("payments")
      .select("id", { count: "exact", head: true })
      .eq("profile_id", ids.tester);

    ok(subs === 0, "❗ an approved reward has created no subscription", `rows ${subs}`);
    ok(pays === 0, "❗ and no payment row", `rows ${pays}`);

    const membership = await rpc(tokens.tester, "my_membership");
    ok(
      membership.body?.tier === "free",
      "the member is still on the free tier",
      JSON.stringify(membership.body ?? {}).slice(0, 100),
    );
  }

  const { data: rewardRow } = await db
    .from("beta_rewards")
    .select("id")
    .eq("participant_id", testerRow.id)
    .maybeSingle();

  {
    const blocked = await rpc(tokens.moderator, "admin_beta_activate_reward", {
      p_reward: rewardRow.id,
    });
    ok(
      raised(blocked, "beta_activation_disabled"),
      "❗ activation is refused while the ops_config switch is false",
      `status ${blocked.status}`,
    );
  }

  {
    await db
      .from("ops_config")
      .update({ value: true })
      .eq("key", "beta_rewards_activation_enabled");

    const activated = await rpc(tokens.moderator, "admin_beta_activate_reward", {
      p_reward: rewardRow.id,
    });
    ok(activated.status === 200 && activated.body?.status === "activated",
      "with the switch on it activates", JSON.stringify(activated.body).slice(0, 120));

    const { data: subs } = await db
      .from("subscriptions")
      .select("id, status, provider, current_period_end, is_introductory")
      .eq("profile_id", ids.tester);

    ok(subs.length === 1, "one subscription is created", `rows ${subs.length}`);
    ok(subs[0].provider === "none", "❗ with provider `none` — intent, never money received", subs[0].provider);
    ok(subs[0].status === "active", "and status active");
    ok(subs[0].is_introductory === false, "and not marked introductory");

    const months =
      (new Date(subs[0].current_period_end).getTime() - Date.now()) / (86_400_000 * 30.4);
    ok(months > 11.5 && months < 12.6, "the term is twelve months from now", months.toFixed(2));

    const { count: pays } = await db
      .from("payments")
      .select("id", { count: "exact", head: true })
      .eq("profile_id", ids.tester);
    ok(pays === 0, "❗ and still no payment row — a reward is not revenue", `rows ${pays}`);

    const membership = await rpc(tokens.tester, "my_membership");
    ok(membership.body?.tier === "premium", "the member is now premium", JSON.stringify(membership.body ?? {}).slice(0, 80));

    const again = await rpc(tokens.moderator, "admin_beta_activate_reward", {
      p_reward: rewardRow.id,
    });
    const { count: subsAfter } = await db
      .from("subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("profile_id", ids.tester);
    ok(again.status === 200 && subsAfter === 1, "activating twice does not grant a second term", `rows ${subsAfter}`);

    await db
      .from("ops_config")
      .update({ value: false })
      .eq("key", "beta_rewards_activation_enabled");
  }

  // ---------------------------------------------------------------------
  section("§13  Screenshots");
  // ---------------------------------------------------------------------

  {
    const path = `${ids.tester}/shot.png`;
    const { error } = await db.storage
      .from("beta-screenshots")
      .upload(path, PIXEL, { contentType: "image/png", upsert: true });
    ok(!error, "a screenshot can be stored", String(error?.message ?? ""));

    const { data: bucket } = await db.storage.getBucket("beta-screenshots");
    ok(bucket?.public === false, "❗ the bucket is private", String(bucket?.public));

    const asTester = createClient(URL_BASE, ANON, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { Authorization: `Bearer ${tokens.tester}` } },
    });
    const asOutsider = createClient(URL_BASE, ANON, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { Authorization: `Bearer ${tokens.outsider}` } },
    });
    const asModerator = createClient(URL_BASE, ANON, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { Authorization: `Bearer ${tokens.moderator}` } },
    });

    const mine = await asTester.storage.from("beta-screenshots").createSignedUrl(path, 60);
    ok(Boolean(mine.data?.signedUrl), "the owner can sign their own", String(mine.error?.message ?? ""));

    const stolen = await asOutsider.storage.from("beta-screenshots").createSignedUrl(path, 60);
    ok(
      !stolen.data?.signedUrl,
      "❗ another member cannot sign it",
      String(stolen.error?.message ?? "a URL was returned"),
    );

    const moderated = await asModerator.storage.from("beta-screenshots").createSignedUrl(path, 60);
    ok(Boolean(moderated.data?.signedUrl), "a moderator can", String(moderated.error?.message ?? ""));

    const intruder = await asOutsider.storage
      .from("beta-screenshots")
      .upload(`${ids.tester}/intruder.png`, PIXEL, { contentType: "image/png" });
    ok(
      Boolean(intruder.error),
      "❗ and cannot write into somebody else's folder",
      String(intruder.error?.message ?? "the upload succeeded"),
    );
  }

  // ---------------------------------------------------------------------
  section("§14  Deleting an account takes the programme data with it");
  // ---------------------------------------------------------------------

  {
    const secondRow = await participantOf("second");
    await db.auth.admin.deleteUser(ids.second);

    const { count: participants } = await db
      .from("beta_participants")
      .select("id", { count: "exact", head: true })
      .eq("id", secondRow.id);
    const { count: feedback } = await db
      .from("beta_feedback")
      .select("id", { count: "exact", head: true })
      .eq("participant_id", secondRow.id);
    const { count: rewards } = await db
      .from("beta_rewards")
      .select("id", { count: "exact", head: true })
      .eq("participant_id", secondRow.id);

    ok(participants === 0, "the registration is gone", `rows ${participants}`);
    ok(feedback === 0, "their feedback is gone", `rows ${feedback}`);
    ok(rewards === 0, "and their reward is gone", `rows ${rewards}`);
    note("Account deletion is unconditional here: a beta programme is not a reason to keep a record of somebody who has left.");

    delete ids.second;
  }

  // ---------------------------------------------------------------------
  section("§15  Nothing here touched discovery, matching or messaging");
  // ---------------------------------------------------------------------

  {
    // Named arguments, and they are not the `p_`-prefixed convention the rest
    // of this file uses -- `discover_members` predates it, and a 404 here is
    // PostgREST failing to resolve the overload rather than the function
    // being gone. That cost one iteration of this probe.
    const deck = await rpc(tokens.outsider, "discover_members", { max_results: 20 });
    ok(deck.status === 200, "discovery still answers for an ordinary member", `status ${deck.status}`);

    const availability = await rpc(tokens.outsider, "discovery_availability");
    ok(availability.status === 200, "and so does the availability read", `status ${availability.status}`);

    /*
     * Against the baseline taken after seeding, not against zero.
     *
     * Creating an account and completing onboarding each write a
     * `product_events` row through existing triggers, so the tester already
     * had two before this probe did anything. Asserting zero measured the
     * fixtures rather than the feature, and said so by failing.
     */
    const { count } = await db
      .from("product_events")
      .select("id", { count: "exact", head: true })
      .eq("actor", ids.tester);
    ok(
      count === baselineEvents,
      "❗ and the beta programme wrote no product events of its own",
      `${count} now, ${baselineEvents} before`,
    );
  }
}

main()
  .then(async () => {
    await cleanup();
    // Leave the campaign as the migration left it, so a second run starts
    // from the same place as the first.
    await db
      .from("beta_campaigns")
      .update({
        status: "draft",
        registration_opens_at: "2026-12-24T00:00:00+05:30",
        registration_closes_at: "2027-01-10T23:59:59+05:30",
        testing_start_deadline: "2027-01-12T23:59:59+05:30",
        final_feedback_deadline: "2027-01-26T23:59:59+05:30",
        min_testing_days: 14,
        min_interim_feedback_days: 3,
        final_feedback_required: true,
        reward_months: 12,
        participant_limit: null,
        play_optin_url: null,
        play_install_url: null,
      })
      .eq("id", campaignId);

    console.log(`\n${pass} of ${pass + fail} assertions hold.`);
    if (fail > 0) {
      console.log("\nFailures:");
      for (const f of failures) console.log(`  - ${f}`);
    }
    process.exit(fail > 0 ? 1 : 0);
  })
  .catch(async (error) => {
    console.error(`\nThe probe stopped: ${error.message}`);
    await cleanup().catch(() => {});
    process.exit(1);
  });
