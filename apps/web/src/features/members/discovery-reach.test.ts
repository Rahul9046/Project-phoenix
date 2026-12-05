import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  DEFAULT_DISCOVERY_REACH,
  DISCOVERY_REACHES,
  beyondReach,
  groupByLocality,
  isDiscoveryReach,
  localityTier,
  reachIncludes,
  widerReach,
} from "@eraya/discovery";

/**
 * The reach rules, and the copy that explains them.
 *
 * `npm run reach:local` grades `localityTier` against the rows the database
 * actually returns, which is the only way to know it agrees with SQL. What a
 * probe cannot reach is the cases that need no database -- a member whose own
 * city is free text, an empty tier, the widest reach having nothing beyond it
 * -- and whether every language says the same thing. That is this file.
 */

const PUNE = { city: "Pune", state: "Maharashtra" };
const NASHIK = { city: "Nashik", state: "Maharashtra" };
const BENGALURU = { city: "Bengaluru", state: "Karnataka" };
/** Typed their city instead of picking one, so there is no state. */
const FREE_TEXT_PUNE = { city: "Pune", state: null };

test("the default reach is the behaviour the product already had", () => {
  assert.equal(DEFAULT_DISCOVERY_REACH, "country");
  assert.ok(isDiscoveryReach(DEFAULT_DISCOVERY_REACH));
});

test("the options are offered widest first", () => {
  assert.deepEqual([...DISCOVERY_REACHES], ["country", "state", "city"]);
});

test("only the three reaches are reaches", () => {
  for (const good of ["city", "state", "country"]) {
    assert.ok(isDiscoveryReach(good), good);
  }
  for (const bad of ["", "COUNTRY", "world", "nearby", null, undefined, 0, {}]) {
    assert.equal(isDiscoveryReach(bad), false, String(bad));
  }
});

test("the three tiers are the three tiers", () => {
  assert.equal(localityTier(PUNE, PUNE), "city");
  assert.equal(localityTier(PUNE, NASHIK), "state");
  assert.equal(localityTier(PUNE, BENGALURU), "elsewhere");
});

test("❗ a card with no state is never local, whatever its name says", () => {
  /*
   * The case the probe caught. A member who typed their city has no `city_id`,
   * so `cities.state` is null and `discovery_candidates` puts them in tier 2 --
   * even when the text is "Pune" and the reader is in Pune. Labelling that card
   * "In Pune" while reach `city` filtered it out would have the page contradict
   * itself.
   */
  assert.equal(localityTier(PUNE, FREE_TEXT_PUNE), "elsewhere");
});

test("❗ a reader with no state has nobody near them, which is what SQL does", () => {
  for (const card of [PUNE, NASHIK, BENGALURU, FREE_TEXT_PUNE]) {
    assert.equal(localityTier(FREE_TEXT_PUNE, card), "elsewhere", card.city ?? "");
  }
});

test("a city name repeated in another state is not the same city", () => {
  assert.equal(
    localityTier(
      { city: "Aurangabad", state: "Maharashtra" },
      { city: "Aurangabad", state: "Bihar" },
    ),
    "elsewhere",
  );
});

test("reach includes exactly the tiers it says", () => {
  assert.deepEqual(
    (["city", "state", "elsewhere"] as const).map((t) => reachIncludes("city", t)),
    [true, false, false],
  );
  assert.deepEqual(
    (["city", "state", "elsewhere"] as const).map((t) => reachIncludes("state", t)),
    [true, true, false],
  );
  assert.deepEqual(
    (["city", "state", "elsewhere"] as const).map((t) => reachIncludes("country", t)),
    [true, true, true],
  );
});

test("widening only ever goes outwards, and stops", () => {
  assert.equal(widerReach("city"), "state");
  assert.equal(widerReach("state"), "country");
  assert.equal(widerReach("country"), null);
});

test("❗ nothing lies beyond the widest reach, so no offer is ever made there", () => {
  const plenty = { inCity: 4, inState: 9, elsewhere: 40 };
  assert.equal(beyondReach("country", plenty), 0);
  assert.equal(beyondReach("state", plenty), 40);
  assert.equal(beyondReach("city", plenty), 49);
});

test("beyond is zero when the wider tiers are genuinely empty", () => {
  // The empty state must then say "nobody further away either" rather than
  // offering a widening that leads to the same empty screen.
  assert.equal(beyondReach("city", { inCity: 0, inState: 0, elsewhere: 0 }), 0);
  assert.equal(beyondReach("state", { inCity: 2, inState: 3, elsewhere: 0 }), 0);
});

test("grouping partitions and keeps the database's order", () => {
  const cards = [
    { id: "a", ...PUNE },
    { id: "b", ...NASHIK },
    { id: "c", ...BENGALURU },
    { id: "d", ...PUNE },
    { id: "e", ...BENGALURU },
  ];
  const groups = groupByLocality(PUNE, cards);

  assert.deepEqual(
    groups.map((g) => g.tier),
    ["city", "state", "elsewhere"],
  );
  // Order within a tier is the order it arrived in: re-sorting would throw away
  // the stable per-viewer daily ordering that stops the deck being a feed.
  assert.deepEqual(
    groups.flatMap((g) => g.cards.map((c) => c.id)),
    ["a", "d", "b", "c", "e"],
  );
  // Nothing is lost and nothing is duplicated.
  assert.equal(groups.reduce((n, g) => n + g.cards.length, 0), cards.length);
});

test("an empty tier gets no heading at all", () => {
  const groups = groupByLocality(PUNE, [{ id: "c", ...BENGALURU }]);
  assert.deepEqual(
    groups.map((g) => g.tier),
    ["elsewhere"],
  );
});

test("grouping nothing yields nothing rather than three empty headings", () => {
  assert.deepEqual(groupByLocality(PUNE, []), []);
});

// ---------------------------------------------------------------------------
// The copy
// ---------------------------------------------------------------------------

const LOCALES = join(process.cwd(), "packages/i18n/src/locales");

function discoveryBlock(locale: string): string {
  const text = readFileSync(join(LOCALES, `${locale}.ts`), "utf8");
  const start = text.indexOf("\n  discovery: {");
  assert.notEqual(start, -1, `${locale} has no discovery block`);
  return text.slice(start, text.indexOf("\n  },", start));
}

const localeFiles = readdirSync(LOCALES)
  .filter((f) => f.endsWith(".ts"))
  .map((f) => f.replace(/\.ts$/, ""));

const REACH_KEYS = [
  "reachLabel",
  "reachCity",
  "reachState",
  "reachCountry",
  "reachHelp",
  "reachPinnedByFilter",
  "groupInCity",
  "groupInState",
  "groupElsewhere",
  "widerThanCityNotice",
  "beyondOne",
  "beyondMany",
  "widenToState",
  "widenToCountry",
  "emptyNarrowTitle",
  "emptyNarrowBodyOne",
  "emptyNarrowBodyMany",
  "emptyNarrowBodyNone",
];

test("every language carries the whole reach vocabulary, non-empty", () => {
  assert.ok(localeFiles.length >= 6, `expected six languages, found ${localeFiles.length}`);

  for (const locale of localeFiles) {
    const block = discoveryBlock(locale);
    for (const key of REACH_KEYS) {
      const match = new RegExp(`${key}:\\s*\\n?\\s*"([^"]*)"`).exec(block);
      assert.ok(match, `${locale} is missing discovery.${key}`);
      assert.ok(match[1].trim().length > 0, `${locale}.${key} is empty`);
    }
  }
});

test("❗ the placeholders survive translation, exactly once each", () => {
  const expected: Record<string, string[]> = {
    groupInCity: ["{city}"],
    groupInState: ["{state}"],
    widerThanCityNotice: ["{city}"],
    widenToState: ["{state}"],
    emptyNarrowTitle: ["{place}"],
    beyondMany: ["{count}"],
    emptyNarrowBodyMany: ["{count}"],
  };

  for (const locale of localeFiles) {
    const block = discoveryBlock(locale);
    for (const [key, placeholders] of Object.entries(expected)) {
      const value = new RegExp(`${key}:\\s*\\n?\\s*"([^"]*)"`).exec(block)?.[1] ?? "";
      for (const placeholder of placeholders) {
        const found = value.split(placeholder).length - 1;
        assert.equal(found, 1, `${locale}.${key} has ${found}x ${placeholder}`);
      }
      // A stray placeholder renders as literal braces in front of a member.
      const stray = value.match(/\{(\w+)\}/g) ?? [];
      assert.equal(
        stray.length,
        placeholders.length,
        `${locale}.${key} carries ${stray.join(", ")}`,
      );
    }
  }
});

test("❗ the singular forms carry no count placeholder", () => {
  // "1 more person" is written out; interpolating a count into a sentence that
  // already says one is how "1 more 1 people" happens.
  for (const locale of localeFiles) {
    const block = discoveryBlock(locale);
    for (const key of ["beyondOne", "emptyNarrowBodyOne"]) {
      const value = new RegExp(`${key}:\\s*\\n?\\s*"([^"]*)"`).exec(block)?.[1] ?? "";
      assert.ok(!value.includes("{count}"), `${locale}.${key} interpolates a count`);
    }
  }
});

test("❗ no reach copy claims Eraya widened anything by itself", () => {
  /*
   * The product never widens a reach on its own, so no string may imply it did.
   * `widerThanCityNotice` is the one sentence about results from further away,
   * and it reports where the people ARE -- it does not say a setting changed.
   */
  const forbidden = [
    "automatically",
    "we widened",
    "we have widened",
    "expanded for you",
    "on your behalf",
  ];
  const english = discoveryBlock("en").toLowerCase();
  for (const phrase of forbidden) {
    assert.ok(!english.includes(phrase), `discovery copy says "${phrase}"`);
  }
});

test("neither reach is sold as the better one", () => {
  const english = discoveryBlock("en").toLowerCase();
  for (const phrase of ["recommended", "best results", "most matches"]) {
    assert.ok(!english.includes(phrase), `reach copy says "${phrase}"`);
  }
});
