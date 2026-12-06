/**
 * The activity-digest invariants that cannot be executed on this machine.
 *
 *   npm run digest:invariants
 *
 * There is no Docker here, so `20261130100100_activity_digest.sql` cannot be
 * run, and no Deno, so the Edge Function cannot be type-checked. The decisions
 * the worker makes are pure functions and are genuinely exercised -- 84 of them
 * in `supabase/functions/_shared/digest*.test.ts` under `npm test`. What that
 * leaves unexamined is the SQL, and the SQL is where consent, demonstration
 * isolation, blocks, suspension and the one-send-per-day mutex actually live.
 *
 * So each check below resolves the *last* definition of a function, table or
 * policy across the migrations in filename order -- which is what production
 * runs, a later migration replacing an earlier one -- and asserts something
 * structural about it: that a predicate is present, that a grant is absent,
 * that a default is the closed one.
 *
 * ---------------------------------------------------------------------------
 * What this is NOT
 * ---------------------------------------------------------------------------
 * Proof that the database behaves this way. The religion redirect trap and the
 * dead drag handler are both in this repository's history precisely because
 * every static check passed while the thing was broken. A check passing here
 * means "the structure is right", never "the behaviour is verified".
 *
 * The two checks that earn the most are the parity ones. `interests_pending_for`
 * carries the body `interests_received_count` used to have, and
 * `member_profile_visible` names the three terms `member_profile` applies
 * inline -- so a digest count and the badge a member sees when they arrive
 * cannot disagree. Those are the assertions that would silently rot, and they
 * are the ones a grep for a word could not establish.
 *
 * It needs no credentials, makes no network call, and writes nothing.
 */

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const DIR = "supabase/migrations";
const DIGEST = "20261130100100_activity_digest.sql";

const files = readdirSync(join(ROOT, DIR))
  .filter((f) => f.endsWith(".sql"))
  .sort();

const sql = files.map((f) => ({ file: f, text: readFileSync(join(ROOT, DIR, f), "utf8") }));

let passed = 0;
const failures = [];

function check(what, condition, detail = "") {
  if (condition) {
    passed += 1;
    console.log(`  ok    ${what}`);
  } else {
    failures.push({ what, detail });
    console.log(`  FAIL  ${what}`);
    if (detail) console.log(`        ${detail}`);
  }
}

function section(title) {
  console.log(`\n${title}`);
}

const flat = (s) => s.replace(/\s+/g, " ").trim();

/**
 * The same, with SQL comments removed first.
 *
 * ❗ This is what the structural checks must use, and getting it wrong is not
 * theoretical: four of these checks failed on first run because `flat()`
 * collapses a `--` comment onto the line below it, so the comment's words read
 * as part of the statement. "No email address column" failed against a table
 * whose only mention of an email address is the comment explaining that there
 * is not one.
 *
 * Block comments first, then line comments, then whitespace -- in that order,
 * because a `--` inside a `/* *\/` block would otherwise eat the rest of the
 * line including the block's own terminator.
 */
const strip = (s) =>
  flat(
    s
      .replace(/\/\*[\s\S]*?\*\//g, " ")
      .replace(/--[^\n]*/g, " "),
  );

/**
 * The last body of a function, across every migration.
 *
 * ❗ The name must be followed by `(`. Without that, `public.member_profile`
 * also matches `public.member_profile_visible` -- and since the latter is
 * declared in a later migration it would win "the last definition", so the
 * check comparing the two would have been comparing the new function with
 * itself. It failed loudly only because the two happen to use different
 * parameter names; had they matched, it would have passed while establishing
 * nothing at all.
 */
function fn(name) {
  let found = null;
  for (const { file, text } of sql) {
    const re = new RegExp(
      `create or replace function ${name.replace(/[.()]/g, "\\$&")}\\s*\\([\\s\\S]*?\\n\\$\\$;`,
      "g",
    );
    let m;
    while ((m = re.exec(text)) !== null) found = { file, text: strip(m[0]) };
  }
  return found;
}

const digest = sql.find((s) => s.file === DIGEST);

// ---------------------------------------------------------------------------
section("The migration exists and is the newest");
// ---------------------------------------------------------------------------

check("20261130100100_activity_digest.sql is present", Boolean(digest));
if (!digest) {
  console.log("\nNothing else can be checked without it.");
  process.exit(1);
}
check(
  "it sorts after the content-moderation migration",
  files.indexOf(DIGEST) > files.indexOf("20261127100100_content_moderation.sql"),
  "so `db push` applies moderation first and the two never contend",
);

/* `d` keeps its comments: a few checks below look for literal inserted values
   and are unaffected by them. `dflat` is stripped, because everything that
   inspects a statement's shape has to be. */
const d = digest.text;
const dflat = strip(d);

// ---------------------------------------------------------------------------
section("Default closed: applying this must send nothing");
// ---------------------------------------------------------------------------

check(
  "the kill switch is inserted as false",
  /\('activity_digest_enabled', 'false'::jsonb\)/.test(d),
  "a switch that must be turned off to be safe is on the day somebody forgets",
);
check(
  "the consent default is inserted as false",
  /\('activity_digest_default_optin', 'false'::jsonb\)/.test(d),
  "registering is not consent to engagement email",
);
check(
  "❗ the migration creates NO scheduled job",
  !/cron\.schedule/.test(dflat) && !/cron\.job/.test(dflat),
  "it cannot start emailing people, flag or no flag -- see the note at the top of the migration",
);
check(
  "❗ and installs no extension",
  !/create extension/i.test(dflat),
  "creating pg_cron and querying cron.job in one transaction fails on a privilege the grants apply out of band; rehearsed and measured",
);
check(
  "the runbook carries the statements instead",
  (() => {
    const doc = readFileSync(join(ROOT, "docs/21-activity-notifications.md"), "utf8");
    return (
      /create extension if not exists pg_cron/.test(doc) &&
      /create extension if not exists pg_net/.test(doc) &&
      /cron\.schedule\(/.test(doc)
    );
  })(),
  "docs/21-activity-notifications.md, the activation procedure",
);
check(
  "the function url starts null",
  /\('activity_digest_function_url', 'null'::jsonb\)/.test(d),
  "a null url makes net.http_post fail rather than call something unintended",
);
check(
  "nothing is inserted with on conflict do update",
  !/on conflict \(key\) do update/.test(d),
  "re-applying must never silently re-open a switch the owner shut",
);

// ---------------------------------------------------------------------------
section("Consent has three states, and false is final");
// ---------------------------------------------------------------------------

check(
  "activity_digest is nullable",
  /activity_digest boolean,/.test(d) && !/activity_digest boolean not null/.test(d),
  "null means never asked, which is not the same as declined",
);

const candidates = fn("public.activity_digest_candidates");
check("activity_digest_candidates is defined", Boolean(candidates));
const cand = candidates?.text ?? "";

check(
  "an explicit opt-in is always eligible",
  /ns\.activity_digest is true/.test(cand),
);
check(
  "a null preference defers to the configured default",
  /ns\.activity_digest is null and default_optin\.on/.test(cand),
);
check(
  "❗ an explicit false is reachable by no branch",
  !/activity_digest is false/.test(cand) && !/activity_digest = false/.test(cand),
  "the only two branches are `is true` and `is null and default`, so false is excluded by construction",
);
check(
  "the consent default is read from ops_config, not hardcoded",
  /key = 'activity_digest_default_optin'/.test(cand),
);
check(
  "a member with no settings row cannot be emailed",
  /ns\.unsubscribe_token is not null/.test(cand),
  "no row means no token means no working unsubscribe link",
);

// ---------------------------------------------------------------------------
section("Who is excluded, in SQL where a caller cannot forget");
// ---------------------------------------------------------------------------

check(
  "demonstration accounts are excluded",
  /p\.account_kind = 'member'/.test(cand),
);
check(
  "accounts that never finished onboarding are excluded",
  /p\.onboarding_stage = 'onboarding_completed'/.test(cand),
);
check(
  "suspended accounts are excluded",
  /p\.suspended_at is null/.test(cand),
);
check(
  "a member already claimed today is excluded",
  /not exists \( select 1 from public\.notification_deliveries d where d\.profile_id = e\.id and d\.kind = 'activity_digest' and d\.digest_date = today\.d \)/.test(
    cand,
  ),
);
/*
 * ❗ This used to read `!/\bemail\b/.test(cand)` -- "the word does not appear".
 * That was a true proxy until the query had to JOIN `auth.users` to read
 * `email_confirmed_at`, at which point the proxy failed while the property it
 * stood for still held.
 *
 * So assert the property: no address column is DECLARED in the returns table,
 * and no address is in the final select list. Both halves matter -- the
 * declaration is the contract a caller reads, and the select list is what
 * actually leaves the database.
 */
const declared = cand.slice(0, cand.indexOf("language sql"));
const selected = cand.slice(cand.lastIndexOf("select e.id"));
check(
  "❗ no email address is returned by the candidates query",
  !/\bemail\b/.test(declared) && !/\bemail\b/.test(selected),
  "a leak of this function's output must not be a leak of an address list",
);
check(
  "...though it does read auth.users to check the address was confirmed",
  /email_confirmed_at is not null/.test(cand),
  "reading a column and returning it are different things, and only one is a leak",
);
check(
  "the candidates query is service-role only",
  /revoke execute on function public\.activity_digest_candidates\(integer\) from public, anon, authenticated;/.test(
    dflat,
  ),
);

// ---------------------------------------------------------------------------
section("One implementation of each safety rule");
// ---------------------------------------------------------------------------

const pending = fn("public.interests_pending_for");
const received = fn("public.interests_received_count");
check("interests_pending_for is defined", Boolean(pending));
check("interests_received_count is still defined", Boolean(received));

check(
  "❗ interests_received_count delegates rather than duplicating",
  /select public\.interests_pending_for\( ?auth\.uid\(\) ?\);/.test(received?.text ?? ""),
  "the badge and the email must be the same query, not two queries that agree today",
);
check(
  "the delegation is the whole body",
  (received?.text ?? "").split("select").length === 2,
  "a second select here would be a second implementation",
);

/*
 * The terms the parameterised version must still carry. These were the body of
 * `interests_received_count` before this migration; if one goes missing, the
 * digest would count an interest the member cannot see.
 */
const pendingText = pending?.text ?? "";
for (const [what, re] of [
  ["only positive interests are counted", /i\.kind = 'interested'/],
  ["the sender must have finished onboarding", /p\.onboarding_stage = 'onboarding_completed'/],
  ["demonstration isolation, via the one authority", /public\.accounts_may_meet\(p_member, i\.from_id\)/],
  [
    "relationship eligibility, via the one authority",
    /public\.accounts_relationship_eligible\(p_member, i\.from_id\)/,
  ],
  ["a suspended recipient is shown no count", /me\.id = p_member and me\.suspended_at is not null/],
  ["a suspended sender is counted by nobody", /p\.suspended_at is null/],
  ["an interest already answered is not counted", /mine\.from_id = p_member and mine\.to_id = i\.from_id/],
  ["blocks are honoured in both directions", /b\.blocker_id = p_member and b\.blocked_id = i\.from_id/],
]) {
  check(`interests_pending_for: ${what}`, re.test(pendingText));
}
check(
  "interests_pending_for takes a parameter and never calls auth.uid()",
  !/auth\.uid\(\)/.test(pendingText),
  "a worker has no session; an auth.uid() here would silently count nothing",
);
check(
  "interests_pending_for is service-role only",
  /revoke execute on function public\.interests_pending_for\(uuid\) from public, anon, authenticated;/.test(
    dflat,
  ),
);

// ---------------------------------------------------------------------------
section("member_profile_visible carries exactly member_profile's terms");
// ---------------------------------------------------------------------------

const visible = fn("public.member_profile_visible");
const profile = fn("public.member_profile");
check("member_profile_visible is defined", Boolean(visible));
check("member_profile is still defined somewhere", Boolean(profile));

const vis = visible?.text ?? "";
const prof = profile?.text ?? "";

for (const [what, inVisible, inProfile] of [
  [
    "onboarding completed",
    /p\.onboarding_stage = 'onboarding_completed'/,
    /p\.onboarding_stage = 'onboarding_completed'/,
  ],
  ["same account kind", /public\.accounts_may_meet\(p_viewer, p\.id\)/, /public\.accounts_may_meet\(/],
  /*
   * Added by 20261206100200. `member_profile` gained the relationship-eligibility
   * term, so the named-viewer copy had to gain it too -- otherwise the digest
   * would email somebody about an admirer the product will not show them.
   */
  [
    "relationship eligibility",
    /public\.accounts_relationship_eligible\(p_viewer, p\.id\)/,
    /public\.accounts_relationship_eligible\(/,
  ],
  ["no block in either direction", /member_blocks/, /member_blocks/],
]) {
  check(`both carry: ${what}`, inVisible.test(vis) && inProfile.test(prof));
}

check(
  "❗ member_profile has gained no term member_profile_visible lacks",
  (() => {
    // `member_profile`'s WHERE clause, reduced to the predicates that decide
    // visibility. If a new one appears, this fails and somebody has to decide
    // whether the digest should honour it too.
    const where = prof.slice(prof.indexOf("where p.id = member_id"));
    const terms = (where.match(/and (?:not exists|public\.\w+|p\.\w+ =)/g) ?? []).length;
    return terms === 4;
  })(),
  "member_profile applies four visibility terms; if that count changes, member_profile_visible must change with it",
);

check(
  "member_profile_visible does not call auth.uid()",
  !/auth\.uid\(\)/.test(vis),
);

const unread = fn("public.unread_conversations_for");
check("unread_conversations_for is defined", Boolean(unread));
const un = unread?.text ?? "";
check(
  "unread uses member_profile_visible rather than restating the rule",
  /public\.member_profile_visible\(p_member, mine\.other_id\)/.test(un),
);
check(
  "unread never counts the member's own message",
  /latest\.sender_id <> p_member/.test(un),
  "a sender is not waiting on themselves",
);
check(
  "unread respects the caller's own read marker",
  /mine\.my_read_at is null or latest\.created_at > mine\.my_read_at/.test(un),
);
check(
  "unread counts conversations, not messages",
  /select count\(\*\)::integer from mine/.test(un),
  "a number that climbs with every message is a pressure gauge, not a signal",
);
check(
  "an ended connection is not counted",
  /c\.ended_at is null/.test(un),
);

const connections = fn("public.new_connections_for");
check("new_connections_for is defined", Boolean(connections));
const conn = connections?.text ?? "";
check(
  "❗ matches use the digest's own watermark, not connections_seen_at",
  /c\.created_at > coalesce\(p_since/.test(conn) && !/connections_seen_at/.test(conn),
  "reading the badge's watermark would make emailing and looking contaminate each other",
);
check(
  "new matches respect visibility too",
  /public\.member_profile_visible\(/.test(conn),
);

// ---------------------------------------------------------------------------
section("The decision is made on arrival time, not on a total");
// ---------------------------------------------------------------------------

const since = fn("public.interests_pending_since");
const unreadSince = fn("public.unread_conversations_since");
check("interests_pending_since is defined", Boolean(since));
check("unread_conversations_since is defined", Boolean(unreadSince));

check(
  "❗ interests_pending_since is interests_pending_for plus an arrival term",
  (() => {
    const a = (pending?.text ?? "").replace(/interests_pending_for/g, "X");
    const b = (since?.text ?? "")
      .replace(/interests_pending_since/g, "X")
      .replace(/ and i\.created_at > coalesce\(p_since, '-infinity'::timestamptz\)/, "")
      .replace(/, p_since timestamptz/, "")
      .replace(/\(p_member uuid \)/, "(p_member uuid)");
    // Compare the predicate sets rather than the text: the only difference must
    // be the arrival-time clause.
    const terms = (t) =>
      (t.match(/and (?:not exists|public\.\w+|p\.\w+ =|i\.\w+ =)/g) ?? []).sort().join("|");
    return terms(a) === terms(b);
  })(),
  "every exclusion the total honours, the fresh count must honour too",
);
check(
  "unread_conversations_since adds the same kind of term",
  /latest\.created_at > coalesce\(p_since, '-infinity'::timestamptz\)/.test(unreadSince?.text ?? ""),
);
check(
  "❗ the candidate query returns fresh counts as well as totals",
  /public\.interests_pending_since\(e\.id, ls\.completed_at\)/.test(cand) &&
    /public\.unread_conversations_since\(e\.id, ls\.completed_at\)/.test(cand),
  "a total cannot tell 'the same three' from 'two of those and somebody new'",
);
check(
  "and no longer returns what was last reported as the decision input",
  !/ls\.interests_notified,\s*ls\.matches_notified/.test(cand),
  "the counts are still stored, but comparing them is what missed the replacement case",
);

// ---------------------------------------------------------------------------
section("The moderator reminder");
// ---------------------------------------------------------------------------

check(
  "the reminder switch is inserted as false",
  /\('moderation_reminder_enabled', 'false'::jsonb\)/.test(d),
);
const reminder = fn("public.moderation_reminder_candidates");
check("moderation_reminder_candidates is defined", Boolean(reminder));
const rem = reminder?.text ?? "";
check(
  "❗ it counts pending photographs and NOT the grandfathered backlog",
  /ph\.moderation_state = 'pending'/.test(rem) && !/grandfathered/.test(rem),
  "the grandfathered rows are already visible and nobody is waiting on them; including them would be a reminder that never goes quiet",
);
check(
  "it sends nothing when the queue is empty",
  /queue\.pending > 0/.test(rem),
);
check(
  "the recipient must be currently allowlisted",
  /c\.key = 'moderation_admins'/.test(rem),
  "revoking access by editing that row also stops the email, with no second place to remember",
);
check(
  "and must have explicitly enabled it",
  /ns\.moderation_reminder is true/.test(rem),
  "null and false both mean no",
);
check(
  "❗ moderation_reminder is not member-writable",
  !/grant (insert|update)[^;]*moderation_reminder/.test(dflat),
  "a member must not be able to subscribe themselves to an operational notification",
);
check(
  "it returns no email address",
  (() => {
    /*
     * The RETURNS TABLE is what reaches the caller, so that is what this has
     * to read. The body necessarily mentions the email column -- it matches
     * the allowlist on it -- so grepping the whole function for the word
     * establishes nothing, which is how the first version of this check
     * failed.
     */
    const signature = rem.slice(rem.indexOf("returns table"), rem.indexOf("language sql"));
    return signature.length > 0 && !/email/i.test(signature);
  })(),
  "a leak of this function's output must not be a leak of an address list",
);
check(
  "it is service-role only",
  /revoke execute on function public\.moderation_reminder_candidates\(\) from public, anon, authenticated;/.test(
    dflat,
  ),
);
check(
  "one reminder per moderator per day, by the same mechanism",
  /d\.kind = 'moderation_queue'/.test(rem) && /d\.digest_date = today\.d/.test(rem),
);

// ---------------------------------------------------------------------------
section("One send per member per day, across processes");
// ---------------------------------------------------------------------------

check(
  "❗ a unique index is the mutex",
  /create unique index notification_deliveries_one_per_day on public\.notification_deliveries \(profile_id, kind, digest_date\);/.test(
    dflat,
  ),
  "two workers both insert, one wins; a worker remembering would not hold across processes",
);
check(
  "the claim is an insert that loses quietly",
  /on conflict \(profile_id, kind, digest_date\) do nothing returning id into claimed_id;/.test(dflat),
);
check(
  "a claim is recorded before anything is sent",
  /values \( ?p_member, p_kind, today, 'claimed', 0 ?\)/.test(dflat),
  "the failure mode of a crash is then a visible stuck row, not a second email",
);
check(
  "❗ the cap is enforced inside the claim, under an advisory day lock",
  /pg_advisory_xact_lock\(hashtext\('eraya\.notification_claim\.' \|\| today::text\)\)/.test(dflat) &&
    /if used >= greatest\(0, p_cap\) then return null;/.test(dflat),
  "the worker's own budget is advisory: two workers compute the same answer and would spend it twice",
);
check(
  "❗ that count spans every kind",
  (() => {
    const claim = fn("public.claim_digest_slot")?.text ?? "";
    const where = claim.slice(claim.indexOf("select count(*) into used"));
    return /d\.digest_date = today and d\.status <> 'skipped'/.test(where) && !/d\.kind/.test(where);
  })(),
  "member digests and moderator reminders share one Resend allowance",
);
check(
  "everything but 'skipped' counts towards the cap",
  /d\.status <> 'skipped'/.test(dflat) && !/status in \('claimed', 'sent'\)/.test(dflat),
  "a claim in flight and a send that failed after reaching the provider both consumed capacity",
);
check(
  "the day boundary is UTC everywhere, so two workers agree on 'today'",
  (dflat.match(/\(now\(\) at time zone 'utc'\)::date/g) ?? []).length >= 3,
);
check(
  "claim_digest_slot is service-role only",
  /revoke execute on function public\.claim_digest_slot\(uuid, text, integer\) from public, anon, authenticated;/.test(
    dflat,
  ),
);

// ---------------------------------------------------------------------------
section("What the delivery record must not hold");
// ---------------------------------------------------------------------------

const table = dflat.slice(
  dflat.indexOf("create table public.notification_deliveries"),
  dflat.indexOf("comment on table public.notification_deliveries"),
);
check(
  "❗ no email address column",
  !/email/.test(table),
  "the address is already in auth.users and does not need a second home that outlives the account differently",
);
check(
  "❗ no subject, body or rendered copy",
  !/\bsubject\b/.test(table) && !/\bbody\b/.test(table) && !/\bhtml\b/.test(table),
  "storing the rendered email would make this a copy of members' activity history in prose",
);
check(
  "the counts reported are stored, so unchanged activity is not reported twice",
  /interests_notified integer/.test(table) &&
    /matches_notified integer/.test(table) &&
    /unread_notified integer/.test(table),
);
check(
  "a failure reason is truncated rather than unbounded",
  /failure_reason = left\(p_failure_reason, 200\)/.test(dflat),
);
check(
  "deliveries cascade when the account goes",
  /profile_id uuid not null references public\.profiles \(id\) on delete cascade/.test(table),
);
check(
  "deliveries are not readable by any member",
  /revoke all on public\.notification_deliveries from public, anon, authenticated;/.test(dflat),
);
check(
  "deliveries have RLS on with no policy",
  /alter table public\.notification_deliveries enable row level security;/.test(dflat) &&
    !/create policy[^;]*on public\.notification_deliveries/.test(dflat),
);

// ---------------------------------------------------------------------------
section("Settings: a member reaches their own row and nothing else");
// ---------------------------------------------------------------------------

check(
  "settings cascade when the account goes",
  /profile_id uuid primary key references public\.profiles \(id\) on delete cascade/.test(dflat),
);
check(
  "RLS is on",
  /alter table public\.notification_settings enable row level security;/.test(dflat),
);
for (const command of ["select", "insert", "update"]) {
  check(
    `a ${command} policy exists and is scoped to the caller`,
    new RegExp(`for ${command} to authenticated [\\s\\S]{0,120}?profile_id = auth\\.uid\\(\\)`).test(
      dflat,
    ),
  );
}
check(
  "❗ the update policy has a with check as well as a using",
  /for update to authenticated using \(profile_id = auth\.uid\(\)\) with check \(profile_id = auth\.uid\(\)\)/.test(
    dflat,
  ),
  "a using clause alone governs which rows may be targeted, not what they may become",
);
check(
  "❗ the unsubscribe token is not readable by the member",
  /grant select \(profile_id, activity_digest, digest_prompt_dismissed_at, moderation_reminder, updated_at\) on public\.notification_settings to authenticated;/.test(
    dflat,
  ) && !/grant select[^;]*unsubscribe_token/.test(dflat),
  "a token readable by a client ends up in a network log, a crash report and an analytics payload",
);
check(
  "❗ a member holds NO insert or update grant on the table",
  !/grant insert[^;]*notification_settings/.test(dflat) &&
    !/grant update[^;]*notification_settings/.test(dflat),
  "PostgREST's upsert assigns profile_id in its DO UPDATE, which needs a grant nobody should have; the writes are functions instead",
);
check(
  "the two writes a member may make are named functions",
  /grant execute on function public\.set_activity_digest\(boolean\) to authenticated;/.test(dflat) &&
    /grant execute on function public\.dismiss_digest_prompt\(\) to authenticated;/.test(dflat),
);
check(
  "neither takes a member id",
  (() => {
    const set = fn("public.set_activity_digest")?.text ?? "";
    const dismiss = fn("public.dismiss_digest_prompt")?.text ?? "";
    return /values \( ?auth\.uid\(\)/.test(set) && /values \( ?auth\.uid\(\)/.test(dismiss);
  })(),
  "a member-id parameter would be an endpoint for unsubscribing other people",
);
check(
  "❗ dismissing cannot touch the preference",
  (() => {
    const dismiss = fn("public.dismiss_digest_prompt")?.text ?? "";
    return dismiss.length > 0 && !/activity_digest/.test(dismiss);
  })(),
  "a dismissal says 'stop asking me' and must not answer the question",
);
check(
  "both write policies are kept as the second layer",
  /for insert to authenticated with check \(profile_id = auth\.uid\(\)\)/.test(dflat) &&
    /for update to authenticated using \(profile_id = auth\.uid\(\)\) with check \(profile_id = auth\.uid\(\)\)/.test(
      dflat,
    ),
  "unreachable from a client today, and what stops a widened grant reaching somebody else's row",
);
check(
  "no delete grant",
  !/grant[^;]*delete[^;]*notification_settings/.test(dflat),
  "deleting the row would reset a member to 'never asked', which would make an unsubscribe undo itself",
);
check(
  "the token is random and long",
  /encode\(extensions\.gen_random_bytes\(32\), 'hex'\)/.test(dflat),
);
check(
  "the token is unique",
  /unsubscribe_token text not null unique/.test(dflat),
);
check(
  "the backfill manufactures no consent",
  /insert into public\.notification_settings \(profile_id\) select p\.id from public\.profiles p on conflict \(profile_id\) do nothing;/.test(
    dflat,
  ),
  "a row and a token, with activity_digest left null -- nobody has been asked",
);

// ---------------------------------------------------------------------------
section("Unsubscribing without a session");
// ---------------------------------------------------------------------------

const unsub = fn("public.unsubscribe_by_token");
check("unsubscribe_by_token is defined", Boolean(unsub));
const u = unsub?.text ?? "";
check(
  "it can only set the preference to false",
  /set activity_digest = false/.test(u) && !/activity_digest = true/.test(u),
  "one-way: coming back is done from the preferences screen, where consent can actually be established",
);
check(
  "❗ it answers the same way for an unknown token",
  /return true;/.test(u) && !/return false/.test(u),
  "a distinguishable answer turns the link into an oracle for testing whether an account exists",
);
check(
  "it rejects a short token without touching anything",
  /length\(btrim\(p_token\)\) < 32/.test(u),
);
check(
  "it is not callable by anon or authenticated",
  /revoke execute on function public\.unsubscribe_by_token\(text\) from public, anon, authenticated;/.test(
    dflat,
  ),
  "the service-role web route presents the token; the capability is the token, not the role",
);

// ---------------------------------------------------------------------------
section("Scheduling");
// ---------------------------------------------------------------------------

const doc = readFileSync(join(ROOT, "docs/21-activity-notifications.md"), "utf8");
check(
  "the runbook schedules it once a day, not more",
  /'30 2 \* \* \*'/.test(doc),
  "02:30 UTC is 08:00 IST",
);
check(
  "❗ the scheduler authenticates with a shared secret, not the service-role key",
  /x-digest-secret/.test(doc) && !/service_role_key/.test(doc),
  "the scheduler must prove it is the scheduler; it does not need to be omnipotent",
);
check(
  "the secret comes from Vault",
  /vault\.decrypted_secrets/.test(doc) && /ACTIVITY_DIGEST_CRON_SECRET/.test(doc),
);
check(
  "the url the job posts to starts null in the migration",
  /\('activity_digest_function_url', 'null'::jsonb\)/.test(d),
  "so a schedule created before the address is set calls nothing",
);
check(
  "the runbook says a dump comes first",
  /db dump --linked/.test(doc),
  "there is no PITR and no backups on this plan",
);
check(
  "❗ and does not offer restoring a dump as a routine rollback",
  /not a routine rollback|NOT a routine|last resort/i.test(doc),
  "restoring an older dump over live production would discard everything written since",
);

// ---------------------------------------------------------------------------
section("The deferred payment migration is still deferred");
// ---------------------------------------------------------------------------

check(
  "this migration says nothing about payments",
  !/payment|razorpay|subscription|premium/i.test(d),
);
check(
  "the payment migration is untouched and still present",
  files.includes("20261125110100_payment_mode_and_commercial_gate.sql"),
);

// ---------------------------------------------------------------------------
section("Eligibility: a confirmed address, and not a suppressed one");
// ---------------------------------------------------------------------------

const candidateFn = fn("public.activity_digest_candidates");
const reminderFn = fn("public.moderation_reminder_candidates");

check(
  "the candidate query asks `auth.users` for confirmation",
  !!candidateFn && /email_confirmed_at is not null/.test(candidateFn.text),
  "`email` is populated before any proof of receipt; `email_confirmed_at` is the proof",
);
check(
  "❗ and still selects no address",
  !!candidateFn && !/select[\s\S]*u\.email\b(?![_a-z])/.test(
    candidateFn.text.slice(candidateFn.text.indexOf("select e.id")),
  ),
  "a leak of this function's output must not be a leak of an address list",
);
check(
  "the candidate query excludes a suppressed member",
  !!candidateFn && /notification_suppressions/.test(candidateFn.text),
);
check(
  "by profile AND by the hash of the address on the account",
  !!candidateFn &&
    /s\.profile_id = p\.id/.test(candidateFn.text) &&
    /s\.email_hash = public\.notification_email_hash/.test(candidateFn.text),
  "the second catches a member who changed their address to one already suppressed",
);
check(
  "the moderator reminder requires a confirmed address too",
  !!reminderFn && /email_confirmed_at is not null/.test(reminderFn.text),
  "a moderator is enrolled by ADDRESS, so a typo matches whoever holds it",
);
check(
  "and excludes a suppressed moderator",
  !!reminderFn && /notification_suppressions/.test(reminderFn.text),
);

// ---------------------------------------------------------------------------
section("The suppression list");
// ---------------------------------------------------------------------------

const SUPP = "20261201100100_notification_suppressions.sql";
const supp = sql.find((f) => f.file === SUPP);
const suppText = supp ? strip(supp.text) : "";

check("the suppression migration exists", !!supp, SUPP);
/*
 * ❗ This asserted `files[files.length - 1] === SUPP` -- "it is the newest
 * migration" -- and that could not survive the next migration anybody wrote,
 * whatever it was about. It failed on
 * `20261204100100_photograph_visibility.sql`, which touches nothing in this
 * file's subject.
 *
 * The real dependency is the one worth asserting: the suppression list extends
 * the activity digest, so it has to sort AFTER it. That is a fact about these
 * two files and stays true however many migrations land later.
 *
 * Nothing about the notification implementation is changed by this -- only what
 * this checker claims.
 */
check(
  "it sorts after the activity digest it extends",
  !!supp && files.indexOf(SUPP) > files.indexOf(DIGEST),
  `${SUPP} must come after ${DIGEST}`,
);
check(
  "❗ the list stores a hash, never an address",
  /email_hash text not null/.test(suppText) &&
    !/\bemail text\b/.test(suppText.slice(suppText.indexOf("create table public.notification_suppressions"), suppText.indexOf("create index notification_suppressions_by_hash"))),
  "the table needs to answer 'is this one on the list', which needs no plaintext",
);
check(
  "the hash is SHA-256 of the lowercased, trimmed address",
  /digest\(lower\(btrim\(p_email\)\), 'sha256'\)/.test(suppText),
);
check(
  "❗ and nothing else is folded",
  !/replace\(.*'\.'/.test(suppText) && !/split_part\(.*'\+'/.test(suppText),
  "dot and plus folding are one provider's convention and would conflate distinct people",
);
check(
  "the list is service-role only: RLS on, every grant revoked",
  /alter table public\.notification_suppressions enable row level security/.test(suppText) &&
    /revoke all on public\.notification_suppressions from public, anon, authenticated/.test(suppText),
);
check(
  "it carries no RLS policy at all",
  !/create policy[^;]*notification_suppressions/.test(suppText),
  "whether Eraya can still reach somebody is not a member-facing fact",
);
check(
  "a suppression goes with the account",
  /references public\.profiles \(id\) on delete cascade/.test(suppText),
  "keyed on the profile, so it creates no retention category beyond deletion",
);
check(
  "❗ the migration defines no way to REMOVE a suppression",
  !/create or replace function public\.(un|remove_|clear_|delete_)[a-z_]*suppress/i.test(suppText) &&
    !/delete from public\.notification_suppressions/i.test(suppText),
  "the failure mode of a convenient one is somebody emptying the list to fix a quiet digest",
);
for (const name of [
  "notification_email_hash(text)",
  "notification_email_suppressed(text)",
  "suppress_notification_email(text, text, text, uuid)",
  "digest_sent_count_for_kind(text)",
]) {
  check(
    `${name.split("(")[0]} is revoked from public, anon and authenticated`,
    new RegExp(
      `revoke execute on function public\\.${name.replace(/[.()]/g, "\\$&")} from public, anon, authenticated`,
    ).test(suppText),
    "create function grants EXECUTE to PUBLIC, and anon inherits it",
  );
}
check(
  "the reason is constrained to the closed set the code uses",
  /check \(reason in \('hard_bounce', 'complaint', 'invalid_address', 'provider_suppressed', 'manual'\)\)/.test(
    suppText,
  ),
  "an unrecognised reason must RAISE rather than be recorded as something untrue",
);
check(
  "❗ the migration opens no switch",
  !/update public\.ops_config set value = 'true'/.test(suppText) &&
    !/activity_digest_enabled', 'true'/.test(suppText) &&
    !/moderation_reminder_enabled', 'true'/.test(suppText),
  "applying it must change what WOULD be sent and send nothing",
);
check(
  "and creates no schedule and installs no extension",
  !/cron\.schedule|create extension/.test(suppText),
);

// ---------------------------------------------------------------------------
section("The pilot ceiling");
// ---------------------------------------------------------------------------

check(
  "the member-only daily cap is five",
  /\('activity_digest_member_daily_cap', '5'::jsonb\)/.test(suppText),
);
check(
  "❗ it is a SECOND function, not a changed return type",
  /create or replace function public\.digest_sent_count_for_kind/.test(suppText) &&
    !/drop function[^;]*digest_sent_counts/.test(suppText),
  "`create or replace` refuses a changed return type, and a drop takes the grants with it",
);
check(
  "the shared counts function is left exactly as deployed",
  !/create or replace function public\.digest_sent_counts/.test(suppText),
  "so a worker already deployed keeps reading what it reads today",
);
const runText = readFileSync(
  join(ROOT, "supabase/functions/_shared/digest-run.ts"),
  "utf8",
);
check(
  "❗ the claim is told the SHARED ceiling, not the pilot one",
  /const dayCeiling = usage\.today \+ sharedBudget/.test(runText),
  "passing the pilot ceiling would make a five-a-day pilot refuse the moderator reminder",
);

// ---------------------------------------------------------------------------
section("Scheduler authentication");
// ---------------------------------------------------------------------------

const toml = readFileSync(join(ROOT, "supabase/config.toml"), "utf8");

/*
 * ❗ Each block read only as far as the NEXT section header.
 *
 * The first version of this check matched `verify_jwt = false` within 400
 * characters of `[functions.activity-digest]` -- and found it, in the
 * `[functions.resend-webhook]` block underneath. It reported the digest worker
 * as unauthenticated when the file said the opposite. A regex that can read
 * one section's value out of another section is not checking configuration.
 */
const tomlBlock = (name) => {
  const start = toml.indexOf(`[functions.${name}]`);
  if (start === -1) return null;
  const next = toml.indexOf("\n[", start + 1);
  return toml.slice(start, next === -1 ? toml.length : next);
};
const digestBlock = tomlBlock("activity-digest");
const hookBlock = tomlBlock("resend-webhook");

check(
  "config.toml states verify_jwt for the digest worker",
  !!digestBlock && /verify_jwt = true/.test(digestBlock),
  "it was absent, so the default applied and nothing said so",
);
check(
  "❗ and it is true, not false",
  !!digestBlock && !/verify_jwt = false/.test(digestBlock),
  "turning verification off removes a gate in order to repair a missing header",
);
check(
  "the bounce webhook is public, because Resend holds no session",
  !!hookBlock && /verify_jwt = false/.test(hookBlock),
);
check(
  "the runbook's schedule sends an Authorization header",
  /'Authorization',\s*\n?\s*'Bearer '/.test(doc),
  "secret alone is 401 UNAUTHORIZED_NO_AUTH_HEADER from the gateway",
);
check(
  "and reads it from Vault rather than inlining it",
  /vault\.decrypted_secrets[\s\S]{0,200}ERAYA_ANON_KEY|ERAYA_ANON_KEY[\s\S]{0,200}vault\.decrypted_secrets/.test(
    doc,
  ),
);
check(
  "the manual curl sends it too",
  /curl[\s\S]{0,300}Authorization: Bearer <anon key>/.test(doc),
  "the dry-run step was the other place the header was missing",
);
/* The ARGUMENTS, not the prose. The file explains at length why the flag was
   removed, so a plain grep for the flag finds the explanation and fails. */
const probeSrc = readFileSync(join(ROOT, "scripts/digest-function-probe.mjs"), "utf8");
const serveArgs = probeSrc.slice(
  probeSrc.indexOf('["supabase", "functions", "serve"'),
  probeSrc.indexOf("]", probeSrc.indexOf('["supabase", "functions", "serve"')),
);
check(
  "❗ the probe no longer serves with --no-verify-jwt",
  serveArgs.length > 0 && !/--no-verify-jwt/.test(serveArgs),
  "a harness more permissive than production cannot see a gate production has",
);
check(
  "and it does drive the webhook endpoint too",
  /functions\/v1\/resend-webhook/.test(probeSrc),
);

// ---------------------------------------------------------------------------
section("The bounce webhook");
// ---------------------------------------------------------------------------

const hook = readFileSync(join(ROOT, "supabase/functions/resend-webhook/index.ts"), "utf8");

check(
  "it verifies the signature before parsing the body",
  hook.indexOf("verifyResendSignature") < hook.indexOf("JSON.parse"),
  "the signature covers the RAW bytes, so parsing and re-serialising first breaks it",
);
check(
  "it reads the body as text, once",
  /await request\.text\(\)/.test(hook) && !/await request\.json\(\)/.test(hook),
);
check(
  "an unverified delivery is refused",
  /return json\(\{ error: "unauthorized" \}, 401\)/.test(hook),
);
check(
  "❗ and the reason goes to the log, not to the caller",
  /log\("resend_webhook_refused", \{ reason: check\.reason/.test(hook) &&
    /return json\(\{ error: "unauthorized" \}, 401\)/.test(hook) &&
    !/json\(\{[^}]*reason[^}]*\}, 401\)/.test(hook),
  "an endpoint that explains why a forgery failed is a tool for making a better one",
);
/*
 * The address reaches the database -- `p_email: entry.email` is the whole
 * operation -- so the property is not "the field is never referenced". It is
 * that no `log(` call carries it.
 */
const logCalls = hook.match(/log\(\s*"[^"]+",\s*\{[\s\S]*?\}\s*\)/g) ?? [];
check(
  "❗ no address is ever logged",
  logCalls.length > 0 && logCalls.every((call) => !/email|\bto\b/.test(call)),
  "a log line naming who bounced would retain members' addresses where nothing else does",
);
check(
  "and the address IS passed to the database, which is the point",
  /p_email: entry\.email/.test(hook),
);
check(
  "the secret comes from the environment, never a migration",
  /Deno\.env\.get\("RESEND_WEBHOOK_SECRET"\)/.test(hook) &&
    !/RESEND_WEBHOOK_SECRET/.test(suppText),
);
check(
  "a verified event it does nothing with still answers 2xx",
  /suppressions\.length === 0[\s\S]{0,200}return json\(\{ ok: true, suppressed: 0 \}\)/.test(hook),
  "Resend retries a non-2xx for hours; an ignored event is a success",
);
check(
  "but a failed WRITE answers 5xx so the delivery is retried",
  /return json\(\{ error: "write_failed" \}, 503\)/.test(hook),
);

// ---------------------------------------------------------------------------
console.log("");
if (failures.length === 0) {
  console.log(`${passed} of ${passed} invariants hold.`);
  console.log("");
  console.log("Structural only. These execute nothing. The decisions the worker");
  console.log("makes are exercised for real by `npm test`, the SQL by");
  console.log("`npm run digest:local`, and the entry point by `npm run digest:serve`.");
  process.exit(0);
}

console.log(`${passed} held, ${failures.length} FAILED:`);
for (const f of failures) console.log(`  - ${f.what}${f.detail ? ` (${f.detail})` : ""}`);
process.exit(1);
