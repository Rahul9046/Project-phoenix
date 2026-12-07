/**
 * Does `engagement:invariants` actually notice anything?
 *
 *   npm run engagement:invariants:mutations
 *
 * ---------------------------------------------------------------------------
 * Why this exists
 * ---------------------------------------------------------------------------
 * A static suite is the cheapest thing in this repository to write and the
 * easiest to write badly: a regex that matches nothing passes, a check that
 * reads the wrong file passes, and an absence check against text that still
 * contains the explanatory comment passes. `eraya-nine-assertions-closed`
 * records the outcome of actually testing one of these suites -- **two of its
 * nine assertions were measuring nothing at all**, and both had been green for
 * weeks.
 *
 * So each mutation below breaks exactly one promise, in the file that holds it,
 * and requires the suite to fail ON A NAMED ASSERTION rather than merely to
 * fail. A suite that goes red for the wrong reason is a suite whose verdict
 * cannot be read.
 *
 * ---------------------------------------------------------------------------
 * How it is kept safe
 * ---------------------------------------------------------------------------
 * Every touched file is read into memory first and written back in a `finally`,
 * and the bytes are compared afterwards. It edits the working tree, so it
 * refuses to start unless `git status --porcelain` is unchanged by its own
 * doing -- it records the dirty set before and compares after.
 *
 * It touches no database, makes no network call, and needs no credentials.
 */

import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();

function die(...lines) {
  console.error("");
  for (const line of lines) console.error(line);
  console.error("");
  process.exit(2);
}

const gitState = () => {
  try {
    return execFileSync("git", ["status", "--porcelain"], {
      cwd: ROOT,
      encoding: "utf8",
    });
  } catch {
    return null;
  }
};

const before = gitState();

function runSuite() {
  const result = spawnSync(
    process.execPath,
    [join(ROOT, "scripts/engagement-invariants.mjs")],
    { cwd: ROOT, encoding: "utf8" },
  );
  const out = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  const tally = /(\d+) held, (\d+) FAILED/.exec(out);
  if (tally) {
    const names = [...out.matchAll(/^ {2}FAIL {2}(.+)$/gm)].map((m) =>
      m[1].trim(),
    );
    return { crashed: false, failed: Number(tally[2]), names };
  }
  if (/of \d+ invariants hold\./.test(out)) {
    return { crashed: false, failed: 0, names: [] };
  }
  // No tally either way: the suite died. That proves nothing and must never be
  // graded as a suite that noticed.
  return { crashed: true, failed: 0, names: [], out };
}

/**
 * The mutations.
 *
 * `find` must appear exactly once in the file, so a mutation cannot silently
 * apply to the wrong place -- or, worse, to nothing. `expect` is a fragment of
 * the assertion name that has to appear among the failures.
 */
const MUTATIONS = [
  {
    name: "the new event is left off the allowlist",
    why: "an event name that is not on the constraint is dropped in SILENCE -- 20260911100300 is the migration that learnt it, and every event it added was discarded on the way in",
    file: "supabase/migrations/20261207100100_engagement_measurement.sql",
    find: "      'session_opened'\n",
    replace: "      'premium_activated'\n",
    expect: "`session_opened` is on it",
  },
  {
    name: "a name that was already on the allowlist is dropped",
    why: "the constraint is dropped and recreated, which is exactly how a name gets lost without anybody noticing",
    file: "supabase/migrations/20261207100100_engagement_measurement.sql",
    find: "      'interest_expressed',\n",
    replace: "",
    expect: "every name that was already on it still is",
  },
  {
    name: "the revoke is from anon only",
    why: "`create function` grants EXECUTE to PUBLIC and anon inherits it, so revoking from anon alone does nothing at all",
    file: "supabase/migrations/20261207100100_engagement_measurement.sql",
    find: "record_session_open(text) from public, anon;",
    replace: "record_session_open(text) from anon;",
    expect: "revoked from public AND anon",
  },
  {
    name: "the per-day deduplication is removed",
    why: "the recorder is called on every foreground, so without this the table fills with one row per app switch",
    file: "supabase/migrations/20261207100100_engagement_measurement.sql",
    find:
      "       and date_trunc('day', e.occurred_at, 'UTC') = date_trunc('day', now(), 'UTC')",
    replace: "       and e.occurred_at >= '1970-01-01'::timestamptz",
    expect: "deduplicates to one row per actor, per platform, per day",
  },
  {
    /*
     * ❗ The fast path is not the guarantee, and this is the mutation that
     * says so. Removing `on conflict do nothing` leaves the `exists` check
     * looking exactly as correct as before, and `npm run engagement:local` §3
     * measured what it actually does: eight simultaneous calls wrote three
     * rows, because the check and the insert are two statements at READ
     * COMMITTED.
     */
    name: "the insert is left raceable again",
    why: "the exists check is two statements, so concurrent calls both see no row and both insert -- measured at 3 rows from 8 calls, and `docs/24` defines a session as ONE row per member per platform per UTC day",
    file: "supabase/migrations/20261207100100_engagement_measurement.sql",
    find: "  on conflict do nothing;",
    replace: "  ;",
    expect: "the insert cannot duplicate under concurrency",
  },
  {
    name: "the unique index loses NULLS NOT DISTINCT",
    why: "the default makes every null unique to itself, so the null-platform bucket -- where an absent or unrecognised platform lands, and the one figure nothing else can reconstruct -- would grow a row per concurrent call while the three named platforms stayed correct",
    file: "supabase/migrations/20261207100100_engagement_measurement.sql",
    find: "  nulls not distinct\n",
    replace: "",
    expect: "NULLS NOT DISTINCT",
  },
  {
    name: "the day boundary goes back to the connection's TimeZone",
    why: "the two-argument date_trunc is only STABLE, so the index cannot use it -- a function and an index that disagree about which day it is deduplicate differently, and nothing would say so",
    file: "supabase/migrations/20261207100100_engagement_measurement.sql",
    find: "date_trunc('day', e.occurred_at, 'UTC') = date_trunc('day', now(), 'UTC')",
    replace: "e.occurred_at >= date_trunc('day', now())",
    expect: "names UTC explicitly",
  },
  {
    name: "the session recorder is given a route to report",
    why: "the question is 'did they come back', and anything finer is a log of how somebody spends their evening",
    file: "apps/web/src/features/app-shell/SessionActivity.tsx",
    find: '.rpc("record_session_open", { p_platform: "web" })',
    replace:
      '.rpc("record_session_open", { p_platform: "web", duration: 1 })',
    expect: "neither session recorder sends a route",
  },
  {
    name: "an old client's view function is dropped",
    why: "APKs on people's phones call record_discovery_view() with no arguments; dropping it breaks discovery on every installed build",
    file: "supabase/migrations/20261207100100_engagement_measurement.sql",
    find: "-- 4. Putting away a prompt",
    replace:
      "drop function if exists public.record_discovery_view();\n-- 4. Putting away a prompt",
    expect: "record_discovery_view() is not dropped",
  },
  {
    name: "the new column is backfilled",
    why: "null means 'has not closed it', which is true of every profile that existed before -- a backfill would silence the prompt for all 128 members",
    file: "supabase/migrations/20261207100100_engagement_measurement.sql",
    find: "comment on column public.profiles.profile_prompt_dismissed_at is",
    replace:
      "update public.profiles set profile_prompt_dismissed_at = now();\ncomment on column public.profiles.profile_prompt_dismissed_at is",
    expect: "it is additive",
  },
  {
    name: "photo_visibility becomes an input to completeness",
    why: "a member who restricted their photographs has made a decision, and marking their profile incomplete for it is the product arguing with a privacy setting it offered them",
    file: "packages/completeness/src/index.ts",
    find: "  const hasVisiblePhoto = input.photos.some(photoIsVisible);",
    replace:
      '  const connections_only = false;\n  const hasVisiblePhoto =\n    input.photos.some(photoIsVisible) && !connections_only;',
    expect: "photo_visibility is not an input to it",
  },
  {
    name: "a pending photograph is reported as missing",
    why: "9 members have uploaded a photograph nobody can see yet; asking them for another is the product losing track of what it was given",
    file: "packages/completeness/src/index.ts",
    find: '    photo: hasVisiblePhoto ? "done" : hasPendingPhoto ? "awaiting" : "missing",',
    replace: '    photo: hasVisiblePhoto ? "done" : "missing",',
    expect: "a pending photograph is reported as awaiting",
  },
  {
    name: "grandfathered stops counting as visible",
    why: "43 of the 54 member photographs are grandfathered; this would tell almost every member with a photograph that they have none",
    file: "packages/completeness/src/index.ts",
    find: '  return state === "approved" || state === "grandfathered";',
    replace: '  return state === "approved";',
    expect: "grandfathered counts as visible",
  },
  {
    name: "the story step becomes a gate on the website",
    why: "'has written nothing' would mean 'unfinished', and the 94 members who have nothing written would be pulled back into onboarding on their next sign-in",
    file: "apps/web/src/features/auth/flow.ts",
    find: "  return authRoutes.complete;\n}",
    replace: "  if (!session.profile.about) return authRoutes.story;\n  return authRoutes.complete;\n}",
    expect: "nextRoute does not derive it from a missing answer",
  },
  {
    name: "the story step becomes a gate in the app",
    why: "the same defect on the client half of the product, which is the half that cannot be fixed by a deploy",
    file: "apps/mobile/src/features/auth/routing.ts",
    find: '  if (profile.stage !== "onboarding_completed") return routes.welcome;',
    replace:
      '  if (!profile.firstName) return routes.story;\n  if (profile.stage !== "onboarding_completed") return routes.welcome;',
    expect: "nextRouteFor does not derive it either",
  },
  {
    name: "a blank story is stored as an empty string",
    why: "'' and NULL read identically to a person and completely differently to profileCompleteness and to every count in the analysis",
    file: "apps/web/src/features/auth/actions.ts",
    find: "  if (values.about !== undefined) next.about = values.about?.trim() || null;",
    replace:
      '  if (values.about !== undefined) next.about = values.about?.trim() ?? "";',
    expect: "blank is stored as NULL rather than as an empty string -- the website, about",
  },
  {
    name: "a blank looking_for is stored as an empty string in the app",
    why: "the other column and the other client -- the half the first version of this check was accidentally reading, which is why it is now four assertions rather than two",
    file: "apps/mobile/src/features/onboarding/data.ts",
    find: "    next.looking_for = values.lookingFor?.trim() || null;",
    replace: '    next.looking_for = values.lookingFor?.trim() ?? "";',
    expect: "blank is stored as NULL rather than as an empty string -- the app, looking_for",
  },
  {
    name: "the app writes the digest preference with an upsert",
    why: "PostgREST assigns profile_id in the conflict clause, a member has no UPDATE privilege on it, and every save answers 42501 -- typecheck, lint and the unit tests were all green over exactly this on the website",
    file: "apps/mobile/src/features/account/notifications.ts",
    find: '  const { error } = await supabase.rpc("set_activity_digest", {\n    p_wanted: wanted,\n  });',
    replace:
      '  const { error } = await supabase\n    .from("notification_settings")\n    .upsert({ profile_id: auth.user.id, activity_digest: wanted });',
    expect: "the app writes the preference through set_activity_digest",
  },
  {
    name: "the app's prompt ignores an existing dismissal",
    why: "a member who unsubscribed from an email footer would be asked again by a card, which is the most irritating possible way to lose somebody's trust",
    file: "apps/mobile/src/features/account/DigestOptInPrompt.tsx",
    find: "        settings.available &&\n          settings.preference === null &&\n          !settings.promptDismissed,",
    replace: "        settings.available && settings.preference === null,",
    expect: "both prompts are gated on never-answered AND never-dismissed",
  },
  {
    name: "a country suffix joins the com-lookalikes",
    why: "the first version of the hints module offered yahoo.in for yahoo.cn -- a real Yahoo domain, one edit from another real Yahoo domain, and a question that would send a member's sign-in code to the wrong country if they said yes",
    file: "packages/email-hints/src/index.ts",
    find: '  "cm",\n  "om",',
    replace: '  "cm",\n  "cn",\n  "om",',
    expect: "a country suffix is never replaced",
  },
  {
    name: "the email hints module reaches for the database",
    why: "it runs before anybody is authenticated, so an answer that varied with what Eraya knows about an address would be an account-existence oracle for anyone who could type",
    file: "packages/email-hints/src/index.ts",
    find: "export const KNOWN_DOMAINS",
    replace:
      "const probe = () => fetch('/api/addresses');\nexport const KNOWN_DOMAINS",
    expect: "the module is pure",
  },
  {
    name: "the suggestion is applied instead of being asked about",
    why: "somebody really does own rahul@gmil.com, and silently redirecting their sign-in code to Gmail locks them out of their own account without a word",
    file: "apps/web/src/features/auth/components/EmailAuthForm.tsx",
    find: "    if (hint && suggestion === null) {\n      setSuggestion(hint.suggestion);\n      return;\n    }",
    replace: "    if (hint && suggestion === null) {\n      setSuggestion(hint.suggestion);\n    }",
    expect: "neither client sends while a suggestion is unanswered",
  },
  {
    name: "the app's resend cooldown is removed",
    why: "the email rate limit is ACCOUNT-WIDE: one impatient member can spend a budget every other member shares, and the people refused next are the new ones on their first contact with the product",
    file: "apps/mobile/app/check-email.tsx",
    find: "const RESEND_AFTER_SECONDS = 60;",
    replace: "const RESEND_AFTER_SECONDS = 0;",
    expect: "resend is behind the same 60-second wait",
  },
  {
    name: "a translation is missing in Tamil",
    why: "a missing key still renders -- it falls back to English -- so a half-translated screen looks like a working one to everybody who reads English, which is everybody reviewing it",
    file: "packages/i18n/src/locales/ta.ts",
    find: "    photoWaiting:",
    replace: "    photoWaitingXX:",
    expect: "ta carries every new key",
  },
  {
    name: "a placeholder is translated along with the sentence",
    why: "silent at runtime -- the brace survives into the sentence the member reads",
    file: "packages/i18n/src/locales/hi.ts",
    find: "{item}",
    replace: "{वस्तु}",
    expect: "placeholders in the completeness sentences match",
  },
];

// ---------------------------------------------------------------------------

console.log("");
console.log("Baseline: the suite must be green before anything is broken.\n");

const baseline = runSuite();
if (baseline.crashed) {
  die("The suite crashed rather than reporting a tally. Nothing below would mean anything.");
}
if (baseline.failed !== 0) {
  die(
    "The suite is not green to begin with, so nothing below would mean anything.",
    `${baseline.failed} failed: ${baseline.names.join("; ")}`,
  );
}
console.log("  ok    baseline is green\n");

let caught = 0;

for (const mutation of MUTATIONS) {
  const path = join(ROOT, mutation.file);
  const original = readFileSync(path, "utf8");

  const occurrences = original.split(mutation.find).length - 1;
  if (occurrences !== 1) {
    console.log(`MUTATION: ${mutation.name}`);
    console.log(
      `  FAIL  its anchor appears ${occurrences} times in ${mutation.file}, not once -- the mutation would apply to the wrong place or to nothing\n`,
    );
    continue;
  }

  console.log(`MUTATION: ${mutation.name}`);
  console.log(`  (${mutation.why})`);

  try {
    writeFileSync(path, original.replace(mutation.find, mutation.replace));
    const result = runSuite();

    if (result.crashed) {
      console.log(
        "  FAIL  the suite CRASHED rather than reporting -- that grades as unnoticed\n",
      );
      continue;
    }

    const named = result.names.some((n) => n.includes(mutation.expect));

    if (result.failed > 0 && named) {
      caught += 1;
      console.log(
        `  ok    caught it -- ${result.failed} assertion(s) failed, including "${mutation.expect}"\n`,
      );
    } else if (result.failed > 0) {
      console.log(
        `  FAIL  the suite failed (${result.failed}) but NOT on "${mutation.expect}"\n`,
      );
    } else {
      console.log(
        "  FAIL  the suite stayed green -- this promise is not being measured\n",
      );
    }
  } finally {
    writeFileSync(path, original);
    if (readFileSync(path, "utf8") !== original) {
      die(`RESTORE FAILED for ${mutation.file}. The working tree is modified.`);
    }
  }
}

console.log("Re-verifying after restore...");
const after = runSuite();
if (after.crashed || after.failed !== 0) {
  die(
    "The suite is NOT green after restoring. The working tree may be modified.",
    after.crashed ? "It crashed." : after.names.join("; "),
  );
}
console.log("  ok    the suite is green again, so every mutation was undone");

const afterGit = gitState();
if (before !== null && afterGit !== null && before !== afterGit) {
  die(
    "`git status` differs from before this ran. Something was not restored.",
    `before:\n${before}\nafter:\n${afterGit}`,
  );
}
console.log("  ok    `git status` is byte-identical to before this ran\n");

console.log(`${caught} of ${MUTATIONS.length} mutations behaved as designed.`);
process.exit(caught === MUTATIONS.length ? 0 : 1);
