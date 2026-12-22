/**
 * The access-control invariants that cannot be executed on this machine.
 *
 *   npm run security:invariants
 *
 * There is no Docker here and no Deno, so no migration can be run and no RLS
 * policy can be exercised. `npm run security` does exercise them -- against
 * **production**, by creating and deleting throwaway auth users -- which is why
 * it is not something to reach for casually, and why nine of its assertions
 * have stood unverified since its fixtures stopped being onboarded.
 *
 * This closes part of that gap without touching anything. Every check below
 * resolves the *last* definition of a policy, function or type across the
 * migrations in filename order -- which is what production runs, since a later
 * migration replaces an earlier one -- and asserts something structural about
 * it: which columns a type carries, whether a policy has a `with check` as well
 * as a `using`, whether a derivation names the one provider that counts.
 *
 * ---------------------------------------------------------------------------
 * What this is NOT
 * ---------------------------------------------------------------------------
 * Proof that the database behaves this way. A policy that reads correctly can
 * still be wrong against real rows, and this file cannot tell the difference --
 * the religion redirect trap and the dead drag handler are both in this
 * repository's history precisely because every static check passed while the
 * thing was broken.
 *
 * These are a floor, not a ceiling. They catch a policy that was deleted,
 * narrowed, or never written. They do not catch one that is subtly mis-scoped.
 * So a check passing here means "the structure is right", never "the assertion
 * is verified".
 *
 * The nine assertions in `security-probe.mjs` were run for the first time on
 * 2026-11-26, against a local stack, and each was then shown to FAIL when the
 * rule it depends on was removed -- `npm run security:local:mutations`. That is
 * the verification; this file is still only the floor beneath it.
 *
 * It needs no credentials, makes no network call, and writes nothing.
 */

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const DIR = "supabase/migrations";

const files = readdirSync(join(ROOT, DIR))
  .filter((f) => f.endsWith(".sql"))
  .sort();

/** Every migration, in the order production applied them. */
const sql = files.map((f) => ({
  file: f,
  text: readFileSync(join(ROOT, DIR, f), "utf8"),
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

/** Collapse whitespace, so a policy matches regardless of how it was wrapped. */
const flat = (s) => s.replace(/\s+/g, " ").trim();

/**
 * The last `create policy` for one table and command.
 *
 * Last, not first: a migration may drop and recreate a policy, and the earlier
 * body is then of historical interest only.
 *
 * ❗ `matching` is not optional for `storage.objects`, and the reason is a
 * regression this file actually suffered rather than a hypothetical one.
 *
 * Every policy on that table lives in one namespace whatever bucket it is
 * about. On 2026-12-21 the beta programme added four of them for the
 * `beta-screenshots` bucket, and because this function keeps the LAST match,
 * every photograph assertion below silently began reading
 * "Moderators read beta screenshots" instead of
 * "Members read approved photos of people they may see" — six checks failing
 * at once and describing a policy nobody had touched.
 *
 * The header of this file warns that a passing check here only means the
 * structure is right. This is the other half of that warning: a FAILING check
 * can also be about the wrong structure. So a caller that reasons about one
 * bucket says which, and the filter is applied to the policy body.
 */
function policy(table, command, matching = null) {
  let found = null;
  for (const { file, text } of sql) {
    for (const statement of statementsStartingWith(text, "create policy")) {
      const t = flat(statement);
      if (!t.includes(`on ${table}`)) continue;
      if (!new RegExp(`for ${command}\\b`).test(t) && !/ for all\b/.test(t)) continue;
      if (matching && !matching.test(t)) continue;
      found = { file, text: t };
    }
  }
  return found;
}

/**
 * Policies about the photographs bucket, and never about any other.
 *
 * Both buckets' policies are keyed on `bucket_id`, so the literal is the one
 * thing that reliably separates them — a policy name can be reworded and the
 * file it lives in can be superseded.
 */
const PHOTOS_BUCKET = /bucket_id = 'profile-photos'/;

/**
 * Whole SQL statements beginning with a keyword, however long they are.
 *
 * ❗ WHY THIS EXISTS, because it is a correction rather than a tidy-up.
 *
 * `policy()` used to match `/create policy[\s\S]{0,900}?;/`. A policy longer
 * than 900 characters therefore matched NOTHING -- the lazy quantifier never
 * reached the terminating semicolon -- and the loop silently kept the last
 * SHORTER policy it had seen. Measured on this repository: asking for the
 * `storage.objects` SELECT policy returned the one from
 * `20261126120100_photograph_block_enforcement.sql`, which
 * `20261127100100_content_moderation.sql` dropped and replaced a year's worth
 * of commentary ago. Every assertion made against it was an assertion about a
 * policy production has not run since.
 *
 * That is the exact failure mode this whole file warns about in its header --
 * "a check passing here means the structure is right" -- except the structure
 * being read was the wrong structure, and it passed. The policies that stayed
 * correct (delete, update) did so only because they are short.
 *
 * So: scan forward from the keyword and stop at the first `;` that is outside
 * every parenthesis and outside every quoted string. No length limit, and a
 * dollar-quoted body is not a concern because policies cannot contain one.
 */
function statementsStartingWith(text, keyword) {
  const out = [];
  const lowered = text.toLowerCase();
  let from = 0;

  for (;;) {
    const start = lowered.indexOf(keyword, from);
    if (start === -1) break;
    from = start + keyword.length;

    let depth = 0;
    let quote = null;
    let lineComment = false;

    for (let i = start; i < text.length; i += 1) {
      const c = text[i];

      if (lineComment) {
        if (c === "\n") lineComment = false;
        continue;
      }
      if (quote) {
        // Two quotes in a row are an escaped quote, not the end of the string.
        if (c === quote && text[i + 1] === quote) i += 1;
        else if (c === quote) quote = null;
        continue;
      }
      if (c === "-" && text[i + 1] === "-") {
        lineComment = true;
        continue;
      }
      if (c === "'" || c === '"') {
        quote = c;
        continue;
      }
      if (c === "(") depth += 1;
      else if (c === ")") depth -= 1;
      else if (c === ";" && depth === 0) {
        out.push(text.slice(start, i + 1));
        from = i + 1;
        break;
      }
    }
  }

  return out;
}

/** The last definition of a function. */
function fn(name) {
  let found = null;
  for (const { file, text } of sql) {
    /*
     * ❗ `\s*\(` is not decoration. Without it the name is a PREFIX match, and
     * because this loop keeps the LAST match in file order, `fn("member_profile")`
     * was returning `member_profile_visible` -- a different function, 653
     * characters long, which does not read the photograph setting and never
     * should.
     *
     * So "member_profile() honours the visibility setting" had been failing
     * since `20261130100100` introduced that sibling, and the failure was
     * entirely about this regex: the real `member_profile` has carried
     * `photos_withheld(p.id)` since `20261204100100`. A gate reporting a
     * failure for the wrong function is the same class of defect as a gate
     * reporting a pass for nothing, and this repository has had both.
     *
     * Measured by printing what the match actually was, not reasoned about.
     */
    const re = new RegExp(
      `create (?:or replace )?function public\\.${name}\\s*\\([\\s\\S]*?\\n\\$\\$;`,
      "g",
    );
    let m;
    while ((m = re.exec(text)) !== null) found = { file, text: m[0] };
  }
  return found;
}

/**
 * The column names of a composite type, as production has it.
 *
 * ❗ This read `create type ... as (...)` ALONE, and that was a gap rather than
 * a simplification. A composite type in this schema grows by
 * `alter type ... add attribute` -- `religion` arrived that way in
 * `20260922120100`, and `photos_restricted` in `20261204100100` -- so the
 * columns in the `create` statement have not been the whole type since
 * September.
 *
 * The consequence was specific and bad: every "member_card carries no X"
 * invariant below could be defeated by adding X with `alter type`, and this
 * file would have gone on reporting that the card carries no email while it
 * carried one. The absence checks were the half that looked safest and was
 * least true.
 *
 * So added attributes are folded in, and dropped ones removed, in filename
 * order -- which is the order production applied them.
 */
function typeColumns(name) {
  let columns = null;

  const created = new RegExp(
    `create type public\\.${name} as \\(([\\s\\S]*?)\\);`,
    "g",
  );
  const added = new RegExp(
    `alter type public\\.${name}\\s+add attribute\\s+(\\w+)`,
    "g",
  );
  const dropped = new RegExp(
    `alter type public\\.${name}\\s+drop attribute\\s+(?:if exists\\s+)?(\\w+)`,
    "g",
  );

  for (const { text } of sql) {
    /*
     * Within one file, in the order the statements appear: a migration may
     * create the type and then alter it, and this is the cheapest way to be
     * right about that rather than assuming a convention.
     */
    const events = [];
    for (const m of text.matchAll(created)) events.push({ at: m.index, create: m[1] });
    for (const m of text.matchAll(added)) events.push({ at: m.index, add: m[1] });
    for (const m of text.matchAll(dropped)) events.push({ at: m.index, drop: m[1] });
    events.sort((a, b) => a.at - b.at);

    for (const event of events) {
      if (event.create !== undefined) {
        columns = event.create
          .split("\n")
          .map((l) => l.trim())
          .filter((l) => l && !l.startsWith("--"))
          .map((l) => l.split(/\s+/)[0].replace(/,$/, ""));
      } else if (event.add !== undefined) {
        if (columns && !columns.includes(event.add)) columns.push(event.add);
      } else if (event.drop !== undefined && columns) {
        columns = columns.filter((c) => c !== event.drop);
      }
    }
  }

  return columns;
}

// ---------------------------------------------------------------------------
section("A member card carries a fact, never the identifier behind it");
// ---------------------------------------------------------------------------
//
// Probe assertions 1, 5 and 6. All three are about one object: the composite
// type every discovery and profile read is shaped by. A column that is not on
// the type cannot be leaked by any function returning it, which makes this one
// of the few access-control questions a structural check can answer honestly.

{
  const cols = typeColumns("member_card");

  check("the member_card type is defined", Array.isArray(cols) && cols.length > 0);

  if (cols) {
    check(
      "member_card carries age, not date of birth",
      cols.includes("age") && !cols.includes("date_of_birth"),
      `columns: ${cols.join(", ")}`,
    );

    check("member_card carries no email column", !cols.includes("email"));

    check(
      "member_card carries no phone column",
      !cols.includes("phone") && !cols.includes("phone_number"),
    );

    /*
     * The marks are booleans and nothing else. `email_verified` states a fact
     * about the address without being the address, which is the whole reason
     * for carrying one rather than the other.
     */
    check(
      "the trust marks are booleans on the card, not the values behind them",
      cols.includes("phone_verified") && cols.includes("email_verified"),
    );
  }
}

// ---------------------------------------------------------------------------
section("A badge is never shown for something Eraya has not checked");
// ---------------------------------------------------------------------------
//
// Probe assertions 7 and 8, and the product rule in CLAUDE.md. Phone
// verification is mocked -- any six digits pass and no SMS is sent -- so the
// mark has to depend on the provider that actually verified, never on the step
// having been completed. A trust mark that runs ahead of the system is worse
// than none, because the person relying on it is a stranger deciding whether
// to meet someone.

{
  const verified = fn("phone_is_verified");

  check("phone_is_verified is defined", verified !== null);

  if (verified) {
    const t = flat(verified.text);

    check(
      "a phone mark requires msg91, not merely a completed step",
      /verified_via = 'msg91'/.test(t),
      "a mocked verification must earn no mark",
    );

    check(
      "and a verification timestamp as well",
      /verified_at is not null/.test(t),
    );
  }

  const emailMark = sql.some(({ text }) => /email_confirmed_at is not null/.test(text));
  check(
    "the email mark derives from auth's own confirmation, not a profile column",
    emailMark,
  );
}

// ---------------------------------------------------------------------------
section("A member may write their own row and no other");
// ---------------------------------------------------------------------------
//
// Probe assertions 2 and 4.

{
  const update = policy("public.profiles", "update");
  const insert = policy("public.profiles", "insert");
  const select = policy("public.profiles", "select");

  check("profiles has an update policy", update !== null);

  if (update) {
    check(
      "updating a profile is scoped to the caller's own id",
      /using \(\(select auth\.uid\(\)\) = id\)/.test(update.text),
    );

    /*
     * The half that is easy to leave out, and the expensive one.
     *
     * `using` decides which rows may be targeted; `with check` decides what
     * they may be turned into. Without it a member could update their own row
     * to carry somebody else's id -- the same breach by a longer route.
     */
    check(
      "and a with-check stops a row being rewritten to carry another id",
      /with check \(\(select auth\.uid\(\)\) = id\)/.test(update.text),
      "using alone governs which rows are targeted, not what they become",
    );
  }

  if (insert) {
    check(
      "creating a profile is scoped to the caller's own id",
      /with check \(\(select auth\.uid\(\)\) = id\)/.test(insert.text),
    );
  }

  check(
    "a profile is readable at all, or discovery could not exist",
    select !== null,
  );
}

// ---------------------------------------------------------------------------
section("A conversation is readable only by the two people in it");
// ---------------------------------------------------------------------------
//
// Probe assertion 3. Two tables, and both have to hold: the connection naming
// the pair, and the messages hanging off it.

{
  const connections = policy("public.connections", "select");
  const messages = policy("public.messages", "select");

  check("connections has a select policy", connections !== null);
  if (connections) {
    check(
      "a connection is readable only by its two members",
      /\(select auth\.uid\(\)\) in \(member_a, member_b\)/.test(connections.text),
    );
  }

  check("messages has a select policy", messages !== null);
  if (messages) {
    /*
     * Scoped through the connection rather than by a column on the message. A
     * message has a sender but no recipient column, so "mine" can only mean
     * "in a connection I am part of" -- and that is what this has to say.
     */
    check(
      "a message is readable only through a connection the caller belongs to",
      /exists \( select 1 from public\.connections c where c\.id = messages\.connection_id/.test(
        messages.text,
      ) && /\(select auth\.uid\(\)\) in \(c\.member_a, c\.member_b\)/.test(messages.text),
    );
  }
}

// ---------------------------------------------------------------------------
section("A photograph belongs to the folder it sits in");
// ---------------------------------------------------------------------------
//
// Probe assertion 9 -- whose probe check is currently vacuous (it counts files
// in a folder nothing was ever uploaded to, and Storage answers 200 even when
// RLS filters the rows). Until that is fixed, this structural assertion is the
// only standing evidence for it, which is worth saying out loud.
//
// The authority a member is given is their own folder and no more. The first
// path segment is their uid, so the policy compares that segment rather than
// trusting the caller to ask only about their own files.

{
  const del = policy("storage.objects", "delete", PHOTOS_BUCKET);
  const upd = policy("storage.objects", "update", PHOTOS_BUCKET);

  check("storage.objects has a delete policy", del !== null);

  if (del) {
    check(
      "deleting a photo is scoped to the caller's own folder",
      /\(storage\.foldername\(name\)\)\[1\] = \(select auth\.uid\(\)\)::text/.test(del.text),
      "the first path segment is the owner's uid",
    );
    check(
      "and to the profile-photos bucket",
      /bucket_id = 'profile-photos'/.test(del.text),
    );
  }

  if (upd) {
    check(
      "replacing a photo is scoped the same way",
      /\(storage\.foldername\(name\)\)\[1\] = \(select auth\.uid\(\)\)::text/.test(upd.text),
    );
  }
}

// ---------------------------------------------------------------------------
section("A photograph is withheld when its owner said to withhold it");
// ---------------------------------------------------------------------------
//
// `20261204100100_photograph_visibility.sql`. Structure only, and the floor
// beneath something much stronger: `npm run privacy:local` makes 113 live
// requests through the real REST and Storage APIs, and
// `npm run privacy:local:mutations` shows each of seven controls failing when
// it is removed. Everything here would pass with the feature subtly broken --
// that is what the probe is for.
//
// What this does catch is a control deleted, renamed or never written, and one
// thing the probe cannot see: that the column's DEFAULT is the old behaviour.
// A probe fixture is created after the migration, so it cannot distinguish "the
// default preserves existing members" from "the default happens to suit a new
// account". The migration text can.

{
  const unlocked = fn("photos_are_unlocked");
  const forMe = fn("photos_unlocked_for_me");
  const withheld = fn("photos_withheld");
  const read = policy("storage.objects", "select", PHOTOS_BUCKET);

  check("photos_are_unlocked() is defined", unlocked !== null);
  check("photos_unlocked_for_me() is defined", forMe !== null);
  check("photos_withheld() is defined", withheld !== null);

  /*
   * ❗ Requirement 2, and the one assertion here the runtime probe cannot make.
   * Every profile that existed when this migration ran was backfilled from this
   * default, so if it ever says `connections_only` the migration silently hides
   * the photographs of every member in the product.
   */
  check(
    "❗ photo_visibility defaults to the behaviour the product already had",
    sql.some(({ text }) =>
      /add column photo_visibility public\.photo_visibility\s+not null default 'eligible_members'/.test(
        flat(text).replace(/\s+/g, " "),
      ) ||
      /add column photo_visibility public\.photo_visibility not null default 'eligible_members'/.test(
        flat(text),
      ),
    ),
    "a different default would re-hide every existing member's photographs",
  );

  if (unlocked) {
    const body = flat(unlocked.text);

    check(
      "the owner always sees their own",
      /p_owner = p_viewer then true/.test(body),
      "requirement 5: restricting a photograph does not hide it from yourself",
    );

    /*
     * The coalesce is the fail-closed branch. Without it an unreadable profile
     * answers null, `null = 'eligible_members'` is null, and the CASE falls
     * through to the connection check -- which is accidentally right here, but
     * only by luck, and luck is not a boundary.
     */
    check(
      "an unreadable profile falls to the closed value, not the open one",
      /coalesce\(/.test(body) && /'connections_only'/.test(body),
    );

    check(
      "❗ only a mutual connection unlocks it -- never an interest",
      /public\.connections/.test(body) && !/member_interests/.test(body),
      "a one-sided interest unlocking a photograph would make interest a currency",
    );

    check(
      "❗ and only a LIVE one",
      /ended_at is null/.test(body),
      "a member who ends a connection must stop showing their face to the other person",
    );

    check(
      "it is security definer, because profiles' own RLS hides another member's row",
      /security definer/.test(body),
    );
  }

  if (forMe) {
    /*
     * The caller-relative wrapper takes the viewer from the session. An id
     * parameter here would turn a policy helper into a way of surveying who has
     * restricted their photographs.
     */
    check(
      "the policy's helper takes the viewer from auth.uid(), never as an argument",
      /auth\.uid\(\)/.test(flat(forMe.text)),
    );
    check(
      "and it is the one that is security definer -- the policy enters it as the caller",
      /security definer/.test(flat(forMe.text)),
    );
  }

  if (withheld) {
    check(
      "❗ the placeholder's bit is false when there is no photograph to withhold",
      /exists \(/.test(flat(withheld.text)) && /profile_photos/.test(flat(withheld.text)),
      "otherwise the product promises a photograph that does not exist",
    );
  }

  check("storage.objects still has exactly one select policy to reason about", read !== null);

  if (read) {
    // Order matters and is asserted: the visibility term is ANDed after the
    // three boundaries, so it can only ever narrow what they allowed. That is
    // requirement 6 expressed structurally.
    for (const [what, pattern] of [
      ["moderation state", /public\.photo_is_publishable\(name\)/],
      ["account kind", /public\.may_meet\(/],
      ["blocking, in both directions", /public\.not_blocked\(/],
      ["the owner's visibility choice", /public\.photos_unlocked_for_me\(/],
    ]) {
      check(`the photograph policy still checks ${what}`, pattern.test(read.text));
    }

    check(
      "the owner's own folder and a moderator are checked ABOVE the visibility term",
      read.text.indexOf("auth.uid()) ::text") < read.text.indexOf("photos_unlocked_for_me") ||
        read.text.indexOf("(select auth.uid())::text") <
          read.text.indexOf("photos_unlocked_for_me"),
      "requirement 5: a preference is not a veto over moderation or over seeing your own",
    );
  }

  /*
   * The card builders have to fill the new attribute, or `photos_restricted`
   * arrives null and both clients read it as false -- which fails OPEN in the
   * UI: the placeholder would go back to looking like a member who never added
   * a photograph. The bytes stay closed either way, so no probe byte assertion
   * notices.
   */
  for (const builder of ["member_profile", "discover_members", "member_photos"]) {
    const def = fn(builder);
    check(
      `${builder}() honours the visibility setting`,
      !!def && /photos_(are_unlocked|withheld)\(/.test(flat(def.text)),
    );
  }

  /*
   * And `my_photos` must NOT, because it is the owner's own list.
   */
  const mine = fn("my_photos");
  check(
    "my_photos() does NOT, because it is the owner's own",
    !!mine && !/photos_are_unlocked|photos_withheld/.test(flat(mine.text)),
  );
}

// ---------------------------------------------------------------------------
section("Nothing member-facing may call what the service role calls");
// ---------------------------------------------------------------------------
//
// `create function` grants EXECUTE to PUBLIC and `anon` inherits it, so
// `revoke ... from anon` alone does nothing -- the revoke has to name `public`.
// Asserted for the functions that decide entitlement or settle money.

{
  const privileged = [
    "settle_payment",
    "revoke_payment",
    "begin_payment",
    "has_active_premium",
    "my_membership_for",
  ];

  for (const name of privileged) {
    const revoked = sql.some(({ text }) =>
      new RegExp(
        `revoke execute on function public\\.${name}[\\s\\S]{0,300}?from[^;]*public`,
      ).test(text),
    );
    check(`${name} is revoked from public, not only from anon`, revoked);
  }
}

// ---------------------------------------------------------------------------
section("A revoked plain-SQL function must not be inlinable");
// ---------------------------------------------------------------------------
//
// ❗ MEASURED, NOT REASONED ABOUT, on 2026-12-06 against the local stack.
//
// A `language sql` function with no `security definer` and no `SET` clause is
// INLINED: Postgres substitutes its body into the calling query at planning
// time, and after that there is no function call left for an EXECUTE check to
// attach to. PostgREST runs prepared statements on a pooled connection, so the
// plan is built once -- under whichever role got there first -- and reused.
//
// The consequence, with `authenticated` holding no EXECUTE at all:
//
//   declaration                    cold, as a member   after 25 service calls
//   immutable, no SET              403 42501           200
//   stable, no SET                 403 42501           200
//   immutable + set search_path    403 42501           403 42501
//   stable + security definer      403 42501           403 42501
//
// So `revoke execute ... from public, anon, authenticated` -- this
// repository's convention, and checked by name above -- is not a boundary at
// all on such a function. Volatility is irrelevant; the `SET` clause is what
// makes it un-inlinable.
//
// This has never actually been reachable here: the bypass needs the service
// role to call that exact RPC on the pool, and nothing calls any of these as
// an RPC. All four are pure functions of arguments the caller already holds, so
// nothing would have leaked either. This invariant exists so the next pure
// helper cannot be written with a boundary that reads like one and is not.
//
// Only functions whose revoke NAMES `authenticated` are checked. A function
// deliberately granted to members -- `genders_are_compatible`,
// `normalise_for_screening` -- is not a boundary and needs nothing.

{
  /*
   * Read from the migrations rather than from a database, because this file
   * executes nothing. The pattern is deliberately narrow: a `language sql`
   * body, up to the `as $$`, with no `security definer` and no `set` on the
   * way. Anything it cannot parse confidently is skipped rather than guessed
   * at -- a false failure here would train somebody to ignore the suite.
   */
  const declarations = [];
  for (const { file, text } of sql) {
    const re =
      /create (?:or replace )?function (public\.\w+)\s*\(([\s\S]*?)\)\s*returns ([\s\S]*?)\bas \$\$/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      declarations.push({ file, name: m[1], modifiers: m[3] });
    }
  }

  const revokedFromAuthenticated = new Set();
  for (const { text } of sql) {
    const re = /revoke execute on function (public\.\w+)[\s\S]{0,400}?from[^;]*authenticated/g;
    let m;
    while ((m = re.exec(text)) !== null) revokedFromAuthenticated.add(m[1]);
  }

  /*
   * ❗ A later `alter function ... set` pins a function that was declared
   * without one, and production's state is the declaration PLUS every later
   * alter. Reading only the declarations reported two functions as inlinable
   * that `20261206100200` had already pinned -- a true statement about one
   * migration and a false one about the database, which is the worse of the
   * two mistakes a static check can make.
   */
  const pinnedByAlter = new Set();
  for (const { text } of sql) {
    const re = /alter function (public\.\w+)\s*\([^)]*\)[\s\S]{0,200}?set \w+ *=/g;
    let m;
    while ((m = re.exec(text)) !== null) pinnedByAlter.add(m[1]);
  }

  /*
   * The LAST declaration wins, the way Postgres sees it. A function that was
   * declared inlinable in an old migration and pinned in a later one is fine,
   * and reporting the old text would be reporting history rather than state.
   */
  const latest = new Map();
  for (const d of declarations) latest.set(`${d.name}`, d);

  const soft = [];
  for (const [name, d] of latest) {
    if (!revokedFromAuthenticated.has(name)) continue;
    const mods = d.modifiers.toLowerCase();
    if (!/\blanguage sql\b/.test(mods)) continue;
    if (/\bsecurity definer\b/.test(mods)) continue;
    if (/\bset \w+ *=/.test(mods)) continue;
    if (pinnedByAlter.has(name)) continue;
    soft.push(`${name} (${d.file})`);
  }

  check(
    "❗ every revoked language-sql function is un-inlinable (security definer or a SET clause)",
    soft.length === 0,
    soft.length
      ? `inlinable, so the revoke does not hold on a warmed connection: ${soft.join(", ")}`
      : "",
  );

  /*
   * A must-pass control, because the parser above could match nothing and
   * report a confident pass. `eraya-selective-migration-deploy` records a guard
   * suite that printed seven greens while every parser was reading its own
   * source; only a case that had to PASS exposed it.
   */
  check(
    "...and the check actually found some functions to look at",
    latest.size > 40 && revokedFromAuthenticated.size > 5,
    `${latest.size} declarations, ${revokedFromAuthenticated.size} revoked from authenticated`,
  );
}

// ---------------------------------------------------------------------------
section("Row Level Security is on for every member-facing table");
// ---------------------------------------------------------------------------
//
// A policy on a table without RLS enabled is decoration. Cheap to assert,
// catastrophic to get wrong.

{
  /*
   * The table names are padded for alignment in the migrations --
   * `alter table public.profiles          enable row level security;` -- so the
   * gap is `\s+` rather than a single space. An earlier version of this check
   * required one space and reported five tables as unprotected, which is the
   * kind of false alarm that teaches people to ignore a red line. The word
   * boundary keeps `member_interests` from satisfying a check for `interests`.
   */
  for (const table of [
    "profiles",
    "profile_languages",
    "profile_photos",
    "connections",
    "messages",
    "member_interests",
    "member_blocks",
    "member_reports",
    "member_reverts",
    "subscriptions",
    "payments",
    "payment_events",
  ]) {
    const enabled = sql.some(({ text }) =>
      new RegExp(
        `alter table (?:public\\.)?${table}\\s+enable row level security`,
        "i",
      ).test(text),
    );
    check(`${table} has row level security enabled`, enabled);
  }
}

// ---------------------------------------------------------------------------
console.log(`\n${passed} of ${passed + failures.length} invariants hold.`);

if (failures.length) {
  console.log("\nFailures:");
  for (const f of failures) {
    console.log(`  - ${f.what}${f.detail ? ` — ${f.detail}` : ""}`);
  }
  process.exit(1);
}

console.log(
  "\nStructural only. These execute nothing. The nine runtime assertions are\n" +
    "verified by `npm run security:local` and proved non-vacuous by\n" +
    "`npm run security:local:mutations`, both of which need Docker.",
);
