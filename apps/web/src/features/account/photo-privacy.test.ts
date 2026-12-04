import assert from "node:assert/strict";
import { test } from "node:test";

/*
 * The reader `npm run i18n:check` uses. A relative path with an explicit
 * extension, because that is what `node --test` can resolve -- see the note at
 * the end of this comment block. `tsc` infers it through `allowJs`, so the two
 * agree and no suppression is needed.
 */
import {
  localeFiles,
  readLocale,
} from "../../../../../packages/i18n/scripts/read-locales.mjs";

/**
 * What the photograph-visibility screens promise, and what they must never
 * promise.
 *
 *   npm test
 *
 * Almost all of this feature is enforced in Postgres and in the storage
 * authorization layer, which is why the evidence for it is
 * `npm run privacy:local` -- 113 live requests through the real REST and
 * Storage APIs -- and `npm run privacy:local:mutations`, which breaks each of
 * seven controls and requires the probe to notice. None of that is repeated
 * here, because a unit test cannot reach a policy.
 *
 * What a unit test CAN hold is the copy, and on this screen the copy is a
 * promise about a boundary. Three things in particular, each a real wrong
 * rather than a typo:
 *
 *   A member choosing "only my connections" must be told, BEFORE they choose,
 *   that a photograph already on somebody's screen does not come back. The
 *   storage policy cannot recall an issued signed URL or a cached image -- the
 *   migration says so at length -- and the only person who needs to know is the
 *   one on this screen.
 *
 *   The hint for that option must say that interest alone unlocks nothing.
 *   That is the question somebody weighing the setting actually has, and a
 *   privacy control which leaves its central question to be discovered is not a
 *   privacy control.
 *
 *   The placeholder's sentence must carry `{name}`. It is interpolated with the
 *   other member's first name, and a translation that lost the brace would
 *   render the literal text `{name}` on a stranger's profile in one language and
 *   not the others -- silent at runtime, because nothing throws.
 *
 * `npm run i18n:check` already proves key parity and that no value was left in
 * English. This proves the things parity cannot see.
 *
 * ---------------------------------------------------------------------------
 * Why the dictionaries are read from source
 * ---------------------------------------------------------------------------
 * `import { translations } from "@eraya/i18n/all"` is the obvious line and it
 * does not run here. Node's ESM resolver requires explicit file extensions, and
 * the i18n sources import each other extensionless -- correct for `tsc` and for
 * the bundler, fatal for `node --test`, which answers
 * `ERR_MODULE_NOT_FOUND .../locales/en`.
 *
 * So this uses the same reader `npm run i18n:check` uses, which parses the
 * locale files and returns a Map of dotted keys. That has an advantage worth
 * keeping: it reads the files that actually ship, in the form they ship, rather
 * than a compiled view of them.
 */

type Dictionary = Map<string, string>;

const LOCALES: string[] = (localeFiles() as string[]).map((file) =>
  file.replace(/\.ts$/, ""),
);

const DICTIONARIES = new Map<string, Dictionary>(
  (localeFiles() as string[]).map((file) => [
    file.replace(/\.ts$/, ""),
    readLocale(file) as Dictionary,
  ]),
);

function value(locale: string, key: string): string {
  const found = DICTIONARIES.get(locale)?.get(key);
  assert.equal(typeof found, "string", `${locale}.${key} is missing`);
  return found as string;
}

/** The panel's keys, which must all be present and non-empty in every language. */
const PANEL = [
  "title",
  "lede",
  "groupLabel",
  "eligibleMembers",
  "eligibleMembersHint",
  "connectionsOnly",
  "connectionsOnlyHint",
  "delay",
  "saved",
  "failed",
].map((key) => `photos.visibility.${key}`);

/**
 * "An hour", in any of the six scripts.
 *
 * Matched on the word for hour rather than on a digit, because four of the six
 * translations spell the duration out. The point of the assertion is that the
 * window is NAMED -- a vague "this may take a while" is not a disclosure.
 */
const NAMES_THE_WINDOW = /hour|घंट|ঘণ্ট|तास|மணி|గంట/i;

test("all six languages are read", () => {
  assert.equal(LOCALES.length, 6);
  assert.ok(LOCALES.includes("en"), "English is among them");
});

// ---------------------------------------------------------------------------
// The setting itself
// ---------------------------------------------------------------------------

test("every locale carries the whole visibility panel, non-empty", () => {
  for (const locale of LOCALES) {
    for (const key of PANEL) {
      assert.ok(value(locale, key).trim().length > 0, `${locale}.${key} is empty`);
    }
  }
});

test("❗ the revocation delay is disclosed in every language, before the choice", () => {
  for (const locale of LOCALES) {
    const delay = value(locale, "photos.visibility.delay");
    assert.match(
      delay,
      NAMES_THE_WINDOW,
      `${locale} must name the window rather than gesture at it: ${delay}`,
    );
  }
});

test("❗ no part of the panel promises more than the system delivers", () => {
  /*
   * A signed URL already issued keeps working until it expires, and nothing
   * recalls an image already on a device -- see the end of
   * `20261204100100_photograph_visibility.sql`. English only for the wording
   * traps, because they are claims about meaning; the delay disclosure above is
   * what holds the other five to the same promise.
   */
  const OVERPROMISES = [
    /\bimmediately\b/i,
    /\bat once\b/i,
    /\binstantly\b/i,
    /\brevoke/i,
    /\bno longer see\b/i,
    /\bnobody can see\b/i,
  ];

  for (const key of PANEL) {
    const text = value("en", key);
    for (const pattern of OVERPROMISES) {
      assert.doesNotMatch(
        text,
        pattern,
        `en.${key} promises more than the storage policy can do: ${text}`,
      );
    }
  }
});

test("neither option is sold as the safe one", () => {
  /*
   * A privacy control that nudges has decided for the member. This one
   * describes what will be true; it does not advise.
   */
  const NUDGES = [/\brecommended\b/i, /\bsafer\b/i, /\bwe suggest\b/i, /\bbest\b/i];

  for (const key of PANEL) {
    const text = value("en", key);
    for (const pattern of NUDGES) {
      assert.doesNotMatch(text, pattern, `en.${key} nudges: ${text}`);
    }
  }
});

test("❗ the restricted option's hint says that interest alone unlocks nothing", () => {
  const hint = value("en", "photos.visibility.connectionsOnlyHint");
  assert.match(hint, /interest/i, `the hint must address interest: ${hint}`);
  assert.match(hint, /both/i, `...and say both people have to choose: ${hint}`);
});

// ---------------------------------------------------------------------------
// The placeholder another member sees
// ---------------------------------------------------------------------------

test("❗ the placeholder's sentence interpolates {name} exactly once, in every language", () => {
  for (const locale of LOCALES) {
    const body = value(locale, "common.photosAfterConnectingBody");
    assert.ok(
      body.includes("{name}"),
      `${locale} lost its placeholder: ${body}`,
    );
    /*
     * Exactly one, and spelled exactly `name`. `TranslationVars` is keyed by
     * the literal brace content, so `{names}` or `{Name}` would survive into
     * the sentence a member reads.
     */
    assert.deepEqual(
      body.match(/\{(\w+)\}/g),
      ["{name}"],
      `${locale} must interpolate the name exactly once: ${body}`,
    );
  }
});

test("the short label carries no placeholder, because it is drawn without a name", () => {
  /*
   * `photosAfterConnecting` is the few words set inside a 4:5 tile and used as
   * an avatar's accessible name, where the name is either already beside it or
   * supplied separately. A `{name}` here would render literally.
   */
  for (const locale of LOCALES) {
    const label = value(locale, "common.photosAfterConnecting");
    assert.ok(label.trim().length > 0, `${locale} label is empty`);
    assert.doesNotMatch(label, /\{\w+\}/, `${locale} must not interpolate: ${label}`);
  }
});

test("❗ the placeholder never implies how many photographs are withheld", () => {
  /*
   * `member_card.photo_count` is 0 to a viewer who is locked out, deliberately,
   * so that a count cannot leak what the setting withholds. The copy must not
   * reintroduce the leak.
   */
  for (const locale of LOCALES) {
    for (const key of [
      "common.photosAfterConnecting",
      "common.photosAfterConnectingBody",
    ]) {
      const text = value(locale, key);
      assert.doesNotMatch(
        text,
        /\{count\}|\{photos\}|\d/,
        `${locale}.${key} must not imply a number of photographs: ${text}`,
      );
    }
  }
});
