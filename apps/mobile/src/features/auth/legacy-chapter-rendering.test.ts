import assert from "node:assert/strict";
import { test } from "node:test";

import { relationshipLabelKeyFor, relationshipOptions } from "./types.ts";

/**
 * What a pre-0.1.8 Android build does with a chapter it has never heard of.
 *
 *   npm test
 *
 * ---------------------------------------------------------------------------
 * Why this file reimplements code instead of importing it
 * ---------------------------------------------------------------------------
 * The thing under test is **a bundle that is already on somebody's phone**. Its
 * code cannot be imported, changed or recalled, so the only way to test against
 * it is to carry a faithful copy of the two things it does, taken from the
 * `android-v0.1.7` tag:
 *
 *   * `LEGACY_LABEL_KEYS` — a CLOSED `Record<RelationshipStatus, TranslationKey>`
 *     with exactly three keys, indexed directly;
 *   * `legacyLookup` — `packages/i18n`'s `lookup` as it was before this branch
 *     hardened it, which opens with `key.split(".")`.
 *
 * ❗ A copy that has drifted proves nothing, so the first test is a MUST-FAIL
 * control: the legacy renderer has to THROW on `never_married`. If somebody
 * "fixes" the copy, that test fails and says so, rather than every other test
 * in this file quietly passing on a renderer that no longer reproduces the
 * defect.
 *
 * ---------------------------------------------------------------------------
 * What it establishes
 * ---------------------------------------------------------------------------
 * The crash is unreachable because of what the DATABASE will store, not because
 * of anything a client does — `profiles_guard_expanded_eligibility` refuses a
 * member-originated write that moves a finished profile into the chapter, and
 * `npm run eligibility:local` §16 proves that against real rows through the
 * real API. This file is the other half: given the set of values a legacy
 * build's own-profile read can receive, none of them throws in a legacy build.
 *
 * It also pins the contract the current client must keep: every value the enum
 * can hold must be renderable by THIS build, so the next chapter added is a
 * one-release change rather than two.
 */

/** The three-key map compiled into every build up to and including 0.1.7. */
const LEGACY_LABEL_KEYS: Record<string, string> = {
  divorced: "onboarding.relationship.divorced",
  separated: "onboarding.relationship.separated",
  widowed: "onboarding.relationship.widowed",
};

/**
 * `packages/i18n`'s `lookup`, as 0.1.7 compiled it.
 *
 * The only difference from today's is the missing non-string guard, and that
 * one line is the whole bug: `undefined.split` is a TypeError thrown while a
 * React component is rendering.
 */
function legacyLookup(source: Record<string, unknown>, key: string): string | undefined {
  let node: unknown = source;
  for (const segment of key.split(".")) {
    if (typeof node !== "object" || node === null) return undefined;
    node = (node as Record<string, unknown>)[segment];
  }
  return typeof node === "string" ? node : undefined;
}

/** A dictionary just deep enough for the three keys above to resolve. */
const DICTIONARY = {
  onboarding: {
    relationship: {
      divorced: "Divorced",
      separated: "Separated",
      widowed: "Widowed",
    },
  },
};

const legacyT = (key: string) => legacyLookup(DICTIONARY, key) ?? "";

/**
 * `you/profile.tsx` at the `android-v0.1.7` tag, reduced to the one expression
 * that matters:
 *
 *     {profile?.relationshipStatus ? (
 *       <Text>{t(relationshipLabelKeys[profile.relationshipStatus])}</Text>
 *     ) : null}
 */
function legacyOwnProfileChapter(status: string | null): string | null {
  return status ? legacyT(LEGACY_LABEL_KEYS[status]) : null;
}

/**
 * Every value a legacy build's own-profile read can receive.
 *
 * `relationship_status` is nullable and has been since the column existed, so
 * null is in the set — it is what every account holds between signup and the
 * chapter question. `never_married` is NOT in the set, and that is the claim
 * the database enforces and the runtime probe measures.
 */
const LEGACY_REACHABLE_VALUES = ["divorced", "separated", "widowed", null] as const;

test("❗ control: a legacy build THROWS on never_married", () => {
  /*
   * The must-fail control. Without it, every assertion below would pass just as
   * happily against a renderer that had stopped reproducing the defect, and the
   * file would be evidence for nothing. `eraya-selective-migration-deploy`
   * records a guard suite that printed seven greens while measuring nothing for
   * exactly this reason.
   */
  assert.throws(
    () => legacyOwnProfileChapter("never_married"),
    TypeError,
    "the legacy renderer no longer reproduces the crash, so this file proves nothing",
  );
});

test("...and on any other chapter it has never heard of", () => {
  // Not only this one value. The next addition to the enum would do the same,
  // which is why the current client's lookup is total rather than a map.
  for (const unknown of ["engaged", "annulled", "widower", ""]) {
    if (unknown === "") {
      assert.equal(legacyOwnProfileChapter(unknown), null, "empty string is falsy");
      continue;
    }
    assert.throws(() => legacyOwnProfileChapter(unknown), TypeError, unknown);
  }
});

test("every value a legacy own-profile read can receive renders without throwing", () => {
  for (const value of LEGACY_REACHABLE_VALUES) {
    assert.doesNotThrow(
      () => legacyOwnProfileChapter(value),
      `a legacy build cannot render ${String(value)}`,
    );
  }
});

test("null renders as absent rather than as anything", () => {
  /*
   * Worth asserting because null was considered as the escape hatch and
   * rejected: `nextRouteFor` opens with
   * `if (!profile.relationshipStatus) return routes.relationship`, so a null on
   * a FINISHED profile would park the member on an onboarding screen that does
   * not offer the chapter they chose. Safe on this screen, fatal to the app.
   */
  assert.equal(legacyOwnProfileChapter(null), null);
});

test("never_married is absent from the legacy map, which is the whole problem", () => {
  assert.equal(LEGACY_LABEL_KEYS.never_married, undefined);
  assert.deepEqual(Object.keys(LEGACY_LABEL_KEYS).sort(), [
    "divorced",
    "separated",
    "widowed",
  ]);
});

// ---------------------------------------------------------------------------
// The current client, which must be able to render everything the enum holds.
// ---------------------------------------------------------------------------

test("the current client renders every chapter the enum can hold", () => {
  for (const option of relationshipOptions) {
    const key = relationshipLabelKeyFor(option.value);
    assert.equal(
      key,
      option.labelKey,
      `${option.value} has no label key in this build`,
    );
  }
});

test("the current client is total: an unknown chapter is absent, not a throw", () => {
  /*
   * The property that makes the NEXT enum addition a one-release change. A
   * closed `Record` cannot have it; a lookup that returns null can.
   */
  for (const unknown of ["engaged", "annulled", "", null, undefined]) {
    assert.doesNotThrow(() => relationshipLabelKeyFor(unknown));
    assert.equal(relationshipLabelKeyFor(unknown), null, String(unknown));
  }
});

test("never_married IS renderable by this build", () => {
  assert.equal(
    relationshipLabelKeyFor("never_married"),
    "onboarding.relationship.neverMarried",
  );
});
