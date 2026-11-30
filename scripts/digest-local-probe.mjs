/**
 * The activity digest, executed rather than reasoned about.
 *
 *   npm run digest:local
 *
 * `digest-invariants.mjs` reads the SQL and asserts its shape. This runs it.
 * Everything below performs a real operation against a real Postgres -- as the
 * service role where the worker would be, and as a member with a real session
 * where a client would be -- and then goes looking for the row.
 *
 * It exists because the parts that matter here cannot be established by
 * reading. "An explicit false is unreachable by any branch" is a claim about
 * what a query returns; "two workers cannot both send" is a claim about what
 * two transactions do; "the cap holds under concurrency" is a claim that was
 * FALSE in the first version of this feature and read as true in every static
 * check.
 *
 * LOCAL ONLY. It creates accounts, writes preferences, claims delivery slots
 * and deletes accounts at the end. It refuses any target that is not a
 * localhost stack, and that refusal has no override.
 *
 * No email is sent. Nothing here has a provider in it: the probe exercises the
 * database and the decisions, and delivery is mocked in
 * `supabase/functions/_shared/digest-run.test.ts`.
 */

import { spawnSync } from "node:child_process";

import { createClient } from "@supabase/supabase-js";
import { isLocalTarget } from "./lib/probe-target.mjs";

const URL_BASE = process.env.SUPABASE_URL;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ANON = process.env.SUPABASE_ANON_KEY;

if (!URL_BASE || !SERVICE || !ANON) {
  console.error(
    "Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and SUPABASE_ANON_KEY\n" +
      "(from `npx supabase status`).",
  );
  process.exit(1);
}

if (!isLocalTarget(URL_BASE)) {
  console.error(`\nREFUSING: ${URL_BASE} is not a local Supabase stack.`);
  console.error("This probe creates and deletes accounts.");
  console.error("There is deliberately no way to override that.\n");
  process.exit(2);
}

console.log(`target: ${URL_BASE}  [local stack]\n`);

const db = createClient(URL_BASE, SERVICE, {
  auth: { autoRefreshToken: false, persistSession: false },
});

let pass = 0;
const failures = [];

function ok(cond, what, detail = "") {
  if (cond) {
    pass += 1;
    console.log(`  ok    ${what}`);
  } else {
    failures.push(what + (detail ? ` (${detail})` : ""));
    console.log(`  FAIL  ${what}${detail ? `  -- ${detail}` : ""}`);
  }
}

function section(title) {
  console.log(`\n${title}`);
}

/**
 * Raw SQL, through psql in the stack's own container.
 *
 * Deliberately not through a helper function installed in the database: a
 * probe that has to create an `exec(text)` RPC in order to test access control
 * has added the widest possible hole to the thing it is measuring, and would
 * then be measuring a database that is not the one production runs.
 *
 * Reads AND writes: the setup needs to reach columns a member must not be able
 * to write (`account_kind`, `suspended_at`, `moderation_reminder`), which is
 * the point -- those are exactly the ones the assertions then prove a member
 * cannot touch.
 */
function query(text) {
  const body = text.replace(/;\s*$/, "");
  const isQuery = /^\s*(select|with)\b/i.test(body);
  // An INSERT ... RETURNING is a result set too, and has to come back as JSON
  // rather than as psql's pipe-separated text, or every assertion on it reads
  // undefined and passes for the wrong reason.
  const returns = /\breturning\b/i.test(body);

  const wrapped = isQuery
    ? `select coalesce(json_agg(t), '[]'::json)::text from (${body}) t`
    : returns
      ? `with t as (${body}) select coalesce(json_agg(t), '[]'::json)::text from t`
      : body;

  const result = spawnSync(
    "docker",
    ["exec", "-i", "supabase_db_eraya", "psql", "-U", "postgres", "-tAc", wrapped],
    { encoding: "utf8" },
  );

  if (result.status !== 0) {
    throw new Error(`${text.slice(0, 70)} -> ${(result.stderr || result.stdout || "").trim()}`);
  }

  const out = (result.stdout ?? "").trim();
  if (!out) return null;
  try {
    return JSON.parse(out);
  } catch {
    return out;
  }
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

async function asMember(token, path, init = {}) {
  const response = await fetch(`${URL_BASE}${path}`, {
    ...init,
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: response.status, body };
}

const rpc = (token, fn, args = {}) =>
  asMember(token, `/rest/v1/rpc/${fn}`, { method: "POST", body: JSON.stringify(args) });

const anonRpc = (fn, args = {}) =>
  asMember(ANON, `/rest/v1/rpc/${fn}`, { method: "POST", body: JSON.stringify(args) });

const svcRpc = async (fn, args = {}) => {
  const { data, error } = await db.rpc(fn, args);
  return { data, error };
};

// ---------------------------------------------------------------------------
// Cast
// ---------------------------------------------------------------------------

const PEOPLE = [
  // The member every signal is measured on.
  { key: "target", email: "dg-target@seed.local", first: "Rekha", gender: "woman", seeking: ["man"] },
  // Four admirers, so an interest can be withdrawn and replaced.
  { key: "adm1", email: "dg-adm1@seed.local", first: "Arjun", gender: "man", seeking: ["woman"] },
  { key: "adm2", email: "dg-adm2@seed.local", first: "Bhaskar", gender: "man", seeking: ["woman"] },
  { key: "adm3", email: "dg-adm3@seed.local", first: "Chetan", gender: "man", seeking: ["woman"] },
  { key: "adm4", email: "dg-adm4@seed.local", first: "Dinesh", gender: "man", seeking: ["woman"] },
  // Excluded for their own reasons.
  { key: "blocked", email: "dg-blocked@seed.local", first: "Eshwar", gender: "man", seeking: ["woman"] },
  { key: "suspended", email: "dg-susp@seed.local", first: "Farhan", gender: "man", seeking: ["woman"] },
  { key: "unfinished", email: "dg-unfin@seed.local", first: "Gopal", gender: "man", seeking: ["woman"] },
  // A demonstration account, and a member, who must never see each other.
  { key: "demoA", email: "dg-demo-a@seed.local", first: "Hema", gender: "woman", seeking: ["man"], kind: "demonstration" },
  { key: "demoB", email: "dg-demo-b@seed.local", first: "Ishan", gender: "man", seeking: ["woman"], kind: "demonstration" },
  // The moderator, and somebody who is not one.
  { key: "moderator", email: "dg-mod@seed.local", first: "Jaya", gender: "woman", seeking: ["man"] },
  { key: "bystander", email: "dg-bystander@seed.local", first: "Kiran", gender: "man", seeking: ["woman"] },
];

const ids = {};
const tokens = {};

async function wipe() {
  const { data } = await db.auth.admin.listUsers({ perPage: 1000 });
  for (const user of data?.users ?? []) {
    if ((user.email ?? "").endsWith("@seed.local") && (user.email ?? "").startsWith("dg-")) {
      await db.auth.admin.deleteUser(user.id);
    }
  }
}

async function build() {
  await wipe();

  /*
   * ❗ Reset every preference row this probe did not create.
   *
   * `npm run fixtures:local` leaves four accounts behind, and an earlier run of
   * this probe may have opted them in. Without this the first assertions read
   * leaked state and fail for a reason that has nothing to do with the code --
   * which happened, and cost a run. A probe that is not deterministic is a
   * probe whose failures cannot be trusted.
   */
  query(
    `update public.notification_settings
        set activity_digest = null,
            digest_prompt_dismissed_at = null,
            moderation_reminder = null`,
  );
  query(`delete from public.notification_deliveries`);

  const city = await db.from("cities").select("id").limit(1).single();
  const cityId = city.data?.id ?? null;

  for (const person of PEOPLE) {
    const { data, error } = await db.auth.admin.createUser({
      email: person.email,
      email_confirm: true,
    });
    if (error) throw new Error(`${person.email}: ${error.message}`);
    ids[person.key] = data.user.id;

    const { error: profileError } = await db
      .from("profiles")
      .update({
        first_name: person.first,
        date_of_birth: "1988-04-12",
        gender: person.gender,
        seeking: person.seeking,
        relationship_status: "divorced",
        city_id: cityId,
        onboarding_stage:
          person.key === "unfinished" ? "authenticated" : "onboarding_completed",
      })
      .eq("id", data.user.id);
    if (profileError) throw new Error(`${person.email} profile: ${profileError.message}`);

    if (person.kind === "demonstration") {
      // `account_kind` is guarded, so this goes through the same path the
      // conversion script uses rather than a bare update.
      query(
        `update public.profiles set account_kind = 'demonstration' where id = '${data.user.id}'`,
      );
    }
  }

  query(
    `update public.profiles set suspended_at = now() where id = '${ids.suspended}'`,
  );

  for (const person of PEOPLE) tokens[person.key] = await tokenFor(person.email);
}

// ---------------------------------------------------------------------------

async function main() {
  await build();
  console.log(`${PEOPLE.length} accounts built\n`);

  const token = (k) => tokens[k];
  const settingsOf = async (id) =>
    (query(
      `select to_jsonb(ns) as row from public.notification_settings ns where profile_id = '${id}'`,
    ))?.[0]?.row ?? null;

  // =====================================================================
  section("Preference rows: creation, backfill, and what null means");
  // =====================================================================

  /*
   * The backfill covered the profiles that existed when the migration ran. An
   * account created afterwards has NO row until something writes one, and that
   * is the design rather than a gap: there is deliberately no signup trigger,
   * because a row that must exist before a member can be emailed is better
   * created by the thing that needs it than by a trigger that can fail during
   * registration.
   *
   * ❗ The consequence is worth asserting in both directions. No row means no
   * token, and the candidate query requires a token -- so a member who has
   * never touched the preference screen or the prompt cannot be emailed even if
   * the consent default were opened. That is the safe direction, and it is why
   * the prompt has to work.
   */
  const fresh = await settingsOf(ids.target);
  ok(
    fresh === null,
    "a brand-new account has NO settings row, and so no token",
    `got ${JSON.stringify(fresh)}`,
  );

  const backfilled = query(
    `select count(*) as n from public.notification_settings`,
  );
  ok(
    backfilled[0].n > 0,
    "the backfill did populate the profiles that existed when it ran",
    `${backfilled[0].n} rows`,
  );
  const backfilledConsent = query(
    `select count(activity_digest) as n from public.notification_settings`,
  );
  ok(
    backfilledConsent[0].n === 0,
    "❗ and gave none of them a preference -- no manufactured consent",
    `${backfilledConsent[0].n} with a preference`,
  );

  /*
   * The member creates their own row, exactly as the preference screen and the
   * prompt do: an upsert on their own id, through RLS, as themselves.
   */
  /*
   * ❗ The member writes NOTHING directly. This is the bug this probe found.
   *
   * `.upsert()` from a client makes PostgREST issue
   * `on conflict (profile_id) do update set profile_id = ..., activity_digest = ...`,
   * and assigning `profile_id` needs UPDATE privilege on that column. A member
   * does not have it, so every save answered 42501 and nobody could opt in --
   * while typecheck, lint, 165 unit tests and 87 structural invariants were all
   * green over it.
   *
   * So the writes are two named functions, and the table grant is read-only.
   * Both halves are asserted: the function works, and the direct write does
   * not.
   */
  const directInsert = await asMember(
    token("target"),
    `/rest/v1/notification_settings`,
    {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ profile_id: ids.target, activity_digest: true }),
    },
  );
  ok(
    directInsert.status >= 400,
    "❗ a member cannot insert into notification_settings at all",
    `${directInsert.status} ${JSON.stringify(directInsert.body).slice(0, 70)}`,
  );

  const created = await rpc(token("target"), "set_activity_digest", { p_wanted: null });
  ok(
    created.status < 300,
    "set_activity_digest creates the row",
    `${created.status} ${JSON.stringify(created.body).slice(0, 90)}`,
  );

  const targetRow = await settingsOf(ids.target);
  ok(targetRow !== null, "the row now exists");
  ok(
    targetRow?.activity_digest === null,
    "and carries NO preference -- creating it is not consenting",
    `activity_digest = ${JSON.stringify(targetRow?.activity_digest)}`,
  );
  ok(
    typeof targetRow?.unsubscribe_token === "string" && targetRow.unsubscribe_token.length === 64,
    "the token is generated for it, 32 bytes as hex",
    `length ${targetRow?.unsubscribe_token?.length}`,
  );
  ok(
    targetRow?.digest_prompt_dismissed_at === null && targetRow?.moderation_reminder === null,
    "the prompt is undismissed and the moderator reminder is off",
  );

  /* Every other account the probe needs a row for. */
  for (const key of ["adm1", "adm2", "adm3", "adm4", "blocked", "suspended",
                     "unfinished", "moderator", "bystander", "demoA", "demoB"]) {
    query(
      `insert into public.notification_settings (profile_id) values ('${ids[key]}')
        on conflict (profile_id) do nothing`,
    );
  }

  const tokenCount = query(
    `select count(distinct unsubscribe_token) as d, count(*) as n from public.notification_settings`,
  );
  ok(
    tokenCount[0].d === tokenCount[0].n,
    "every token is distinct",
    `${tokenCount[0].d} distinct of ${tokenCount[0].n}`,
  );

  // =====================================================================
  section("A member reaches their own row and nothing else");
  // =====================================================================

  const mine = await asMember(
    token("target"),
    `/rest/v1/notification_settings?select=profile_id,activity_digest,digest_prompt_dismissed_at`,
  );
  ok(
    mine.status === 200 && Array.isArray(mine.body) && mine.body.length === 1,
    "a member reads exactly one row -- their own",
    `${mine.status} ${JSON.stringify(mine.body).slice(0, 80)}`,
  );
  ok(
    mine.body?.[0]?.profile_id === ids.target,
    "and it is theirs",
  );

  const stealToken = await asMember(
    token("target"),
    `/rest/v1/notification_settings?select=unsubscribe_token`,
  );
  ok(
    stealToken.status !== 200,
    "❗ a member cannot read their own unsubscribe token",
    `${stealToken.status} ${JSON.stringify(stealToken.body).slice(0, 90)}`,
  );

  const stealOther = await asMember(
    token("adm1"),
    `/rest/v1/notification_settings?select=profile_id,activity_digest&profile_id=eq.${ids.target}`,
  );
  ok(
    stealOther.status === 200 && Array.isArray(stealOther.body) && stealOther.body.length === 0,
    "a member cannot read anybody else's preference",
    `${stealOther.status} ${JSON.stringify(stealOther.body).slice(0, 80)}`,
  );

  const writeOther = await asMember(
    token("adm1"),
    `/rest/v1/notification_settings?profile_id=eq.${ids.target}`,
    { method: "PATCH", body: JSON.stringify({ activity_digest: false }) },
  );
  const victim = await settingsOf(ids.target);
  ok(
    writeOther.status >= 400 && victim?.activity_digest === null,
    "❗ a member cannot unsubscribe somebody else",
    `status ${writeOther.status}, victim now ${JSON.stringify(victim?.activity_digest)}`,
  );

  /*
   * And the RPC takes no id, so there is nothing to aim at it. Asserted rather
   * than assumed, because "the parameter does not exist" is exactly the kind of
   * thing a later convenience parameter would quietly undo.
   */
  const rpcAtOther = await rpc(token("adm1"), "set_activity_digest", {
    p_wanted: false,
    p_member: ids.target,
  });
  const victimAfterRpc = await settingsOf(ids.target);
  ok(
    victimAfterRpc?.activity_digest === null,
    "❗ nor through the RPC -- it takes no member parameter",
    `status ${rpcAtOther.status}, victim ${JSON.stringify(victimAfterRpc?.activity_digest)}`,
  );
  ok(
    rpcAtOther.status === 404,
    "the call is rejected outright -- there is no overload taking a member id",
    `status ${rpcAtOther.status}`,
  );
  const adm1AfterRpc = await settingsOf(ids.adm1);
  ok(
    adm1AfterRpc?.activity_digest === null,
    "and nothing was written anywhere",
    `adm1 ${JSON.stringify(adm1AfterRpc?.activity_digest)}`,
  );

  const selfEnableReminder = await asMember(
    token("adm1"),
    `/rest/v1/notification_settings?profile_id=eq.${ids.adm1}`,
    { method: "PATCH", body: JSON.stringify({ moderation_reminder: true }) },
  );
  const adm1Row = await settingsOf(ids.adm1);
  ok(
    adm1Row?.moderation_reminder !== true,
    "❗ a member cannot subscribe themselves to the moderator reminder",
    `status ${selfEnableReminder.status}, value ${JSON.stringify(adm1Row?.moderation_reminder)}`,
  );

  // =====================================================================
  section("Candidate selection: consent decides, and false is final");
  // =====================================================================

  // Three admirers express interest in the target.
  for (const who of ["adm1", "adm2", "adm3"]) {
    const r = await rpc(token(who), "express_interest", {
      target_id: ids.target,
      decision: "interested",
    });
    ok(r.status < 300, `${who} expresses interest`, `${r.status} ${JSON.stringify(r.body).slice(0, 70)}`);
  }

  const pending = query(
    `select public.interests_pending_for('${ids.target}') as n`,
  );
  ok(pending[0].n === 3, "three interests are pending", `got ${pending[0].n}`);

  const candidates = async (limit = 100) =>
    (await svcRpc("activity_digest_candidates", { p_limit: limit })).data ?? [];

  let rows = await candidates();
  ok(
    rows.length === 0,
    "❗ nobody is a candidate while nobody has opted in",
    `got ${rows.length}`,
  );

  // Explicit opt-in.
  query(
    `update public.notification_settings set activity_digest = true where profile_id = '${ids.target}'`,
  );
  rows = await candidates();
  ok(
    rows.length === 1 && rows[0].profile_id === ids.target,
    "an explicit opt-in makes exactly that member a candidate",
    `got ${rows.length}`,
  );
  ok(rows[0]?.interests === 3, "the candidate carries the pending total", `got ${rows[0]?.interests}`);
  ok(
    rows[0]?.fresh_interests === 3,
    "and all three are fresh, never having been reported",
    `got ${rows[0]?.fresh_interests}`,
  );
  ok(
    rows[0]?.unsubscribe_token?.length === 64 && !("email" in rows[0]),
    "❗ the candidate row carries a token and NO email address",
    Object.keys(rows[0] ?? {}).join(","),
  );

  // Explicit opt-out.
  query(
    `update public.notification_settings set activity_digest = false where profile_id = '${ids.target}'`,
  );
  rows = await candidates();
  ok(rows.length === 0, "an explicit opt-out removes them", `got ${rows.length}`);

  // The default, with the preference back to null.
  query(
    `update public.notification_settings set activity_digest = null where profile_id = '${ids.target}'`,
  );
  query(
    `update public.ops_config set value = 'true'::jsonb where key = 'activity_digest_default_optin'`,
  );
  rows = await candidates();
  ok(
    rows.some((r) => r.profile_id === ids.target),
    "with the default open, a never-asked member becomes a candidate",
  );

  // ...and that the default does NOT override an explicit no.
  query(
    `update public.notification_settings set activity_digest = false where profile_id = '${ids.target}'`,
  );
  rows = await candidates();
  ok(
    !rows.some((r) => r.profile_id === ids.target),
    "❗ the default NEVER overrides an explicit opt-out",
  );

  query(
    `update public.ops_config set value = 'false'::jsonb where key = 'activity_digest_default_optin'`,
  );
  query(
    `update public.notification_settings set activity_digest = true where profile_id = '${ids.target}'`,
  );

  // =====================================================================
  section("Who is excluded, and why");
  // =====================================================================

  // Everybody opts in, so exclusions are the only thing left deciding.
  query(`update public.notification_settings set activity_digest = true`);

  rows = await candidates();
  const present = new Set(rows.map((r) => r.profile_id));

  ok(!present.has(ids.unfinished), "an account that never finished onboarding is excluded");
  ok(!present.has(ids.suspended), "a suspended account is excluded");
  ok(
    !present.has(ids.demoA) && !present.has(ids.demoB),
    "demonstration accounts are excluded entirely",
  );

  // Suspension also empties what a suspended member would be told about.
  const suspPending = query(
    `select public.interests_pending_for('${ids.suspended}') as n`,
  );
  ok(suspPending[0].n === 0, "a suspended member is told about nothing");

  // A block hides the blocker's interest from the count.
  await rpc(token("blocked"), "express_interest", { target_id: ids.target, decision: "interested" });
  const beforeBlock = query(`select public.interests_pending_for('${ids.target}') as n`);
  query(
    `insert into public.member_blocks (blocker_id, blocked_id) values ('${ids.target}', '${ids.blocked}')`,
  );
  const afterBlock = query(`select public.interests_pending_for('${ids.target}') as n`);
  ok(
    beforeBlock[0].n === 4 && afterBlock[0].n === 3,
    "a block removes that interest from the count",
    `${beforeBlock[0].n} -> ${afterBlock[0].n}`,
  );

  /*
   * Demonstration isolation, from the other direction -- and the answer is
   * stronger than "filtered out of the count". The row cannot be created at
   * all: `member_interests_guard_kind` re-checks `accounts_may_meet_now` on
   * insert and raises. So there is nothing for the digest to filter, which is
   * the better place for the boundary to live.
   */
  let demoRefused = false;
  try {
    query(
      `insert into public.member_interests (from_id, to_id, kind) values ('${ids.demoB}', '${ids.target}', 'interested')`,
    );
  } catch (error) {
    demoRefused = /unavailable/.test(error.message);
  }
  ok(
    demoRefused,
    "❗ a demonstration account's interest in a member cannot even be inserted",
  );
  const afterDemo = query(`select public.interests_pending_for('${ids.target}') as n`);
  ok(
    afterDemo[0].n === 3,
    "and the member's count is untouched",
    `got ${afterDemo[0].n}`,
  );

  // =====================================================================
  section("Matches and unread conversations");
  // =====================================================================

  // The target returns adm1's interest, which opens a connection.
  const match = await rpc(token("target"), "express_interest", {
    target_id: ids.adm1,
    decision: "interested",
  });
  ok(match.status < 300, "a returned interest opens a connection", `${match.status}`);

  const connections = query(
    `select id from public.connections where '${ids.target}' in (member_a, member_b)`,
  );
  ok(connections.length === 1, "one connection exists", `got ${connections.length}`);

  const newMatches = query(
    `select public.new_connections_for('${ids.target}', null) as n`,
  );
  ok(newMatches[0].n === 1, "the match is counted with a null watermark", `got ${newMatches[0].n}`);

  const futureMatches = query(
    `select public.new_connections_for('${ids.target}', now()) as n`,
  );
  ok(
    futureMatches[0].n === 0,
    "and is not counted from a watermark after it",
    `got ${futureMatches[0].n}`,
  );

  // adm1 says something. The target has an unread conversation; adm1 does not.
  const connectionId = connections[0].id;
  query(
    `insert into public.messages (connection_id, sender_id, body) values ('${connectionId}', '${ids.adm1}', 'probe message')`,
  );

  const unreadTarget = query(
    `select public.unread_conversations_for('${ids.target}') as n`,
  );
  const unreadSender = query(
    `select public.unread_conversations_for('${ids.adm1}') as n`,
  );
  ok(unreadTarget[0].n === 1, "the recipient has one unread conversation", `got ${unreadTarget[0].n}`);
  ok(
    unreadSender[0].n === 0,
    "the sender has none -- nobody waits on themselves",
    `got ${unreadSender[0].n}`,
  );

  // Reading it clears it.
  await rpc(token("target"), "mark_conversation_read", { connection_id: connectionId });
  const afterRead = query(
    `select public.unread_conversations_for('${ids.target}') as n`,
  );
  ok(afterRead[0].n === 0, "reading the conversation clears the count", `got ${afterRead[0].n}`);

  // A block hides the conversation entirely.
  query(
    `insert into public.messages (connection_id, sender_id, body) values ('${connectionId}', '${ids.adm1}', 'probe message two')`,
  );
  const unreadAgain = query(`select public.unread_conversations_for('${ids.target}') as n`);
  query(
    `insert into public.member_blocks (blocker_id, blocked_id) values ('${ids.target}', '${ids.adm1}')`,
  );
  const unreadBlocked = query(`select public.unread_conversations_for('${ids.target}') as n`);
  ok(
    unreadAgain[0].n === 1 && unreadBlocked[0].n === 0,
    "❗ a block removes the conversation from the count, with no phantom left behind",
    `${unreadAgain[0].n} -> ${unreadBlocked[0].n}`,
  );
  query(
    `delete from public.member_blocks where blocker_id = '${ids.target}' and blocked_id = '${ids.adm1}'`,
  );

  // =====================================================================
  section("Claiming: one per member per day, and the cap holds");
  // =====================================================================

  const claim = async (member, kind = "activity_digest", cap = null) =>
    (await svcRpc("claim_digest_slot", { p_member: member, p_kind: kind, p_cap: cap })).data;

  const first = await claim(ids.target);
  ok(typeof first === "number" || typeof first === "string", "a first claim succeeds", `${first}`);

  const second = await claim(ids.target);
  ok(second === null, "❗ a second claim the same day returns nothing", `${second}`);

  const otherKind = await claim(ids.target, "moderation_queue");
  ok(
    otherKind !== null,
    "a different kind can still be claimed -- the mutex is per kind",
    `${otherKind}`,
  );
  query(
    `delete from public.notification_deliveries where profile_id = '${ids.target}' and kind = 'moderation_queue'`,
  );

  // Concurrency, for real: many simultaneous claims for one member.
  query(`delete from public.notification_deliveries`);
  const racers = await Promise.all(
    Array.from({ length: 12 }, () => claim(ids.target)),
  );
  const won = racers.filter((r) => r !== null);
  ok(
    won.length === 1,
    "❗ twelve concurrent claims for one member: exactly one wins",
    `${won.length} won`,
  );

  // And the cap, under concurrency, across different members.
  query(`delete from public.notification_deliveries`);
  const members = [ids.adm1, ids.adm2, ids.adm3, ids.adm4, ids.blocked, ids.bystander];
  const capped = await Promise.all(members.map((m) => claim(m, "activity_digest", 3)));
  const grantedUnderCap = capped.filter((r) => r !== null).length;
  ok(
    grantedUnderCap === 3,
    "❗ six concurrent claims against a cap of 3 grant exactly 3",
    `${grantedUnderCap} granted`,
  );

  const rowsToday = query(
    `select count(*) as n from public.notification_deliveries where digest_date = (now() at time zone 'utc')::date`,
  );
  ok(rowsToday[0].n === 3, "and only three rows exist", `got ${rowsToday[0].n}`);

  // The cap counts every kind, because the provider allowance is shared.
  const acrossKinds = await claim(ids.target, "moderation_queue", 3);
  ok(
    acrossKinds === null,
    "❗ a moderator reminder is refused by a cap already spent on digests",
    `${acrossKinds}`,
  );

  // Usage reporting agrees.
  const counts = (await svcRpc("digest_sent_counts")).data;
  const usage = Array.isArray(counts) ? counts[0] : counts;
  ok(Number(usage?.today) === 3, "digest_sent_counts reports three today", `got ${usage?.today}`);

  // A failed attempt still counts; only `skipped` is free.
  query(
    `update public.notification_deliveries set status = 'failed' where id = (select min(id) from public.notification_deliveries)`,
  );
  const afterFail = (await svcRpc("digest_sent_counts")).data;
  const failUsage = Array.isArray(afterFail) ? afterFail[0] : afterFail;
  ok(
    Number(failUsage?.today) === 3,
    "❗ a failed send still consumes budget",
    `got ${failUsage?.today}`,
  );

  query(
    `update public.notification_deliveries set status = 'skipped' where id = (select min(id) from public.notification_deliveries)`,
  );
  const afterSkip = (await svcRpc("digest_sent_counts")).data;
  const skipUsage = Array.isArray(afterSkip) ? afterSkip[0] : afterSkip;
  ok(
    Number(skipUsage?.today) === 2,
    "a skipped send does not -- no request was made",
    `got ${skipUsage?.today}`,
  );

  query(`delete from public.notification_deliveries`);

  // =====================================================================
  section("The watermark, and the case a count cannot see");
  // =====================================================================

  query(`delete from public.notification_deliveries`);
  query(`delete from public.member_blocks`);

  /*
   * ❗ `completed_at = now()`, not an hour ago.
   *
   * The watermark has to postdate the activity it reported, which is what a
   * real digest does -- it is sent after the interests arrive. Setting it an
   * hour in the past made all three interests look fresh and the first version
   * of this section fail for a reason that had nothing to do with the code.
   */
  const sentAt = query(
    `insert into public.notification_deliveries
       (profile_id, kind, digest_date, status, interests_notified, matches_notified,
        unread_notified, completed_at)
     values ('${ids.target}', 'activity_digest',
             ((now() - interval '1 day') at time zone 'utc')::date, 'sent', 3, 0, 0,
             now())
     returning completed_at`,
  );
  ok(sentAt.length === 1, "a previous digest is on record");

  rows = await candidates();
  let target = rows.find((r) => r.profile_id === ids.target);
  ok(target !== undefined, "the member is a candidate again the next day");
  ok(
    target?.fresh_interests === 0,
    "❗ unchanged activity is NOT fresh",
    `fresh ${target?.fresh_interests} of total ${target?.interests}`,
  );

  // A fourth, new admirer. Fresh goes up, and so does the total.
  await rpc(token("adm4"), "express_interest", { target_id: ids.target, decision: "interested" });
  rows = await candidates();
  target = rows.find((r) => r.profile_id === ids.target);
  ok(
    target?.fresh_interests === 1,
    "a new interest is fresh",
    `fresh ${target?.fresh_interests} of total ${target?.interests}`,
  );

  /*
   * ❗ THE CASE THE FIRST VERSION GOT WRONG.
   *
   * One of the three originals withdraws and the fourth has already arrived, so
   * the TOTAL is unchanged at three while somebody genuinely new is waiting. A
   * count comparison says "nothing new" and the member is never told.
   */
  query(
    `delete from public.member_interests where from_id = '${ids.adm2}' and to_id = '${ids.target}'`,
  );
  rows = await candidates();
  target = rows.find((r) => r.profile_id === ids.target);
  ok(
    target?.interests === 3,
    "the total is back to three -- unchanged since the last digest",
    `got ${target?.interests}`,
  );
  ok(
    target?.fresh_interests === 1,
    "❗ and the replacement is still fresh, so the digest still goes",
    `fresh ${target?.fresh_interests}`,
  );

  // A falling count with nothing new is not news.
  query(
    `delete from public.member_interests where from_id = '${ids.adm4}' and to_id = '${ids.target}'`,
  );
  rows = await candidates();
  target = rows.find((r) => r.profile_id === ids.target);
  ok(
    target?.interests === 2 && target?.fresh_interests === 0,
    "a falling count with nothing new is not fresh",
    `total ${target?.interests}, fresh ${target?.fresh_interests}`,
  );

  // Already claimed today means not a candidate at all.
  await claim(ids.target);
  rows = await candidates();
  ok(
    !rows.some((r) => r.profile_id === ids.target),
    "a member already claimed today is not offered again",
  );
  query(`delete from public.notification_deliveries where status = 'claimed'`);

  // =====================================================================
  section("Unsubscribing without a session");
  // =====================================================================

  const row = await settingsOf(ids.target);
  const realToken = row.unsubscribe_token;

  const anonCall = await anonRpc("unsubscribe_by_token", { p_token: realToken });
  ok(
    anonCall.status === 404 || anonCall.status === 403 || anonCall.status === 401,
    "❗ anon cannot call unsubscribe_by_token directly",
    `${anonCall.status} ${JSON.stringify(anonCall.body).slice(0, 80)}`,
  );
  const memberCall = await rpc(token("adm1"), "unsubscribe_by_token", { p_token: realToken });
  ok(
    memberCall.status === 404 || memberCall.status === 403,
    "nor can a signed-in member",
    `${memberCall.status}`,
  );
  const stillOn = await settingsOf(ids.target);
  ok(stillOn.activity_digest === true, "and the preference is untouched by either attempt");

  // The service role presents the token, which is what the web route does.
  const honoured = await svcRpc("unsubscribe_by_token", { p_token: realToken });
  ok(honoured.data === true, "the service role honours a real token", `${honoured.data}`);
  const off = await settingsOf(ids.target);
  ok(off.activity_digest === false, "❗ and the member is unsubscribed");

  const again = await svcRpc("unsubscribe_by_token", { p_token: realToken });
  ok(again.data === true, "a second use is a no-op that still answers true");

  const unknown = await svcRpc("unsubscribe_by_token", { p_token: "f".repeat(64) });
  ok(
    unknown.data === true,
    "❗ an unknown token answers identically -- not an existence oracle",
    `${unknown.data}`,
  );

  const short = await svcRpc("unsubscribe_by_token", { p_token: "abc" });
  ok(short.data === true, "a short token is refused without touching anything");

  const noReSub = await svcRpc("unsubscribe_by_token", { p_token: realToken });
  const stillOff = await settingsOf(ids.target);
  ok(
    noReSub.data === true && stillOff.activity_digest === false,
    "the token can only ever set false -- there is no re-subscribe by token",
  );

  rows = await candidates();
  ok(
    !rows.some((r) => r.profile_id === ids.target),
    "an unsubscribed member is no longer a candidate",
  );

  // A member CAN come back, signed in, through the function they are granted.
  const resub = await rpc(token("target"), "set_activity_digest", { p_wanted: true });
  const back = await settingsOf(ids.target);
  ok(
    resub.status < 300 && back?.activity_digest === true,
    "a member can re-subscribe themselves from the preferences screen",
    `${resub.status}`,
  );

  // =====================================================================
  section("The prompt's dismissal is not a decline");
  // =====================================================================

  query(
    `update public.notification_settings set activity_digest = null, digest_prompt_dismissed_at = null where profile_id = '${ids.bystander}'`,
  );
  const dismiss = await rpc(token("bystander"), "dismiss_digest_prompt", {});
  const dismissed = await settingsOf(ids.bystander);
  ok(
    dismiss.status < 300 && dismissed?.digest_prompt_dismissed_at !== null,
    "a member can dismiss the prompt",
    `${dismiss.status}`,
  );
  ok(
    dismissed?.activity_digest === null,
    "❗ and dismissing leaves the preference unanswered, not declined",
    `${JSON.stringify(dismissed?.activity_digest)}`,
  );

  /* The other direction: opting in must not clear a dismissal, and declining
     must not pretend the prompt was never shown. */
  await rpc(token("bystander"), "set_activity_digest", { p_wanted: true });
  const afterOptIn = await settingsOf(ids.bystander);
  ok(
    afterOptIn?.activity_digest === true && afterOptIn?.digest_prompt_dismissed_at !== null,
    "answering later leaves the dismissal timestamp alone",
  );

  // =====================================================================
  section("Authorization: the worker's functions are the worker's alone");
  // =====================================================================

  for (const fn of [
    "activity_digest_candidates",
    "claim_digest_slot",
    "finish_digest_delivery",
    "digest_sent_counts",
    "interests_pending_for",
    "interests_pending_since",
    "unread_conversations_for",
    "unread_conversations_since",
    "new_connections_for",
    "moderation_reminder_candidates",
  ]) {
    const asAnon = await anonRpc(fn, {});
    const asAuthed = await rpc(token("adm1"), fn, {});
    ok(
      asAnon.status >= 400 && asAuthed.status >= 400,
      `${fn} is refused to anon and to a member`,
      `anon ${asAnon.status}, member ${asAuthed.status}`,
    );
  }

  const deliveries = await asMember(token("adm1"), `/rest/v1/notification_deliveries?select=*`);
  ok(
    deliveries.status >= 400 ||
      (Array.isArray(deliveries.body) && deliveries.body.length === 0),
    "❗ no member can read the delivery log",
    `${deliveries.status} ${JSON.stringify(deliveries.body).slice(0, 70)}`,
  );

  for (const fn of ["set_activity_digest", "dismiss_digest_prompt"]) {
    const asAnon = await anonRpc(fn, fn === "set_activity_digest" ? { p_wanted: true } : {});
    ok(
      asAnon.status >= 400,
      `${fn} is refused to anon but allowed to a member`,
      `anon ${asAnon.status}`,
    );
  }

  // `interests_received_count` still works for a member -- the delegation.
  const badge = await rpc(token("target"), "interests_received_count", {});
  const direct = query(`select public.interests_pending_for('${ids.target}') as n`);
  ok(
    badge.status === 200 && Number(badge.body) === Number(direct[0].n),
    "❗ the badge and the digest return the SAME number",
    `badge ${JSON.stringify(badge.body)}, digest ${direct[0].n}`,
  );

  // =====================================================================
  section("The moderator reminder");
  // =====================================================================

  query(
    `update public.ops_config set value = '["dg-mod@seed.local"]'::jsonb where key = 'moderation_admins'`,
  );

  const modCandidates = async () =>
    (await svcRpc("moderation_reminder_candidates")).data ?? [];

  let mods = await modCandidates();
  ok(mods.length === 0, "no reminder while the moderator has not enabled it", `got ${mods.length}`);

  query(
    `update public.notification_settings set moderation_reminder = true where profile_id = '${ids.moderator}'`,
  );
  mods = await modCandidates();
  ok(
    mods.length === 0,
    "❗ still none with the queue empty -- nothing to do means no email",
    `got ${mods.length}`,
  );

  // A pending photograph, and a grandfathered one.
  query(
    `insert into public.profile_photos (profile_id, storage_path, position, moderation_state, created_at)
     values ('${ids.adm1}', '${ids.adm1}/pending.jpg', 0, 'pending', now() - interval '5 hours')`,
  );
  /*
   * ❗ A client cannot insert a photograph in any state but `pending`.
   *
   * `profile_photos_guard_moderation` is BEFORE INSERT as well as UPDATE, and
   * on insert it silently OVERRULES whatever state was sent rather than raising
   * -- so `moderation_state => 'approved'` from a client becomes `pending`.
   * That is the right behaviour and it also means this probe cannot set up a
   * grandfathered row the obvious way: the first version did, got `pending`
   * instead, and the moderator-reminder counts came out wrong.
   *
   * Asserted here, since the setup has to work around it anyway.
   */
  query(
    `insert into public.profile_photos (profile_id, storage_path, position, moderation_state)
     values ('${ids.adm4}', '${ids.adm4}/sneaky.jpg', 0, 'approved')`,
  );
  const overruled = query(
    `select moderation_state as s, moderated_by as by from public.profile_photos
      where storage_path = '${ids.adm4}/sneaky.jpg'`,
  );
  ok(
    overruled[0].s === "pending" && overruled[0].by === null,
    "❗ a photograph inserted as 'approved' is overruled to pending, unattributed",
    `got ${overruled[0].s}`,
  );
  query(`delete from public.profile_photos where storage_path = '${ids.adm4}/sneaky.jpg'`);

  /* The grandfathered row, set up as the service role -- the only writer the
     guard lets past. Same mechanism the migration's own backfill uses. */
  query(
    `begin;
     select set_config('request.jwt.claims', '{"role":"service_role"}', true);
     insert into public.profile_photos (profile_id, storage_path, position, moderation_state, created_at)
     values ('${ids.adm2}', '${ids.adm2}/old.jpg', 0, 'grandfathered', now() - interval '40 days');
     commit`,
  );
  const grandfathered = query(
    `select moderation_state as s from public.profile_photos where storage_path = '${ids.adm2}/old.jpg'`,
  );
  ok(
    grandfathered[0]?.s === "grandfathered",
    "and the service role can set up a grandfathered row",
    `got ${grandfathered[0]?.s}`,
  );

  mods = await modCandidates();
  ok(mods.length === 1, "a pending photograph produces a reminder", `got ${mods.length}`);
  const pendingNow = query(
    `select count(*) as n from public.profile_photos where moderation_state = 'pending'`,
  );
  ok(
    mods[0]?.pending === pendingNow[0].n && pendingNow[0].n === 1,
    "the pending count matches the rows, and counts only pending ones",
    `reminder ${mods[0]?.pending}, rows ${pendingNow[0].n}`,
  );
  ok(
    mods[0]?.oldest_hours === 5,
    "the oldest waiting duration is right",
    `got ${mods[0]?.oldest_hours}`,
  );
  ok(
    !("email" in (mods[0] ?? {})),
    "the reminder candidate carries no email address",
    Object.keys(mods[0] ?? {}).join(","),
  );

  // Grandfathered-only means silence.
  query(`delete from public.profile_photos where moderation_state = 'pending'`);
  mods = await modCandidates();
  ok(
    mods.length === 0,
    "❗ the grandfathered backlog alone produces NO reminder",
    `got ${mods.length}`,
  );

  query(
    `insert into public.profile_photos (profile_id, storage_path, position, moderation_state, created_at)
     values ('${ids.adm1}', '${ids.adm1}/pending2.jpg', 1, 'pending', now() - interval '2 hours')`,
  );

  // A member who is not a moderator never gets one, even having enabled it.
  query(
    `update public.notification_settings set moderation_reminder = true where profile_id = '${ids.bystander}'`,
  );
  mods = await modCandidates();
  ok(
    mods.length === 1 && mods[0].profile_id === ids.moderator,
    "❗ a non-moderator who enabled the flag still gets nothing",
    `got ${mods.map((m) => m.profile_id === ids.moderator ? "mod" : "other").join(",")}`,
  );

  // Revoking access stops the email, with no second place to remember.
  query(
    `update public.ops_config set value = '[]'::jsonb where key = 'moderation_admins'`,
  );
  mods = await modCandidates();
  ok(
    mods.length === 0,
    "❗ removing somebody from the allowlist also stops their reminder",
    `got ${mods.length}`,
  );
  query(
    `update public.ops_config set value = '["dg-mod@seed.local"]'::jsonb where key = 'moderation_admins'`,
  );

  // One a day.
  await claim(ids.moderator, "moderation_queue");
  mods = await modCandidates();
  ok(mods.length === 0, "and at most one reminder a day", `got ${mods.length}`);
  query(`delete from public.notification_deliveries`);

  // =====================================================================
  section("Account deletion with delivery records");
  // =====================================================================

  query(`update public.notification_settings set activity_digest = true where profile_id = '${ids.adm3}'`);
  const beforeDelete = await claim(ids.adm3);
  ok(beforeDelete !== null, "the departing member has a delivery record");

  const settingsBefore = query(
    `select count(*) as n from public.notification_settings where profile_id = '${ids.adm3}'`,
  );
  ok(settingsBefore[0].n === 1, "and a settings row");

  const { error: deleteError } = await db.auth.admin.deleteUser(ids.adm3);
  ok(!deleteError, "❗ the account deletes cleanly", deleteError?.message ?? "");

  const settingsAfter = query(
    `select count(*) as n from public.notification_settings where profile_id = '${ids.adm3}'`,
  );
  const deliveriesAfter = query(
    `select count(*) as n from public.notification_deliveries where profile_id = '${ids.adm3}'`,
  );
  ok(settingsAfter[0].n === 0, "the settings row goes with it", `${settingsAfter[0].n} left`);
  ok(
    deliveriesAfter[0].n === 0,
    "so does the delivery record -- no orphan, no residue",
    `${deliveriesAfter[0].n} left`,
  );

  // =====================================================================
  section("The switches, as applied");
  // =====================================================================

  const switches = query(
    `select key, value #>> '{}' as v from public.ops_config
      where key in ('activity_digest_enabled','activity_digest_default_optin',
                    'moderation_reminder_enabled','activity_digest_function_url')
      order by key`,
  );
  const value = (k) => switches.find((s) => s.key === k)?.v;
  ok(value("activity_digest_enabled") === "false", "the kill switch is shut on apply");
  ok(value("moderation_reminder_enabled") === "false", "the reminder switch is shut on apply");
  ok(value("activity_digest_function_url") === null, "the function url is null on apply", `${value("activity_digest_function_url")}`);

  const cronInstalled = query(
    `select count(*) as n from pg_extension where extname = 'pg_cron'`,
  );
  ok(
    cronInstalled[0].n === 0,
    "❗ the migration installs NO pg_cron, so it can create no schedule",
    `got ${cronInstalled[0].n}`,
  );
  const cronSchema = query(
    `select count(*) as n from pg_namespace where nspname = 'cron'`,
  );
  ok(cronSchema[0].n === 0, "and there is no cron schema at all", `got ${cronSchema[0].n}`);

  // ---------------------------------------------------------------------
  await wipe();
  query(`delete from public.notification_deliveries`);
  console.log("\nthrowaway accounts removed");

  console.log("");
  if (failures.length === 0) {
    console.log(`${pass} of ${pass} runtime assertions hold.`);
    process.exit(0);
  }
  console.log(`${pass} held, ${failures.length} FAILED:`);
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
}

main().catch(async (error) => {
  console.error(`\nprobe crashed: ${error.message}\n`);
  try {
    await wipe();
  } catch {
    /* best effort */
  }
  process.exit(1);
});
