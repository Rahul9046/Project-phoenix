/**
 * The engagement, retention and onboarding invariants that cannot be executed
 * on this machine.
 *
 *   npm run engagement:invariants
 *
 * There is no Docker here, so `20261207100100_engagement_measurement.sql`
 * cannot be run, and nothing in this repository can drive a real Android build
 * or a real browser. So each check below reads the migrations, the two clients
 * and the shared packages, and asserts something structural: that a grant is
 * absent, that a predicate is present, that a word appears in neither client,
 * that two unions agree.
 *
 * ---------------------------------------------------------------------------
 * What this is NOT
 * ---------------------------------------------------------------------------
 * Proof that any of it behaves this way. `eraya-client-guards-need-a-browser`
 * and `eraya-verify-gestures-on-device` are both in this repository's history
 * precisely because every static check passed while the thing was dead. A check
 * passing here means "the structure is right", never "the behaviour is
 * verified".
 *
 * ---------------------------------------------------------------------------
 * The checks that earn the most
 * ---------------------------------------------------------------------------
 * Three of them, and each guards a promise that would rot silently.
 *
 *   §2 -- the allowlist. An event name that is not on `product_events`'
 *   constraint is dropped in SILENCE, because `record_product_event` catches
 *   everything. `20260911100300` is the migration that learnt it: every event
 *   added by the migration before it was discarded on the way in and nothing
 *   said so. So the one new name is checked against the LAST constraint in
 *   migration order, which is what production runs.
 *
 *   §4 -- the old zero-argument view functions still exist. APKs on people's
 *   phones call `record_discovery_view()` and `record_profile_view()`. Dropping
 *   either, or giving it a parameter with a default, breaks discovery on every
 *   installed build -- and `express_interest` is worse still, because a second
 *   overload makes the two-argument call ambiguous and interest stops working
 *   for everybody who has not updated.
 *
 *   §6 -- consent. Nothing in either client may default anybody in, collapse a
 *   dismissal into a decline, or write `activity_digest` by any route other
 *   than the definer function that takes the id from the session.
 *
 * It needs no credentials, makes no network call, and writes nothing.
 */

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const MIGRATIONS = "supabase/migrations";
const THIS = "20261207100100_engagement_measurement.sql";

const files = readdirSync(join(ROOT, MIGRATIONS))
  .filter((f) => f.endsWith(".sql"))
  .sort();

const sql = files.map((f) => ({
  file: f,
  text: readFileSync(join(ROOT, MIGRATIONS, f), "utf8"),
}));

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
 * Flattened, with comments removed FIRST.
 *
 * ❗ The order is load-bearing and `digest-invariants.mjs` paid for the lesson:
 * `flat()` collapses a `--` comment onto the line below it, so a comment's
 * words read as part of the statement. Half of this file asserts that a word is
 * ABSENT, and every one of those checks would be meaningless against text where
 * the explanatory comment saying "there is no such column" counts as the
 * column.
 *
 * Block comments first, then line comments: a `--` inside a block would
 * otherwise eat the rest of the line including the block's terminator.
 */
const strip = (s) =>
  flat(s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, " "));

function read(path) {
  const full = join(ROOT, path);
  if (!existsSync(full)) {
    failures.push({ what: `missing file ${path}`, detail: "" });
    console.log(`  FAIL  missing file ${path}`);
    return "";
  }
  return readFileSync(full, "utf8");
}

/** Source with its JS/TS comments removed, for absence checks. */
const code = (path) =>
  read(path)
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^\s*\/\/[^\n]*/gm, " ");

/** The last body of a SQL function, across every migration, in order. */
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

const allSql = sql.map((s) => s.text).join("\n");
const allSqlStripped = strip(allSql);

// ---------------------------------------------------------------------------
section("1. The migration is where it says it is");
// ---------------------------------------------------------------------------

check(
  "the migration file exists and is the newest",
  files.includes(THIS) && files[files.length - 1] === THIS,
  `newest is ${files[files.length - 1]}`,
);

const mine = strip(read(`${MIGRATIONS}/${THIS}`));

check(
  "it is additive: no drop table, no drop column, no delete, no update of member data",
  !/drop table|drop column|\bdelete from\b/.test(mine) &&
    !/update public\.profiles set/.test(mine),
  "a migration that rewrites member rows cannot be rolled back",
);

// ---------------------------------------------------------------------------
section("2. The allowlist, which fails in silence when it is wrong");
// ---------------------------------------------------------------------------

const constraints = [
  ...allSqlStripped.matchAll(
    /constraint product_events_known_event check \(\s*event in \(([^)]*)\)/g,
  ),
];
const allowed = new Set(
  constraints.length
    ? [...constraints[constraints.length - 1][1].matchAll(/'([a-z_]+)'/g)].map(
        (m) => m[1],
      )
    : [],
);

check(
  "the LAST known-event constraint is the one this migration writes",
  constraints.length > 0 &&
    strip(read(`${MIGRATIONS}/${THIS}`)).includes(
      "constraint product_events_known_event",
    ),
  `${constraints.length} constraint definitions found`,
);
check(
  "`session_opened` is on it",
  allowed.has("session_opened"),
  [...allowed].join(", "),
);
check(
  "and every name that was already on it still is",
  [
    "membership_screen_viewed",
    "payment_plan_selected",
    "payment_order_created",
    "payment_checkout_opened",
    "payment_cancelled",
    "payment_failed",
    "payment_verified",
    "premium_activated",
    "registration_started",
    "onboarding_completed",
    "discovery_viewed",
    "profile_viewed",
    "interest_expressed",
    "connection_created",
    "conversation_started",
  ].every((name) => allowed.has(name)),
  "dropping and recreating the constraint is how a name gets lost",
);

// ---------------------------------------------------------------------------
section("3. record_session_open");
// ---------------------------------------------------------------------------

const sessionFn = fn("public.record_session_open");

check("the function is declared", Boolean(sessionFn), "");

if (sessionFn) {
  const body = sessionFn.text;

  check(
    "it is security definer with a SET clause, so its revoke actually holds",
    /security definer/.test(body) && /set search_path = public/.test(body),
    "eraya-inlinable-function-revoke-hole: a plain-SQL function with neither can have its revoke ignored on a warmed connection",
  );
  check(
    "the actor comes from the session and is never a parameter",
    /auth\.uid\(\)/.test(body) && !/p_actor|p_profile|actor_id/.test(body),
    "an actor parameter would let any member attribute activity to anybody",
  );
  check(
    "it records nothing but the event, the actor and the platform",
    /insert into public\.product_events \(event, actor, platform\)/.test(body),
    "no screen, no route, no duration, no device, no address",
  );
  check(
    "the platform is narrowed to the three the table allows",
    /'android', 'ios', 'web'/.test(body),
    "a value outside the three would fail the table constraint and be swallowed",
  );
  check(
    "an unrecognised platform becomes null rather than losing the row",
    /else null/.test(body),
    "the session count is the part nothing else can reconstruct",
  );
  check(
    "it deduplicates to one row per actor, per platform, per day",
    /event = 'session_opened'/.test(body) &&
      /platform is not distinct from/.test(body) &&
      /date_trunc\('day', e\.occurred_at, 'UTC'\) = date_trunc\('day', now\(\), 'UTC'\)/.test(
        body,
      ),
    "called on every foreground, so the cheap bound has to be here",
  );
  check(
    "the day boundary names UTC explicitly rather than inheriting the connection's TimeZone",
    !/date_trunc\('day', (e\.)?occurred_at\)/.test(body) &&
      !/date_trunc\('day', now\(\)\)/.test(body),
    "the two-argument date_trunc is only STABLE, so the index cannot use it -- and a check " +
      "and a constraint that disagree about which day it is would deduplicate differently",
  );
  /*
   * ❗ The one that would have shipped a broken promise.
   *
   * `if exists (...) then return; end if; insert` is TWO statements. At READ
   * COMMITTED two calls that arrive together both see no row and both insert,
   * and `npm run engagement:local` §3 measured exactly that: eight simultaneous
   * calls wrote three rows. The `exists` is a fast path; the unique index is
   * the guarantee.
   */
  check(
    "the insert cannot duplicate under concurrency",
    /on conflict do nothing/.test(body),
    "the exists check is raceable -- measured at 3 rows from 8 simultaneous calls",
  );
  check(
    "a null platform is its own bucket, so a client that sends nothing still counts",
    /is not distinct from/.test(body),
    "`=` against null is null, which would record a row per foreground",
  );
  check(
    "it never raises",
    /exception when others then/.test(body),
    "a home screen that failed because its measurement failed would be worse than no measurement",
  );

  check(
    "revoked from public AND anon, then granted to authenticated",
    /revoke execute on function public\.record_session_open\(text\) from public, anon;/.test(
      allSqlStripped,
    ) &&
      /grant execute on function public\.record_session_open\(text\) to authenticated;/.test(
        allSqlStripped,
      ),
    "revoking from anon alone does nothing: `create function` grants EXECUTE to PUBLIC and anon inherits it",
  );
  check(
    "not granted to anon or to public anywhere",
    !/grant execute on function public\.record_session_open\(text\) to (public|anon)/.test(
      allSqlStripped,
    ),
  );
}

/*
 * ---------------------------------------------------------------------------
 * The unique index, which is what actually holds "at most once per day"
 * ---------------------------------------------------------------------------
 *
 * `docs/24-engagement-measurement.md` defines a **session** as "one
 * `session_opened` row: one member, one platform, one UTC day". A duplicate
 * therefore does not merely add a row -- it inflates the single figure the
 * event exists to produce, in the same direction the migration was written to
 * correct.
 *
 * ❗ `nulls not distinct` is the half that is easy to lose. Under the DEFAULT
 * `nulls distinct` every NULL is unique to itself, so the index would constrain
 * the three named platforms and let the NULL bucket grow one row per concurrent
 * call -- and the NULL bucket is where an absent or unrecognised platform
 * lands, which is the one figure nothing else can reconstruct. Mutation-tested:
 * recreating the index without it fails `engagement:local` §3's platform-less
 * burst and nothing else.
 */
const sessionIndex =
  /create unique index[^;]*product_events_one_session_per_day_idx[^;]*;/i.exec(
    mine,
  )?.[0] ?? "";

check(
  "a unique index backs the deduplication",
  Boolean(sessionIndex),
  "the function's exists check alone is raceable",
);
check(
  "it is NULLS NOT DISTINCT, so the null-platform bucket is covered too",
  /nulls not distinct/i.test(sessionIndex),
  "the default makes every null unique to itself, leaving the one unreconstructable bucket open",
);
check(
  "it keys on actor, the UTC day and the platform",
  /\(\s*actor\s*,\s*date_trunc\('day',\s*occurred_at,\s*'UTC'\)\s*,\s*platform\s*\)/i.test(
    sessionIndex,
  ),
  "the three-argument date_trunc is the IMMUTABLE one and the only indexable form",
);
check(
  "it is partial on the event, so it costs the other fifteen names nothing",
  /where\s+event\s*=\s*'session_opened'/i.test(sessionIndex) &&
    /actor is not null/i.test(sessionIndex),
  "the three trigger-written events are the only rows with a null actor",
);

// ---------------------------------------------------------------------------
section("4. ❗ Builds already on people's phones still work");
// ---------------------------------------------------------------------------

check(
  "record_discovery_view() is not dropped",
  !/drop function (if exists )?public\.record_discovery_view/.test(
    allSqlStripped,
  ),
  "v0.1.8 and earlier call it with no arguments",
);
check(
  "record_profile_view() is not dropped",
  !/drop function (if exists )?public\.record_profile_view/.test(
    allSqlStripped,
  ),
);
check(
  "neither gained a parameter, which would make the no-argument call ambiguous",
  !/create or replace function public\.record_discovery_view\s*\(\s*[a-z]/.test(
    allSqlStripped,
  ) &&
    !/create or replace function public\.record_profile_view\s*\(\s*[a-z]/.test(
      allSqlStripped,
    ),
  "a default does not help: two overloads make the two-arg call ambiguous (42725)",
);
check(
  "express_interest still takes exactly (uuid, interest_kind)",
  !/create or replace function public\.express_interest\([\s\S]{0,200}?platform/.test(
    allSql,
  ),
  "interest is the one call that must never break on an old build",
);
check(
  "the new column is nullable, with no default and no backfill",
  /add column if not exists profile_prompt_dismissed_at timestamptz/.test(
    mine,
  ) &&
    !/profile_prompt_dismissed_at timestamptz not null/.test(mine) &&
    !/profile_prompt_dismissed_at timestamptz default/.test(mine) &&
    !/set profile_prompt_dismissed_at/.test(mine),
  "null means 'has not closed it', which is true of every existing profile",
);

// ---------------------------------------------------------------------------
section("5. The two clients record the same names, and they are all allowed");
// ---------------------------------------------------------------------------

const webAnalytics = read("apps/web/src/features/membership/analytics.ts");
const mobileAnalytics = read("apps/mobile/src/features/membership/analytics.ts");

const unionOf = (text) => {
  const m = /export type ProductEvent\s*=([\s\S]*?);/.exec(text);
  return new Set(m ? [...m[1].matchAll(/"([a-z_]+)"/g)].map((x) => x[1]) : []);
};

const webEvents = unionOf(webAnalytics);
const mobileEvents = unionOf(mobileAnalytics);

check(
  "both clients declare a ProductEvent union",
  webEvents.size > 0 && mobileEvents.size > 0,
  `web ${webEvents.size}, mobile ${mobileEvents.size}`,
);
check(
  "the two unions are identical",
  webEvents.size === mobileEvents.size &&
    [...webEvents].every((e) => mobileEvents.has(e)),
  `web only: ${[...webEvents].filter((e) => !mobileEvents.has(e)).join(", ") || "none"}; mobile only: ${[...mobileEvents].filter((e) => !webEvents.has(e)).join(", ") || "none"}`,
);
check(
  "every name either client records is on the constraint",
  [...webEvents, ...mobileEvents].every((e) => allowed.has(e)),
  `unrecordable: ${[...new Set([...webEvents, ...mobileEvents])].filter((e) => !allowed.has(e)).join(", ") || "none"}`,
);
check(
  "both carry a platform on every event they record",
  /platform,/.test(mobileAnalytics) &&
    /platform: "web"/.test(read("apps/web/src/features/members/data.ts")),
  "3034 of 3060 existing rows have a null platform",
);
check(
  "the session event goes through record_session_open, not record_product_event",
  /rpc\("record_session_open"/.test(mobileAnalytics) &&
    /rpc\("record_session_open"/.test(
      read("apps/web/src/features/app-shell/SessionActivity.tsx"),
    ),
  "the per-day deduplication must be in Postgres, not in a React effect",
);
check(
  "the web records a session from the signed-in layout only",
  /<SessionActivity \/>/.test(read("apps/web/src/app/(app)/layout.tsx")),
  "both gates have already run there, so it cannot fire for a visitor",
);
check(
  "the app records a session from inside the onboarded tabs only",
  /<SessionActivity \/>/.test(read("apps/mobile/app/(tabs)/_layout.tsx")),
);
check(
  "neither session recorder sends a route, a screen or a duration",
  !/pathname|usePathname|duration|referrer|screen:/.test(
    code("apps/web/src/features/app-shell/SessionActivity.tsx") +
      code("apps/mobile/src/features/activity/SessionActivity.tsx"),
  ),
  "the question is 'did they come back', and one row a day answers it",
);

// ---------------------------------------------------------------------------
section("6. ❗ Consent: nobody is opted in, and a dismissal is not a decline");
// ---------------------------------------------------------------------------

const webNotif = code("apps/web/src/features/account/notifications.ts");
const appNotif = code("apps/mobile/src/features/account/notifications.ts");
const appPrompt = code("apps/mobile/src/features/account/DigestOptInPrompt.tsx");
const webPrompt = code("apps/web/src/features/account/DigestOptInPrompt.tsx");
const appPref = code("apps/mobile/app/you/notifications.tsx");

check(
  "the app writes the preference through set_activity_digest",
  /rpc\("set_activity_digest"/.test(appNotif),
  "an upsert assigns profile_id in the conflict clause and answers 42501",
);
check(
  "the app never upserts notification_settings",
  !/notification_settings[\s\S]{0,200}\.upsert\(/.test(appNotif),
  "eraya-postgrest-upsert-needs-pk-update",
);
check(
  "the app never updates or inserts notification_settings directly",
  !/from\("notification_settings"\)[\s\S]{0,80}\.(update|insert)\(/.test(
    appNotif,
  ),
  "the grant is read-only; the two writes go through named definer functions",
);
check(
  "dismissing goes through dismiss_digest_prompt, which cannot touch the preference",
  /rpc\("dismiss_digest_prompt"/.test(appNotif),
  "collapsing a dismissal into a decline is the product answering for somebody",
);
check(
  "no client writes activity_digest as a literal true",
  !/activity_digest:\s*true/.test(appNotif + webNotif + appPrompt + webPrompt),
  "nothing may default anybody in",
);
check(
  "neither prompt preselects an answer",
  !/defaultChecked|selected:\s*true|checked\s*=\s*\{true\}/.test(
    appPrompt + webPrompt,
  ),
  "a default would be a suggestion the member has to notice to disagree with",
);
check(
  "both prompts are gated on never-answered AND never-dismissed",
  /preference === null &&[\s\S]{0,60}!settings\.promptDismissed/.test(
    appPrompt,
  ) &&
    /preference === null &&[\s\S]{0,60}!settings\.promptDismissed/.test(
      webPrompt,
    ),
  "a member who unsubscribed by email must never be asked again by a prompt",
);
check(
  "the app's preference screen offers two explicit choices, not a Switch",
  /accessibilityRole="radiogroup"/.test(appPref) && !/<Switch/.test(appPref),
  "an off switch is a claim about a decision the member has not made",
);
check(
  "the app renders nothing when the schema cannot be reached",
  /available: false/.test(appNotif) && /settings\.available/.test(appPref),
  "a live control whose writes cannot land is worse than no control",
);
check(
  "the app's notification row is only shown once the schema has answered",
  /digestAvailable/.test(code("apps/mobile/app/you/settings.tsx")),
);
check(
  "the honest 'not built yet' card is gone from Settings",
  !/mobileAccount\.notBuiltTitle/.test(
    read("apps/mobile/app/you/settings.tsx"),
  ),
  "it is no longer true: the digest is deployed and runs daily",
);
check(
  "no client reads or writes the pilot's send ceiling or the kill switch",
  !/activity_digest_enabled|digest_daily_cap|activity_digest_default_optin/.test(
    appNotif + appPrompt + appPref + webNotif + webPrompt,
  ),
  "the caps, the suppression list and the switch stay server-side",
);
check(
  "nothing in either client reads unsubscribe_token",
  !/unsubscribe_token/.test(appNotif + webNotif + appPrompt + webPrompt),
  "it has no use on a signed-in screen and would end up in a crash report",
);

// ---------------------------------------------------------------------------
section("7. Profile completeness");
// ---------------------------------------------------------------------------

const completeness = read("packages/completeness/src/index.ts");
const completenessCode = code("packages/completeness/src/index.ts");

check(
  "the calculation is shared, not duplicated per client",
  /@eraya\/completeness/.test(read("apps/web/src/features/members/data.ts")) &&
    /@eraya\/completeness/.test(
      read("apps/mobile/src/features/account/profile-completion.ts"),
    ),
  "two copies of one rule always drift",
);
check(
  "❗ photo_visibility is not an input to it",
  !/photo_visibility|photoVisibility|connections_only/.test(completenessCode),
  "a member who restricted their photographs has not left anything out",
);
check(
  "a pending photograph is reported as awaiting, never as missing",
  /awaiting/.test(completeness) &&
    /hasPendingPhoto \? "awaiting"/.test(completenessCode),
  "9 members have uploaded a photograph nobody can see yet",
);
check(
  "grandfathered counts as visible, exactly as approved does",
  /state === "approved" \|\| state === "grandfathered"/.test(completenessCode),
  "43 of the 54 member photographs are grandfathered",
);
check(
  "the phone is not counted",
  !/phone/.test(completenessCode),
  "verification is optional: a choice is not an omission",
);
check(
  "neither client reads moderation state from member_photos",
  !/member_photos/.test(
    code("apps/mobile/src/features/account/profile-completion.ts") +
      code("apps/web/src/features/members/data.ts"),
  ),
  "that view hides a pending photograph from its own owner's client",
);
check(
  "the dismissal is read in a select of its own",
  /select\("profile_prompt_dismissed_at"\)/.test(
    code("apps/web/src/features/members/data.ts"),
  ) &&
    /select\("profile_prompt_dismissed_at"\)/.test(
      code("apps/mobile/src/features/account/profile-completion.ts"),
    ),
  "selecting it beside `about` would fail the whole statement with 42703 before the migration lands",
);
check(
  "an absent column degrades to 'not dismissed' rather than to an error",
  /COLUMN_ABSENT/.test(
    code("apps/web/src/features/members/data.ts") +
      code("apps/mobile/src/features/account/profile-completion.ts"),
  ),
);
check(
  "the dismissal is an own-row profile update, with no id parameter",
  /\.eq\("id", user\.id\)/.test(
    code("apps/web/src/features/account/profile-prompt.ts"),
  ) &&
    /\.eq\("id", me\)/.test(
      code("apps/mobile/src/features/account/profile-completion.ts"),
    ),
);
check(
  "the prompt renders nothing when the only outstanding item is under review",
  /missing\.length === 0 && !waitingOnPhoto/.test(
    code("apps/web/src/features/account/ProfileCompletionPrompt.tsx"),
  ) &&
    /missing\.length === 0 && !waitingOnPhoto/.test(
      code("apps/mobile/app/(tabs)/home.tsx"),
    ),
  "asking those 9 members for a photograph loses track of what they gave",
);
check(
  "no completeness percentage, ring or score is rendered on either home",
  !/percent|progressRing|%\s*complete/i.test(
    code("apps/web/src/features/account/ProfileCompletionPrompt.tsx") +
      code("apps/mobile/app/(tabs)/home.tsx"),
  ),
  "a score on a person's profile is a chore with a mark out of ten",
);

// ---------------------------------------------------------------------------
section("8. The story step cannot become a gate");
// ---------------------------------------------------------------------------

const webFlow = read("apps/web/src/features/auth/flow.ts");
const appRouting = read("apps/mobile/src/features/auth/routing.ts");

check(
  "the step exists on both clients",
  /story: "\/onboarding\/story"/.test(webFlow) &&
    /story: "\/onboarding\/story"/.test(appRouting),
);
check(
  "❗ nextRoute does not derive it from a missing answer",
  !/authRoutes\.story;/.test(
    webFlow.slice(webFlow.indexOf("export function nextRoute")),
  ),
  "'has written nothing' must never mean 'unfinished'",
);
check(
  "❗ nextRouteFor does not derive it either",
  !/return routes\.story/.test(
    appRouting.slice(appRouting.indexOf("export function nextRouteFor")),
  ),
  "94 members already have nothing written and must not be pulled back in",
);
check(
  "it is reached from the languages step, on both clients",
  /routes\.story/.test(read("apps/mobile/app/onboarding/languages.tsx")) &&
    /authRoutes\.story/.test(
      read("apps/web/src/features/auth/screens/LanguagesScreen.tsx"),
    ),
);
check(
  "both screens can be continued past with nothing typed",
  /canContinue\b/.test(read("apps/mobile/app/onboarding/story.tsx")) &&
    !/disabled=\{!wrote\}/.test(
      read("apps/web/src/features/auth/screens/StoryScreen.tsx"),
    ),
);
check(
  "skipping does not write, so it cannot delete what somebody typed",
  /function skip\(\) \{[\s\S]{0,200}router\.push/.test(
    code("apps/web/src/features/auth/screens/StoryScreen.tsx"),
  ) &&
    !/function skip\(\)[\s\S]{0,200}saveStory/.test(
      code("apps/web/src/features/auth/screens/StoryScreen.tsx"),
    ),
);
/*
 * ❗ BOTH columns, on BOTH clients, named individually.
 *
 * The first version of this check tested one regex per file, and
 * `engagement:invariants:mutations` found it: turning `about` into `?? ""` left
 * `looking_for` on the next line still matching, so the suite stayed green over
 * a real defect. A check that any one line in a file is right establishes
 * nothing about the line that was changed.
 */
for (const [label, path] of [
  ["the website", "apps/web/src/features/auth/actions.ts"],
  ["the app", "apps/mobile/src/features/onboarding/data.ts"],
]) {
  const text = code(path);
  check(
    `blank is stored as NULL rather than as an empty string -- ${label}, about`,
    /next\.about = values\.about\?\.trim\(\) \|\| null/.test(text),
    "'' and NULL are identical to a reader and very different to every count",
  );
  check(
    `blank is stored as NULL rather than as an empty string -- ${label}, looking_for`,
    /next\.looking_for = values\.lookingFor\?\.trim\(\) \|\| null/.test(text),
  );
}
check(
  "saveStory does not advance onboarding_stage",
  !/export async function saveStory[\s\S]{0,1500}onboarding_stage/.test(
    code("apps/web/src/features/auth/actions.ts"),
  ),
  "typing in an optional box on the account screen is not starting onboarding",
);
check(
  "the photograph step says what review and visibility mean, on both clients",
  /onboarding\.photo\.reviewNote/.test(
    read("apps/web/src/features/auth/screens/PhotoScreen.tsx"),
  ) &&
    /onboarding\.photo\.reviewNote/.test(
      read("apps/mobile/app/onboarding/photo.tsx"),
    ) &&
    /onboarding\.photo\.visibilityNote/.test(
      read("apps/web/src/features/auth/screens/PhotoScreen.tsx"),
    ) &&
    /onboarding\.photo\.visibilityNote/.test(
      read("apps/mobile/app/onboarding/photo.tsx"),
    ),
);
check(
  "nothing auto-approves a photograph or turns on the moderator reminder",
  !/approve_photo|moderation_reminder/.test(
    code("apps/web/src/features/auth/screens/PhotoScreen.tsx") +
      code("apps/mobile/app/onboarding/photo.tsx") +
      code("packages/completeness/src/index.ts") +
      mine,
  ),
  "the owner asked for neither",
);

// ---------------------------------------------------------------------------
section("9. Email hints suggest and never correct");
// ---------------------------------------------------------------------------

const hints = read("packages/email-hints/src/index.ts");
const hintsCode = code("packages/email-hints/src/index.ts");

check(
  "the module is pure: no network, no database, no imports at all",
  !/^import /m.test(hints) &&
    !/fetch\(|supabase|createClient/.test(hintsCode),
  "❗ it runs before anybody is authenticated; an answer that varied with what Eraya knows would be an account-existence oracle",
);
check(
  "it knows nothing about suppressions or confirmations",
  !/suppress|bounce|confirmed|notification_deliveries/.test(hintsCode),
  "6 hard-bounced addresses are recorded and none is reachable from here",
);
check(
  "a country suffix is never replaced with a different one",
  /COM_LOOKALIKES/.test(hintsCode) &&
    !/"cn"|"ru"|"uk"|"in",/.test(
      /COM_LOOKALIKES[^;]*;/.exec(hintsCode)?.[0] ?? "",
    ),
  "the first version offered yahoo.in for yahoo.cn, which is a real Yahoo domain",
);
check(
  "both clients put the suggestion to the member instead of applying it",
  /typoAccept/.test(read("apps/web/src/features/auth/components/EmailAuthForm.tsx")) &&
    /typoKeep/.test(read("apps/web/src/features/auth/components/EmailAuthForm.tsx")) &&
    /typoAccept/.test(read("apps/mobile/app/sign-in.tsx")) &&
    /typoKeep/.test(read("apps/mobile/app/sign-in.tsx")),
  "somebody does own rahul@gmil.com",
);
check(
  "neither client sends while a suggestion is unanswered",
  /if \(hint && suggestion === null\) \{[\s\S]{0,80}return;/.test(
    code("apps/web/src/features/auth/components/EmailAuthForm.tsx"),
  ) &&
    /if \(hint && suggestion === null\) \{[\s\S]{0,80}return;/.test(
      code("apps/mobile/app/sign-in.tsx"),
    ),
);
check(
  "accepting a suggestion fills the field rather than sending straight away",
  /setEmail\(suggestion\)/.test(
    code("apps/web/src/features/auth/components/EmailAuthForm.tsx"),
  ) && /setEmail\(suggestion\)/.test(code("apps/mobile/app/sign-in.tsx")),
  "one code path sends, not two",
);
check(
  "the app's resend is behind the same 60-second wait the website enforces",
  /RESEND_AFTER_SECONDS = 60/.test(read("apps/mobile/app/check-email.tsx")) &&
    /resendIn > 0/.test(code("apps/mobile/app/check-email.tsx")),
  "the email rate limit is account-wide, not per member",
);
check(
  "the wait starts only on a confirmed send",
  /if \(result\.ok\) setResendAt/.test(code("apps/mobile/app/check-email.tsx")),
  "a failed attempt spent none of the shared budget",
);
check(
  "Google is emphasised on signup and nothing is removed",
  /emphasiseFirstProvider/.test(
    read("apps/web/src/features/auth/screens/SignupScreen.tsx"),
  ) &&
    /emailHref/.test(
      read("apps/web/src/features/auth/components/AuthMethods.tsx"),
    ) &&
    /auth\.email\.label/.test(read("apps/mobile/app/sign-in.tsx")),
  "a product that hides the way in that needs no Google account has decided who may join",
);
check(
  "login is NOT re-weighted, only signup",
  !/emphasiseFirstProvider/.test(
    read("apps/web/src/features/auth/screens/LoginScreen.tsx"),
  ),
  "somebody signing in already knows which door they came through",
);

// ---------------------------------------------------------------------------
section("10. Six languages, and no new English in a component");
// ---------------------------------------------------------------------------

const LOCALES = ["en", "hi", "bn", "mr", "te", "ta"];
const NEW_KEYS = [
  "completeness.about.label",
  "completeness.lookingFor.label",
  "completeness.photo.label",
  "completeness.oneLeft",
  "completeness.fewLeft",
  "completeness.photoWaiting",
  "onboarding.story.title",
  "onboarding.story.ideasTitle",
  "onboarding.story.skipCta",
  "onboarding.photo.reviewNote",
  "onboarding.photo.visibilityNote",
  "auth.email.typoTitle",
  "auth.email.typoAccept",
  "auth.email.typoKeep",
  "auth.email.sentSpamHint",
  "auth.email.sentWrongAddress",
  "auth.providers.googleHint",
  "account.navNotifications",
  "account.notifications.rowHint",
  "account.storyTitle",
  "home.completionTitle",
  "home.completionBody",
];

for (const locale of LOCALES) {
  const text = read(`packages/i18n/src/locales/${locale}.ts`);
  const leaf = (key) => `${key.split(".").pop()}:`;
  const absent = NEW_KEYS.filter((key) => !text.includes(leaf(key)));
  check(
    `${locale} carries every new key`,
    absent.length === 0,
    absent.join(", "),
  );
}

check(
  "the placeholders in the completeness sentences match in all six",
  LOCALES.every((locale) => {
    const text = read(`packages/i18n/src/locales/${locale}.ts`);
    const one = /oneLeft: "([^"]*)"/.exec(text)?.[1] ?? "";
    const few = /fewLeft: "([^"]*)"/.exec(text)?.[1] ?? "";
    return one.includes("{item}") && few.includes("{items}");
  }),
  "a translated placeholder survives into the sentence the member reads",
);

// ---------------------------------------------------------------------------
console.log("");
if (failures.length === 0) {
  console.log(`${passed} of ${passed} invariants hold.`);
  console.log("");
  console.log("Structural only. These execute nothing: no migration is run, no");
  console.log("screen is rendered and no device is driven. The pure logic is");
  console.log("exercised for real by `npm test`; the SQL needs a local stack.");
  process.exit(0);
}

console.log(`${passed} held, ${failures.length} FAILED:`);
for (const f of failures) {
  console.log(`  - ${f.what}${f.detail ? ` (${f.detail})` : ""}`);
}
process.exit(1);
