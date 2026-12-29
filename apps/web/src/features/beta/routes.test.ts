import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";

/**
 * Which address is the beta programme, and which address is the download.
 *
 * ---------------------------------------------------------------------------
 * Why a test and not a probe
 * ---------------------------------------------------------------------------
 * `npm run positioning:probe` already asks production whether `/beta` still
 * 308s to `/download`. It runs against a deploy, which means it can only find
 * out after the fact, and it says nothing at all about the thing that actually
 * went wrong here: a comment, a doc or a runbook telling somebody the
 * programme is at `/beta`. A reader who believes that publishes the wrong link
 * on Instagram, and no HTTP assertion anywhere catches it.
 *
 * So this file locks the contract in the repository, where it can fail before
 * a deploy rather than after one.
 *
 * ---------------------------------------------------------------------------
 * The contract
 * ---------------------------------------------------------------------------
 *   /beta           308 -> /download, for ever. It is the old Android download
 *                   page and the address is in Instagram bios, WhatsApp
 *                   messages and browser histories nobody gets to edit.
 *   /beta-testers   the programme: recruiting page and tester dashboard, one
 *                   page, public, rendering whichever of its five campaign
 *                   states applies -- including "nothing is running".
 *
 * Both halves matter. A `/beta` that stops redirecting breaks every old
 * download link; a `/beta-testers` that redirects when no campaign is running
 * sends a recruit to a download page instead of telling them the dates.
 */

const ROOT = process.cwd();
const WEB = join(ROOT, "apps/web/src");

const BETA_REDIRECT = join(WEB, "app/beta/page.tsx");
const PORTAL = join(WEB, "app/(marketing)/beta-testers/page.tsx");
const REGISTER = join(WEB, "app/(marketing)/beta-testers/register/page.tsx");
const LANDING = join(WEB, "features/beta/Landing.tsx");
const PROXY = join(WEB, "lib/supabase/proxy.ts");

const read = (path: string) => readFileSync(path, "utf8");

/* -------------------------------------------------------------------------
 * /beta stays the download redirect
 * ---------------------------------------------------------------------- */

test("/beta permanently redirects to /download", () => {
  const source = read(BETA_REDIRECT);

  assert.match(
    source,
    /permanentRedirect\(\s*"\/download"\s*\)/,
    "app/beta/page.tsx must permanentRedirect to /download",
  );
});

test("❗ /beta never redirects to the programme", () => {
  // The defect this whole contract exists to prevent: a first draft of the
  // rewards programme took this address, so everybody following an old
  // download link would have landed on a fourteen-day testing commitment.
  const source = read(BETA_REDIRECT);

  const target = /(?:permanentRedirect|redirect)\(\s*"([^"]+)"/.exec(source);
  assert.ok(target, "app/beta/page.tsx redirects somewhere");
  assert.equal(
    target[1],
    "/download",
    "/beta must send people to the app, never to the programme",
  );
});

test("/beta is a redirect only -- it renders nothing", () => {
  const source = read(BETA_REDIRECT);

  // A redirect page that also imports portal components is a redirect page
  // somebody is part way through turning into a second portal.
  assert.doesNotMatch(
    source,
    /from "@\/features\/beta\//,
    "app/beta/page.tsx must not import the beta feature",
  );
});

/* -------------------------------------------------------------------------
 * /beta-testers is the programme, and is reachable
 * ---------------------------------------------------------------------- */

test("the programme is at /beta-testers", () => {
  const source = read(PORTAL);

  assert.match(source, /BetaLanding/, "the portal renders the landing page");
  assert.match(
    source,
    /canonical:\s*"\/beta-testers"/,
    "the portal declares /beta-testers as its canonical address",
  );
});

test("❗ /beta-testers is public -- no auth guard stands in front of it", () => {
  // `PROTECTED_PREFIXES` redirects a signed-out visitor to /login and drops
  // the query string on the way, so a guarded portal would lose both the
  // recruit and the `?source=` label that says which post brought them.
  const proxy = read(PROXY);

  const block = /const PROTECTED_PREFIXES = \[([\s\S]*?)\];/.exec(proxy);
  assert.ok(block, "proxy.ts declares PROTECTED_PREFIXES");

  const prefixes = [...block[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  for (const prefix of prefixes) {
    assert.ok(
      !"/beta-testers".startsWith(prefix),
      `/beta-testers must not sit behind the ${prefix} guard`,
    );
  }
});

test("❗ the portal explains itself instead of redirecting away", () => {
  // The reported symptom was "/beta sends me to /download". The portal must
  // never learn the same habit: somebody arriving before a campaign opens is
  // exactly the person who wants to read what will be asked of them.
  const source = read(PORTAL);

  assert.doesNotMatch(
    source,
    /\b(?:permanentRedirect|redirect)\(/,
    "/beta-testers must render a state, never redirect",
  );
});

test("the landing page has a state for every campaign, including none", () => {
  const landing = read(LANDING);

  assert.match(
    landing,
    /if \(!campaign\)/,
    "a null campaign renders its own state rather than failing",
  );

  for (const phase of ["upcoming", "paused", "closed", "open"]) {
    assert.match(
      landing,
      new RegExp(`"${phase}"`),
      `the landing page handles the ${phase} phase`,
    );
  }
});

test("the registration form falls back to the portal, not the download", () => {
  // It is allowed to redirect -- it is a form, and a form nobody can submit is
  // worse than the page with the dates on it. It must land on the portal.
  const source = read(REGISTER);

  const targets = [...source.matchAll(/\bredirect\(\s*"([^"]+)"\s*\)/g)].map(
    (m) => m[1],
  );

  assert.ok(targets.length > 0, "the form redirects in its refusal paths");
  for (const target of targets) {
    assert.equal(
      target,
      "/beta-testers",
      "a refused registration goes back to the portal",
    );
  }
});

/* -------------------------------------------------------------------------
 * Exactly one portal
 * ---------------------------------------------------------------------- */

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else out.push(path);
  }
  return out;
}

test("❗ there is one portal implementation, not two", () => {
  // A second page rendering `BetaLanding` is a copy that will drift: one of
  // them gets the new campaign state and the other goes on telling people the
  // old one.
  const pages = walk(join(WEB, "app")).filter((p) => p.endsWith("page.tsx"));

  const renderers = pages.filter((p) => /\bBetaLanding\b/.test(read(p)));

  assert.deepEqual(
    renderers.map((p) => relative(ROOT, p).replace(/\\/g, "/")),
    ["apps/web/src/app/(marketing)/beta-testers/page.tsx"],
    "only /beta-testers may render the beta landing page",
  );
});

/* -------------------------------------------------------------------------
 * Nothing anywhere calls /beta the programme
 * ---------------------------------------------------------------------- */

/**
 * Every place a human reads about this feature.
 *
 * Docs and comments are included deliberately. The reference that was wrong
 * when this test was written was a comment in `packages/legal` claiming the
 * programme terms are "rendered inside `/beta`" -- nothing executes a comment,
 * and somebody acting on it still publishes the wrong link.
 */
const PROSE_ROOTS = [
  join(ROOT, "apps/web/src"),
  join(ROOT, "packages/legal/src"),
  join(ROOT, "docs"),
];

/**
 * Words that mean the writer is talking about the redirect.
 *
 * A bare `/beta` is fine -- it has to be nameable -- as long as the sentence
 * naming it is about the address it used to be. A bare `/beta` with none of
 * these nearby is somebody describing the programme at the wrong address.
 */
const REDIRECT_VOCABULARY =
  /download|308|redirect|used to|old address|not the programme|never the programme|why not/i;

test("❗ a bare /beta is always the redirect, never the programme", () => {
  const offences: string[] = [];

  for (const root of PROSE_ROOTS) {
    for (const path of walk(root)) {
      if (!/\.(tsx?|md)$/.test(path)) continue;
      if (path.endsWith("routes.test.ts")) continue; // this file

      const lines = read(path).split(/\r?\n/);
      lines.forEach((line, i) => {
        /*
         * A bare `/beta`, and only that.
         *
         * Not followed by `-testers`, another path segment or a word
         * character, so `/beta-testers`, `app/beta/page.tsx` and `/betamax`
         * are left alone. Not preceded by `admin`, because `/admin/beta` is
         * the moderators' console and a different address entirely. Not
         * preceded by a dot, because `./beta` is a module import.
         */
        if (!/(?<!admin)(?<!\.)\/beta(?![-/\w])/.test(line)) return;

        const context = [lines[i - 1] ?? "", line, lines[i + 1] ?? ""].join(
          " ",
        );
        if (REDIRECT_VOCABULARY.test(context)) return;

        offences.push(
          `${relative(ROOT, path).replace(/\\/g, "/")}:${i + 1}  ${line.trim()}`,
        );
      });
    }
  }

  assert.deepEqual(
    offences,
    [],
    "these name /beta without saying it is the redirect; the programme is /beta-testers",
  );
});
