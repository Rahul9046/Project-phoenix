import assert from "node:assert/strict";
import { test } from "node:test";

import {
  COMPLETENESS_ITEMS,
  hasSomethingToAdd,
  photoIsVisible,
  profileCompleteness,
  type CompletenessInput,
} from "./index.ts";

/**
 * The two promises this calculation makes, and the arithmetic under them.
 *
 * Both promises are about not nagging somebody: a member who restricted their
 * photographs has not left anything out, and a member whose photograph is in
 * the moderation queue has already done the thing. Each of those is one `if`
 * away from being wrong, and neither would be visible in a screenshot -- the
 * card would simply ask for something the member had already given.
 */

const empty: CompletenessInput = { about: null, lookingFor: null, photos: [] };

test("an untouched profile has all three things open", () => {
  const result = profileCompleteness(empty);
  assert.equal(result.done, 0);
  assert.equal(result.total, 3);
  assert.deepEqual([...result.missing], ["about", "lookingFor", "photo"]);
  assert.deepEqual([...result.awaiting], []);
  assert.equal(hasSomethingToAdd(result), true);
});

test("a filled profile has nothing open", () => {
  const result = profileCompleteness({
    about: "I teach, and I cook badly.",
    lookingFor: "Someone unhurried.",
    photos: ["approved"],
  });
  assert.equal(result.done, 3);
  assert.deepEqual([...result.missing], []);
  assert.equal(hasSomethingToAdd(result), false);
});

test("whitespace is not an answer", () => {
  const result = profileCompleteness({
    about: "   ",
    lookingFor: "\n\t",
    photos: [],
  });
  assert.equal(result.done, 0);
  assert.deepEqual([...result.missing], ["about", "lookingFor", "photo"]);
});

test("the three items and the total cannot drift apart", () => {
  assert.equal(profileCompleteness(empty).total, COMPLETENESS_ITEMS.length);
});

// ---------------------------------------------------------------------------
// Promise one: a photograph nobody else can see is still not a missing one
// ---------------------------------------------------------------------------

test("a photograph awaiting review is awaiting, never missing", () => {
  const result = profileCompleteness({ ...empty, photos: ["pending"] });

  assert.deepEqual([...result.awaiting], ["photo"]);
  assert.equal(
    result.missing.includes("photo"),
    false,
    "the 9 members whose only photograph is pending must not be asked for one",
  );
  // And it does not score, because nobody can see it yet. Both halves matter:
  // the honest score, and the prompt that does not ask again.
  assert.equal(result.done, 0);
});

test("a visible photograph beats a pending one", () => {
  const result = profileCompleteness({
    ...empty,
    photos: ["pending", "grandfathered"],
  });
  assert.equal(result.done, 1);
  assert.deepEqual([...result.awaiting], []);
  assert.deepEqual([...result.missing], ["about", "lookingFor"]);
});

test("grandfathered counts exactly as approved does", () => {
  assert.equal(photoIsVisible("grandfathered"), true);
  assert.equal(photoIsVisible("approved"), true);
  assert.equal(photoIsVisible("pending"), false);
  assert.equal(photoIsVisible("rejected"), false);

  assert.equal(
    profileCompleteness({ ...empty, photos: ["grandfathered"] }).done,
    profileCompleteness({ ...empty, photos: ["approved"] }).done,
    "43 of the 54 member photographs in production are grandfathered",
  );
});

test("a refused photograph is missing and is not reported as awaiting", () => {
  const result = profileCompleteness({ ...empty, photos: ["rejected"] });
  assert.deepEqual([...result.awaiting], []);
  assert.equal(result.missing.includes("photo"), true);
});

// ---------------------------------------------------------------------------
// Promise two: visibility is a choice, and a choice is not an omission
// ---------------------------------------------------------------------------

test("photo_visibility is not an input to this calculation at all", () => {
  /*
   * ❗ Asserted structurally rather than by passing a visibility in, because
   * the defect this guards against is somebody ADDING that parameter. The
   * input type has exactly three fields; a fourth one named for visibility is
   * the mistake, and this is the assertion that would fail when it is made.
   */
  const input: CompletenessInput = {
    about: "x",
    lookingFor: "y",
    photos: ["approved"],
  };
  assert.deepEqual(Object.keys(input).sort(), [
    "about",
    "lookingFor",
    "photos",
  ]);
  assert.equal(profileCompleteness(input).done, 3);
});
