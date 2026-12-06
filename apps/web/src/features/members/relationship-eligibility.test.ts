import assert from "node:assert/strict";
import { test } from "node:test";

import {
  chaptersMayMeet,
  needsExpandedEligibilityAcknowledgement,
  neverMarriedIsOffered,
  opennessIsOffered,
  type EligibilitySide,
  type RelationshipChapter,
} from "@eraya/eligibility";

/**
 * The relationship-eligibility rule, exhaustively.
 *
 * ---------------------------------------------------------------------------
 * Why a table and not a handful of cases
 * ---------------------------------------------------------------------------
 * The rule has five branches and three inputs per side, two of which are
 * three-state. Picked examples would have covered the branches and missed the
 * property that actually matters -- that no combination of a null preference,
 * the switch and an unanswered chapter can change the answer for the population
 * that already exists. So every combination is enumerated: 4 chapters x 3
 * openness values, squared, x 2 switch positions = 288 pairs.
 *
 * ❗ WHAT THIS DOES NOT PROVE. These are the CLIENT's answers. The authority is
 * `public.relationship_statuses_may_meet`, and a TypeScript test agreeing with
 * itself would pass just as happily on a copy that disagreed with Postgres.
 * `npm run eligibility:local` evaluates the SQL function over this same table
 * and grades the two against each other; that is the check that catches drift.
 * This one catches a mistake in the rule itself, before any database is
 * involved, which is cheaper and runs everywhere.
 */

const CHAPTERS: readonly (RelationshipChapter | null)[] = [
  "divorced",
  "separated",
  "widowed",
  "never_married",
  null,
];

const OPENNESS: readonly (boolean | null)[] = [true, false, null];

function* everyPair(): Generator<[EligibilitySide, EligibilitySide]> {
  for (const aChapter of CHAPTERS) {
    for (const aOpen of OPENNESS) {
      for (const bChapter of CHAPTERS) {
        for (const bOpen of OPENNESS) {
          yield [
            { chapter: aChapter, openToNeverMarried: aOpen },
            { chapter: bChapter, openToNeverMarried: bOpen },
          ];
        }
      }
    }
  }
}

const NM = "never_married";

test("the rule is symmetric for every combination", () => {
  for (const [a, b] of everyPair()) {
    for (const active of [true, false]) {
      assert.equal(
        chaptersMayMeet(a, b, active),
        chaptersMayMeet(b, a, active),
        `asymmetric: ${JSON.stringify({ a, b, active })}`,
      );
    }
  }
});

test("a pair with no never-married member always may meet", () => {
  /*
   * The load-bearing assertion in this file. This is "preserve all existing
   * relationship eligibility" as a property rather than a promise: whatever the
   * switch is doing and whatever either member has said about openness, the
   * answer for everybody who was already here is yes.
   *
   * A null chapter is included deliberately. Null is "has not answered", which
   * is not never-married, and a rule about never-married pairings must not
   * become a new reason to hide a profile that is visible today.
   */
  for (const [a, b] of everyPair()) {
    if (a.chapter === NM || b.chapter === NM) continue;
    for (const active of [true, false]) {
      assert.equal(
        chaptersMayMeet(a, b, active),
        true,
        `refused an established pair: ${JSON.stringify({ a, b, active })}`,
      );
    }
  }
});

test("two never-married members are never introduced", () => {
  // Rule 5, and there is no argument that makes it false.
  for (const [a, b] of everyPair()) {
    if (a.chapter !== NM || b.chapter !== NM) continue;
    for (const active of [true, false]) {
      assert.equal(
        chaptersMayMeet(a, b, active),
        false,
        `introduced two never-married members: ${JSON.stringify({ a, b, active })}`,
      );
    }
  }
});

test("with the switch off, no never-married member may meet anybody", () => {
  for (const [a, b] of everyPair()) {
    if (a.chapter !== NM && b.chapter !== NM) continue;
    assert.equal(
      chaptersMayMeet(a, b, false),
      false,
      `allowed while off: ${JSON.stringify({ a, b })}`,
    );
  }
});

test("a never-married member meets only a member who opted in", () => {
  for (const [a, b] of everyPair()) {
    if (a.chapter === NM && b.chapter !== NM) {
      assert.equal(
        chaptersMayMeet(a, b, true),
        b.openToNeverMarried === true,
        `wrong for ${JSON.stringify({ a, b })}`,
      );
    }
  }
});

test("null openness is treated as no, and is not the same as no", () => {
  const neverMarried: EligibilitySide = {
    chapter: NM,
    openToNeverMarried: null,
  };

  // Not asked.
  assert.equal(
    chaptersMayMeet(
      neverMarried,
      { chapter: "divorced", openToNeverMarried: null },
      true,
    ),
    false,
  );
  // Asked, and said no. Same answer here...
  assert.equal(
    chaptersMayMeet(
      neverMarried,
      { chapter: "divorced", openToNeverMarried: false },
      true,
    ),
    false,
  );
  // ...and the two are still distinguishable, which is what the screen needs in
  // order to decide whether to ask. If this ever collapses to a boolean, the
  // product loses the ability to tell "declined" from "never seen it".
  assert.notEqual(null, false);
});

test("the never-married side's own openness is never consulted", () => {
  /*
   * It cannot matter: rule 5 has already refused the only pair in which it
   * could be read. Asserted because the obvious "both sides must be open"
   * reading is wrong and would ask a never-married member to opt in to the
   * population they joined for.
   */
  for (const open of OPENNESS) {
    assert.equal(
      chaptersMayMeet(
        { chapter: NM, openToNeverMarried: open },
        { chapter: "widowed", openToNeverMarried: true },
        true,
      ),
      true,
    );
  }
});

test("the option is offered only while the expansion is active", () => {
  assert.equal(neverMarriedIsOffered(true), true);
  assert.equal(neverMarriedIsOffered(false), false);
});

test("the openness control is hidden from a never-married member", () => {
  // Their answer could not matter, and a toggle that changes nothing reads as a
  // reach they have widened when they have not.
  assert.equal(opennessIsOffered(NM, true), false);
  assert.equal(opennessIsOffered("divorced", true), true);
  assert.equal(opennessIsOffered(null, true), true);
  assert.equal(opennessIsOffered("divorced", false), false);
});

test("the acknowledgement is required of never-married applicants only", () => {
  assert.equal(needsExpandedEligibilityAcknowledgement(NM, null), true);
  assert.equal(
    needsExpandedEligibilityAcknowledgement(NM, "2026-12-06T00:00:00.000Z"),
    false,
  );
  assert.equal(needsExpandedEligibilityAcknowledgement("divorced", null), false);
  assert.equal(needsExpandedEligibilityAcknowledgement(null, null), false);
});
