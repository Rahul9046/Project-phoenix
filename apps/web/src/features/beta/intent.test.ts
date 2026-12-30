import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as nodeModule from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import {
  BETA_INTENT_COOKIE,
  BETA_INTENT_COOKIE_MAX_AGE,
  BETA_INTENT_REGISTER,
  BETA_PORTAL_PATH,
  BETA_REGISTER_PATH,
  betaReturnDestination,
  normaliseBetaIntent,
} from "./intent.ts";
import { looksLikeEmailAddress, playEmailPrefill } from "./play-email.ts";
import { BETA_SOURCE_COOKIE, normaliseSource } from "./source.ts";

/**
 * Carrying "I was on my way to register as a beta tester" across sign-up.
 *
 * ---------------------------------------------------------------------------
 * What went wrong, and what this file is defending
 * ---------------------------------------------------------------------------
 * A live walkthrough of the programme: open `/beta-testers`, press "Register
 * for the programme", make an account with Google, answer every onboarding
 * question — and land on the Eraya home page, with nothing anywhere saying
 * what became of the programme. The intention was lost at the first redirect
 * and nothing in the product was carrying it.
 *
 * Three properties have to hold together, and each of them fails silently:
 *
 *   1. THE INTENTION SURVIVES. Across `/signup`, an OAuth round trip through
 *      Google, an email link opened in another tab, and eight onboarding
 *      screens.
 *   2. IT IS HONOURED AT THE END AND NOT BEFORE. A brand new account diverted
 *      straight out of the Google round trip would register for a fortnight
 *      of testing with no name and no profile, and be dropped into a half-made
 *      account afterwards.
 *   3. IT CANNOT BE A REDIRECTOR. The obvious implementation carries a URL and
 *      becomes an open redirect the first time the validator is slightly
 *      wrong.
 *
 * ---------------------------------------------------------------------------
 * ❗ Why the journeys are executed rather than described
 * ---------------------------------------------------------------------------
 * Whether somebody is diverted is `betaReturnDestination` composed with the
 * real `nextRoute` — and `nextRoute` is the half that knows a new Google
 * account from a member of four months. A test that hard-codes
 * `onboardingFinished: true` for "an existing user" is asserting its own
 * assumption; the interesting failure is a session shape where `nextRoute`
 * does not return what this file thinks it does.
 *
 * So the real module is loaded. `flow.ts` imports through the `@/` alias,
 * which `node --test` cannot resolve on its own, so a resolve hook is
 * registered for this process only. It rewrites nothing and stubs nothing:
 * the `nextRoute` exercised below is the one the route handlers call.
 */

const WEB_SRC = join(process.cwd(), "apps/web/src");

/**
 * `module.registerHooks` is a Node 22.15+/24 API and this repository's
 * `@types/node` is on 20.x, which does not declare it. Narrowed here rather
 * than left as `any`, so the shape this file depends on is written down: if
 * the types catch up and disagree, this is where it shows.
 */
type ResolveResult = { url: string; shortCircuit?: boolean };
type ResolveHook = (
  specifier: string,
  context: unknown,
  nextResolve: (specifier: string, context: unknown) => ResolveResult,
) => ResolveResult;

const { registerHooks } = nodeModule as unknown as {
  registerHooks: (hooks: { resolve: ResolveHook }) => void;
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      return {
        url: pathToFileURL(join(WEB_SRC, `${specifier.slice(2)}.ts`)).href,
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});

const { authRoutes, nextRoute } = await import("@/features/auth/flow");
const { anonymousSession, emptyProfile } = await import(
  "@/features/auth/types"
);

type Session = typeof anonymousSession;

/* -------------------------------------------------------------------------
 * Session fixtures, shaped like the sessions `loadAuthSession` builds
 * ---------------------------------------------------------------------- */

/** Everything answered. What a member who finished onboarding looks like. */
const answeredProfile: typeof emptyProfile = {
  ...emptyProfile,
  firstName: "Asha",
  dateOfBirth: "1990-04-02",
  /*
   * Taken from the database enums rather than invented. "female" and "male"
   * are not values this schema holds -- `gender` is woman/man/non_binary --
   * and a fixture that guessed would typecheck only behind a cast, then
   * exercise a session shape no member ever has.
   */
  gender: "woman",
  seeking: ["man"],
  city: "bengaluru",
  relationshipStatus: "divorced",
  religion: "hindu",
  languages: ["kannada"],
};

function session(overrides: Partial<Session>): Session {
  return { ...anonymousSession, ...overrides } as Session;
}

/** A brand new account, straight out of the provider round trip. */
const freshAccount = session({
  stage: "authenticated",
  user: {
    id: "u-new",
    provider: "google",
    email: "new@example.com",
    displayName: null,
    createdAt: "2026-12-30T10:00:00Z",
  },
});

/** Part way through: offered the phone step, named, nothing else answered. */
const midOnboarding = session({
  stage: "phoneStepDone",
  user: {
    id: "u-mid",
    provider: "email",
    email: "mid@example.com",
    displayName: null,
    createdAt: "2026-12-29T10:00:00Z",
  },
  profile: { ...emptyProfile, firstName: "Asha" },
});

/** A member who has been here for months. */
const finishedMember = session({
  stage: "onboardingCompleted",
  user: {
    id: "u-old",
    provider: "google",
    email: "old@example.com",
    displayName: "Asha",
    createdAt: "2026-09-01T10:00:00Z",
  },
  profile: answeredProfile,
});

/**
 * A member who finished before the religion question existed.
 *
 * Worth its own fixture because it is the shape that has broken routing here
 * before: every answer check says "unanswered" and only the stage says
 * otherwise. If the beta divert were gated on the answers rather than on
 * `nextRoute`, these 100-odd accounts would be the ones it failed for.
 */
const grandfatheredMember = session({
  stage: "onboardingCompleted",
  user: {
    id: "u-2026-08",
    provider: "email",
    email: "early@example.com",
    displayName: "Ravi",
    createdAt: "2026-08-20T10:00:00Z",
  },
  profile: { ...emptyProfile, firstName: "Ravi" },
});

/**
 * What `/auth/callback` and `/auth/confirm` compute, written once.
 *
 * ❗ This expression is the contract between this file and those two route
 * handlers, and a separate test below reads their source to check they still
 * spell it this way. A helper that drifts from its call sites is how a suite
 * goes green over a broken product.
 */
const onboardingFinished = (s: Session) => nextRoute(s) === authRoutes.complete;

/* -------------------------------------------------------------------------
 * The journeys
 * ---------------------------------------------------------------------- */

test("a NEW account signing up with Google is not diverted — onboarding first", () => {
  assert.equal(nextRoute(freshAccount), authRoutes.phone);

  assert.equal(
    betaReturnDestination({
      intent: BETA_INTENT_REGISTER,
      onboardingFinished: onboardingFinished(freshAccount),
    }),
    null,
    "a fresh account must finish onboarding before the programme",
  );
});

test("a NEW account confirming an email link is not diverted either", () => {
  /*
   * The same session reached through `/auth/confirm` rather than
   * `/auth/callback`. Both handlers ask the same question of the same
   * function, so the provider cannot change the answer — which is the point
   * worth locking down, because the two handlers are separate files and only
   * one of them existed when this was first written.
   */
  const emailAccount = session({
    ...freshAccount,
    user: { ...freshAccount.user!, provider: "email" },
  });

  assert.equal(
    betaReturnDestination({
      intent: BETA_INTENT_REGISTER,
      onboardingFinished: onboardingFinished(emailAccount),
    }),
    null,
  );
});

test("an INCOMPLETE onboarding is not diverted, and keeps its place in the flow", () => {
  // Named, nothing else answered: the flow still has questions for them.
  assert.equal(nextRoute(midOnboarding), authRoutes.seeking);

  assert.equal(
    betaReturnDestination({
      intent: BETA_INTENT_REGISTER,
      onboardingFinished: onboardingFinished(midOnboarding),
    }),
    null,
    "somebody mid-onboarding is sent to the next question, not to the programme",
  );
});

test("an EXISTING member signing in with Google lands on the registration form", () => {
  assert.equal(nextRoute(finishedMember), authRoutes.complete);

  assert.equal(
    betaReturnDestination({
      intent: BETA_INTENT_REGISTER,
      onboardingFinished: onboardingFinished(finishedMember),
    }),
    BETA_REGISTER_PATH,
  );
});

test("an EXISTING member confirming an email link lands there too", () => {
  const viaEmail = session({
    ...finishedMember,
    user: { ...finishedMember.user!, provider: "email" },
  });

  assert.equal(
    betaReturnDestination({
      intent: BETA_INTENT_REGISTER,
      onboardingFinished: onboardingFinished(viaEmail),
    }),
    BETA_REGISTER_PATH,
  );
});

test("❗ a member who finished before the religion question is diverted, not re-onboarded", () => {
  /*
   * Every answer check fails for this account and the stage is the only thing
   * that knows better. `nextRoute` returns early on the stage, so the divert
   * happens — and if somebody ever replaces `onboardingFinished` with a check
   * over the profile fields, this is the test that goes red rather than a
   * hundred members being dragged back through onboarding.
   */
  assert.equal(nextRoute(grandfatheredMember), authRoutes.complete);

  assert.equal(
    betaReturnDestination({
      intent: BETA_INTENT_REGISTER,
      onboardingFinished: onboardingFinished(grandfatheredMember),
    }),
    BETA_REGISTER_PATH,
  );
});

test("❗ an ORDINARY sign-in is untouched, at every stage of the flow", () => {
  /*
   * The promise that matters most to everybody who is not registering for the
   * programme: with no intent cookie, nothing about where they land changes.
   *
   * Asserted across every fixture rather than one, because "unchanged" is a
   * claim about all of them and a divert that leaked in at a single stage is
   * exactly the kind of thing one happy-path assertion misses.
   */
  for (const s of [
    anonymousSession,
    freshAccount,
    midOnboarding,
    finishedMember,
    grandfatheredMember,
  ]) {
    for (const absent of [undefined, null, ""]) {
      assert.equal(
        betaReturnDestination({
          intent: absent,
          onboardingFinished: onboardingFinished(s as Session),
        }),
        null,
        `stage ${(s as Session).stage} with no cookie must not be diverted`,
      );
    }
  }
});

test("an ALREADY-REGISTERED tester is sent to one address, which sorts them out", () => {
  /*
   * There is deliberately no second destination and no participant lookup in
   * the sign-in path. `/beta-testers/register` redirects a participant to
   * `/beta-testers`, where their dashboard is — so the auth flow never has to
   * know whether somebody is in the programme.
   *
   * That redirect is the load-bearing half of this design, so it is asserted
   * on the page rather than assumed.
   */
  assert.equal(
    betaReturnDestination({
      intent: BETA_INTENT_REGISTER,
      onboardingFinished: true,
    }),
    BETA_REGISTER_PATH,
  );

  const page = readFileSync(
    join(WEB_SRC, "app/(marketing)/beta-testers/register/page.tsx"),
    "utf8",
  );

  assert.match(
    page,
    /status\?\.participant\)\s*redirect\("\/beta-testers"\)/,
    "the register page must still send a participant to their dashboard",
  );
  assert.match(
    page,
    /campaign\.phase !== "open"\)\s*redirect\("\/beta-testers"\)/,
    "and must still send everybody away when registration is not open",
  );
});

/* -------------------------------------------------------------------------
 * ❗ No open redirect is reachable
 * ---------------------------------------------------------------------- */

test("❗ nothing a browser can send becomes a destination", () => {
  /*
   * The cookie is attacker-controlled: anybody can set `eraya_beta_intent` to
   * anything in their own browser, and a phishing page can be built around
   * whatever Eraya does with it. The defence is not a validator — it is that
   * the value is never used as a destination at all. It selects a constant or
   * it selects nothing.
   *
   * Every entry below is a value that has turned somebody's login page into
   * an open redirect somewhere.
   */
  const hostile = [
    "https://example.invalid/phish",
    "//example.invalid",
    "/\\example.invalid",
    "\\/example.invalid",
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "http://eraya.app.example.invalid",
    "/beta-testers/register?next=https://example.invalid",
    "/beta-testers/register@example.invalid",
    "%2F%2Fexample.invalid",
    "register ",
    " register",
    "Register",
    "REGISTER",
    "register\n",
    "/beta-testers/register",
    "../../../etc/passwd",
    "",
    null,
    undefined,
    0,
    1,
    true,
    {},
    [],
    ["register"],
    { toString: () => "register" },
  ];

  for (const value of hostile) {
    assert.equal(
      normaliseBetaIntent(value),
      null,
      `${JSON.stringify(value)} must not be a recognised intent`,
    );
    assert.equal(
      betaReturnDestination({ intent: value, onboardingFinished: true }),
      null,
      `${JSON.stringify(value)} must not produce a destination`,
    );
  }
});

test("❗ the only destination is a relative path written in the module", () => {
  /*
   * Belt and braces for the property above: even the value that IS recognised
   * must map to somewhere inside Eraya. A relative path cannot leave the
   * origin, and `NextResponse.redirect` is given `${origin}${path}` — so a
   * path that began with `//` or a scheme would escape.
   */
  for (const path of [BETA_REGISTER_PATH, BETA_PORTAL_PATH]) {
    assert.ok(path.startsWith("/"), `${path} must be origin-relative`);
    assert.ok(!path.startsWith("//"), `${path} must not be protocol-relative`);
    assert.ok(!path.includes(":"), `${path} must carry no scheme`);
    assert.ok(!path.includes("\\"), `${path} must carry no backslash`);
  }

  assert.equal(
    betaReturnDestination({
      intent: BETA_INTENT_REGISTER,
      onboardingFinished: true,
    }),
    "/beta-testers/register",
  );
});

test("the intent expires within a day", () => {
  /*
   * An intention is perishable in a way a recruitment label is not. Somebody
   * who read the programme page and decided against it must not be put in
   * front of the registration form at next week's sign-in — which is how the
   * "ordinary journeys are unchanged" promise would be broken quietly.
   */
  assert.equal(BETA_INTENT_COOKIE_MAX_AGE, 60 * 60 * 24);
});

/* -------------------------------------------------------------------------
 * Source attribution survives all of it
 * ---------------------------------------------------------------------- */

test("the source cookie and the intent cookie are separate things", () => {
  // Same journey, two different facts. Sharing a cookie would mean losing one
  // of them whenever the other was consumed.
  assert.notEqual(BETA_SOURCE_COOKIE, BETA_INTENT_COOKIE);
  assert.equal(BETA_SOURCE_COOKIE, "eraya_beta_source");
  assert.equal(BETA_INTENT_COOKIE, "eraya_beta_intent");
});

test("❗ Instagram attribution still arrives, and is not disturbed by the detour", () => {
  /*
   * The campaign link is `/beta-testers?source=instagram`, and the whole
   * reason the label lives on a cookie is the detour this change is about.
   * Both halves are asserted: the channel still narrows, and clearing the
   * intent does not touch the source.
   */
  assert.equal(normaliseSource("instagram"), "instagram");
  assert.equal(normaliseSource("INSTAGRAM"), "instagram");
  assert.equal(normaliseSource("  instagram  "), "instagram");
  assert.equal(normaliseSource("qwerty"), null);

  const actions = readFileSync(join(WEB_SRC, "features/beta/actions.ts"), "utf8");

  assert.match(
    actions,
    /normaliseSource\(jar\.get\(BETA_SOURCE_COOKIE\)\?\.value\)/,
    "the registration must still read the channel from the source cookie",
  );
  assert.match(
    actions,
    /jar\.delete\(BETA_INTENT_COOKIE\)/,
    "and must forget the intent once it has been carried out",
  );
  assert.ok(
    !/delete\(BETA_SOURCE_COOKIE\)/.test(actions),
    "❗ the source cookie must NOT be cleared: it is a label, not an errand",
  );
});

test("the intent cookie is written only for a signed-out visitor", () => {
  /*
   * The line that keeps the promise about ordinary journeys. A cookie written
   * for a signed-in member survives their next sign-out and sign-in, and
   * would divert a perfectly ordinary return to Eraya into a registration
   * form they never asked for.
   */
  const portal = readFileSync(
    join(WEB_SRC, "app/(marketing)/beta-testers/page.tsx"),
    "utf8",
  );

  assert.match(
    portal,
    /\{signedIn \? null : <BetaIntentCookie \/>\}/,
    "the portal must render the intent cookie only when signed out",
  );
});

/* -------------------------------------------------------------------------
 * The call sites, which is where a correct function stops mattering
 * ---------------------------------------------------------------------- */

const CALL_SITES = [
  ["app/(auth)/auth/callback/route.ts", "the OAuth return"],
  ["app/(auth)/auth/confirm/route.ts", "the email link return"],
] as const;

for (const [file, what] of CALL_SITES) {
  test(`${what} asks for the beta destination, and only when the flow is done`, () => {
    const source = readFileSync(join(WEB_SRC, file), "utf8");

    /*
     * ❗ The composition, spelled out. `onboardingFinished` is the condition
     * every journey test above depends on, and a handler that passed `true`
     * unconditionally would make all of them pass while sending brand new
     * accounts to a registration form with no profile behind them.
     */
    assert.match(
      source,
      /onboardingFinished:\s*onward === authRoutes\.complete/,
      `${file} must gate the divert on there being nothing left to ask`,
    );
    assert.match(
      source,
      /intent:\s*request\.cookies\.get\(BETA_INTENT_COOKIE\)\?\.value/,
      `${file} must read the raw cookie and let intent.ts narrow it`,
    );
    assert.match(
      source,
      /\(await cookies\(\)\)\.delete\(BETA_INTENT_COOKIE\)/,
      `${file} must clear the cookie through the same store as the session`,
    );
    /*
     * The session is written through `cookies()`, and mixing that with
     * `response.cookies` is a documented way to lose a `Set-Cookie` — here it
     * would be the session itself, so a successful sign-in would redirect to
     * a signed-out page. The handlers already carry this note; this keeps the
     * new deletion from being the thing that breaks it.
     */
    assert.ok(
      !/response\.cookies\.(set|delete)/.test(source),
      `${file} must use one cookie mechanism, not two`,
    );
  });
}

test("the completion screen honours the intent, and forgets it before leaving", () => {
  const page = readFileSync(
    join(WEB_SRC, "app/(auth)/onboarding/complete/page.tsx"),
    "utf8",
  );
  const screen = readFileSync(
    join(WEB_SRC, "features/auth/screens/CompleteScreen.tsx"),
    "utf8",
  );

  /*
   * Read on the server and narrowed, not sniffed for truthiness — the value
   * comes from a browser.
   */
  assert.match(
    page,
    /normaliseBetaIntent\(jar\.get\(BETA_INTENT_COOKIE\)\?\.value\)/,
    "the complete page must narrow the cookie it reads",
  );

  /*
   * ❗ After the write, not before it. `completeOnboarding` is what marks the
   * profile finished, and leaving early lands somebody on the registration
   * form with a profile that does not yet say so.
   */
  assert.match(
    screen,
    /completeOnboarding\(\)\.then\(\(\) => \{[\s\S]*?forgetBetaIntentInBrowser\(\);[\s\S]*?router\.replace\(BETA_REGISTER_PATH\)/,
    "the redirect must wait for the completion write and clear the cookie first",
  );

  /*
   * `replace`, not `push`. The completion screen re-runs the write and
   * redirects again on arrival, so leaving it in the history is a loop
   * somebody cannot back out of.
   */
  assert.ok(
    !/router\.push\(BETA_REGISTER_PATH\)/.test(screen),
    "the beta return must replace rather than push",
  );

  // A link as well as a redirect, for a browser whose script did not run.
  assert.match(
    screen,
    /href=\{BETA_REGISTER_PATH\}/,
    "there must be a way forward that does not depend on the redirect",
  );
});

test("❗ the ordinary ending of onboarding still goes to the home page", () => {
  /*
   * The other half of "ordinary journeys are unchanged", read off the screen
   * that was edited. Somebody with no intent cookie must still get the
   * welcome, the digest prompt and the button into Eraya.
   */
  const screen = readFileSync(
    join(WEB_SRC, "features/auth/screens/CompleteScreen.tsx"),
    "utf8",
  );

  assert.match(screen, /router\.push\(appRoutes\.home\)/);
  assert.match(screen, /<DigestOptInPrompt \/>/);
  assert.match(
    screen,
    /if \(betaReturn\) \{/,
    "the beta ending must be a branch off the ordinary one, not a replacement",
  );
});

test("the proxy is untouched by any of this", () => {
  /*
   * The session refresh and the auth guard, with a 10 ms CPU budget it has
   * been killed by once. The whole cookie design exists to keep a campaign's
   * return address out of it, and the easiest way to undo that is to add
   * "just one" prefix here.
   */
  const proxy = readFileSync(join(WEB_SRC, "lib/supabase/proxy.ts"), "utf8");

  assert.ok(
    !/beta/i.test(proxy),
    "the proxy must know nothing about the beta programme",
  );
});

/* -------------------------------------------------------------------------
 * The Google Play email field
 * ---------------------------------------------------------------------- */

test("a usable Eraya address is offered, lower-cased", () => {
  assert.equal(playEmailPrefill("asha@gmail.com"), "asha@gmail.com");
  assert.equal(playEmailPrefill("Asha.Rao@Gmail.com"), "asha.rao@gmail.com");
  assert.equal(playEmailPrefill("  asha@gmail.com  "), "asha@gmail.com");
});

test("❗ an account with no usable address gets an empty box, not a broken one", () => {
  /*
   * A phone sign-up leaves `user.email` null. Pre-filling "null" or "—" into
   * a required email field is worse than leaving it blank: the browser
   * refuses the form and the person cannot see why.
   */
  for (const value of [
    null,
    undefined,
    "",
    "   ",
    "not-an-address",
    "@gmail.com",
    "asha@",
    "asha@gmail",
    "asha @gmail.com",
    "asha@@gmail.com",
    "—",
    123,
    {},
  ]) {
    assert.equal(
      playEmailPrefill(value as string | null),
      "",
      `${JSON.stringify(value)} must not be offered as an address`,
    );
    assert.equal(looksLikeEmailAddress(value), false);
  }
});

test("the field stays editable and the form still sends what is in it", () => {
  const form = readFileSync(join(WEB_SRC, "features/beta/RegisterForm.tsx"), "utf8");

  assert.match(form, /name="playEmail"/, "the field keeps its name");
  assert.match(form, /required/, "and is still required");
  assert.match(
    form,
    /onChange=\{\(event\) => setPlayEmail\(event\.target\.value\)\}/,
    "❗ the pre-fill must be editable: the Google Play account is often a different one",
  );
  assert.ok(
    !/readOnly|disabled=\{true\}/.test(form),
    "the field must never be locked to the Eraya address",
  );
});

test("❗ the pre-fill never claims to have been checked against Google Play", () => {
  /*
   * The honesty rule this whole product is built on, applied to the one place
   * it is easiest to break: a box that already has an address in it reads as
   * a confirmed one. Eraya cannot see Google Play — that is the finding the
   * programme's terms are organised around — so the sentence beside the box
   * has to say both halves, and it must disappear the moment somebody types
   * their own address over it.
   */
  const form = readFileSync(join(WEB_SRC, "features/beta/RegisterForm.tsx"), "utf8");

  assert.match(
    form,
    /showingPrefill = prefill !== "" && playEmail === prefill/,
    "the note must be tied to the box still holding what we put in it",
  );
  assert.match(
    form,
    /\{showingPrefill \? \([\s\S]*?beta\.playEmailPrefilled/,
    "and must be rendered only then",
  );

  const en = readLocale("en");
  const prefilled = value(en, "playEmailPrefilled");

  assert.match(
    prefilled,
    /not checked this against Google Play and cannot/,
    "the English copy must say Eraya has not checked it, and cannot",
  );
  assert.ok(
    !/verified|confirmed/i.test(prefilled),
    `the pre-fill note must not use the language of verification: ${prefilled}`,
  );
});

/* -------------------------------------------------------------------------
 * Six languages, because a missing key is a member reading English
 * ---------------------------------------------------------------------- */

const LOCALES = ["en", "hi", "bn", "mr", "ta", "te"] as const;

function readLocale(locale: string): string {
  return readFileSync(
    join(process.cwd(), "packages/i18n/src/locales", `${locale}.ts`),
    "utf8",
  );
}

function value(source: string, key: string): string {
  const found = new RegExp(`\\b${key}:\\s*\\n?\\s*"([^"]*)"`).exec(source);
  assert.ok(found, `${key} has no value`);
  return found[1];
}

test("every language has the new Google Play instructions", () => {
  const keys = [
    "playEmailPrefilled",
    "playEmailFindTitle",
    "playEmailFindStep1",
    "playEmailFindStep2",
    "playEmailFindStep3",
    "playEmailSameAccount",
  ];

  for (const locale of LOCALES) {
    const source = readLocale(locale);
    for (const key of keys) {
      const text = value(source, key);
      assert.ok(
        text.trim().length > 0,
        `${locale}.beta.${key} is empty`,
      );
    }
  }
});

test("every language has the completion screen's beta ending", () => {
  for (const locale of LOCALES) {
    const source = readLocale(locale);
    for (const key of ["betaReturning", "betaReturningCta"]) {
      assert.ok(value(source, key).trim().length > 0, `${locale}.${key}`);
    }
  }
});

test("❗ the three Play Store steps survive translation in every language", () => {
  /*
   * The instruction is "Play Store, profile picture, top right", and the two
   * words that make it followable are the product name and the corner. A
   * translator who rendered "Google Play Store" into script leaves somebody
   * hunting for an app that is not called that on their phone.
   */
  for (const locale of LOCALES) {
    const source = readLocale(locale);

    assert.match(
      value(source, "playEmailFindStep1"),
      /Google Play Store/,
      `${locale} must name the app as it appears on the phone`,
    );
    assert.match(
      value(source, "playEmailSameAccount"),
      /Google/,
      `${locale} must name the account provider`,
    );
  }
});

/* -------------------------------------------------------------------------
 * The programme terms, which had gone stale
 * ---------------------------------------------------------------------- */

const TERMS = join(process.cwd(), "packages/legal/src", "beta.ts");

test("❗ the terms no longer say an administrator adds you to the list", () => {
  /*
   * The published terms described a process that stopped existing when the
   * campaign moved to a Google Group: export a CSV, paste addresses into the
   * Play Console, tick "invited". A participant reading that waits for an
   * invitation that is never coming, because the step that replaced it is one
   * they have to take themselves.
   */
  const source = readFileSync(TERMS, "utf8");

  const stale = [
    "added your Google Play address to the tester list",
    "so that you can be added to the tester list",
  ];

  for (const sentence of stale) {
    assert.ok(
      !source.includes(sentence),
      `the terms still carry the stale sentence: "${sentence}"`,
    );
  }
});

test("the terms describe joining the group, and say Eraya cannot see it", () => {
  const source = readFileSync(TERMS, "utf8");

  assert.match(
    source,
    /Join the Eraya testers' group on Google Groups/,
    "the group step must be listed among what is asked",
  );
  assert.match(
    source,
    /Eraya cannot see the membership of the Google Group/,
    "and the terms must say Eraya cannot verify it",
  );
  assert.match(
    source,
    /that you joined the group, that you joined the test, and that you installed the app/,
    "the self-reports must be listed as the participant's word",
  );
});

test("❗ nothing in the terms claims a check Eraya cannot perform", () => {
  /*
   * The standing rule for this document, re-asserted after an edit to it.
   * The Play Console reports how MANY testers are opted in and never which,
   * and there is no Google Groups API here — so any sentence promising a
   * per-person check is a promise nobody can keep.
   */
  const source = readFileSync(TERMS, "utf8");

  assert.ok(
    !/we (?:have )?(?:confirmed|verified) (?:that )?you (?:are|were|joined)/i.test(
      source,
    ),
    "the terms must not claim to have confirmed an individual's membership",
  );
  assert.match(
    source,
    /It reports how many testers are opted in to a closed test; it does not say which accounts they are\./,
    "the Play Console limit must still be stated",
  );
});

test("the version and the effective date are unchanged by a correction", () => {
  /*
   * ❗ Deliberate, and measured against production on the day: `closed-beta-2`
   * is open but `beta_participants` holds zero rows, so there is no acceptance
   * pointing at wording nobody saw — which is the only harm re-versioning
   * prevents. The amendment is also a correction rather than a change of
   * terms: nothing asked of a participant moved.
   *
   * Bumping is not a code-only act either. `beta_register` refuses a submitted
   * version that differs from the campaign row's, so the constant and
   * `admin_beta_update_campaign` have to move together on a live campaign.
   * That is the owner's operational decision, and this test is here so that
   * the next person to amend these words finds the reasoning rather than
   * guessing at it.
   */
  const source = readFileSync(TERMS, "utf8");

  assert.match(source, /BETA_TERMS_VERSION = "2026-12-21"/);
  assert.match(source, /BETA_TERMS_EFFECTIVE_DATE = "21 December 2026"/);
  assert.match(
    source,
    /beta_participants` holds ZERO rows/,
    "the reasoning for not re-versioning must stay with the constant",
  );
});
