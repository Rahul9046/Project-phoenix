/**
 * How far Eraya looks, as one rule both clients and the database agree on.
 *
 * Two things live here, and they are here rather than in either app because
 * both apps have to answer them identically. A card labelled "In Pune" on the
 * website and "Further away" on Android is not a cosmetic inconsistency: it is
 * the product disagreeing with itself about where somebody lives.
 *
 * ---------------------------------------------------------------------------
 * Why this is measured rather than designed
 * ---------------------------------------------------------------------------
 * Read against production on 2026-12-05, over the 95 onboarded members:
 *
 *     73 of 95  (77%)  have ZERO eligible profiles in their own city
 *     89 of 95  (94%)  have fewer than three
 *     56 of 95  (59%)  have nobody at all in their own state
 *      0 of 95          have zero eligible anywhere
 *
 * So discovery has to be nationwide by default or it is empty for three
 * members in four, and the honest thing is not to narrow it but to say where
 * people are and let somebody narrow it themselves.
 */

/** How far a member wants to be introduced. Mirrors `public.discovery_reach`. */
export type DiscoveryReach = "city" | "state" | "country";

/** Widest first, which is the order the options are offered in. */
export const DISCOVERY_REACHES: readonly DiscoveryReach[] = [
  "country",
  "state",
  "city",
] as const;

/**
 * The reach a member has until they choose otherwise.
 *
 * `country` because it is the behaviour the product already had -- the column
 * defaults to it, so applying the migration changed what nobody sees. This
 * constant exists so a client that cannot yet read the column (the window
 * between the web deploying and the migration being applied) renders the same
 * answer the database would give.
 */
export const DEFAULT_DISCOVERY_REACH: DiscoveryReach = "country";

export function isDiscoveryReach(value: unknown): value is DiscoveryReach {
  return value === "city" || value === "state" || value === "country";
}

/**
 * Where a member is, relative to the person reading the card.
 *
 * `city` -- their own city. `state` -- their own state, a different city.
 * `elsewhere` -- further away than that, which is also where somebody whose
 * location Eraya cannot place ends up.
 */
export type LocalityTier = "city" | "state" | "elsewhere";

/** The two fields a locality is decided from, on either side. */
export type Locality = {
  /** City name, or the free-text city a member typed. */
  city: string | null | undefined;
  /** State, which is null exactly when the city is free text. */
  state: string | null | undefined;
};

/**
 * Which tier a card belongs to, for the member reading it.
 *
 * ❗ THIS MIRRORS SQL AND MUST KEEP MIRRORING IT. `discovery_candidates`
 * computes the tier as:
 *
 *     0  my_city_id is not null and p.city_id = my_city_id
 *     1  my_state   is not null and c.state   = my_state
 *     2  otherwise
 *
 * A card does not carry `city_id`, so the pair (city, state) stands in for it.
 * That substitution is sound because of two invariants checked against
 * production and the local stack on 2026-12-05: every active city has a
 * non-null `state`, and `(name, state)` is unique among active cities. If
 * either ever stops being true, this function starts disagreeing with the
 * database and `npm run reach:local` is what will say so -- it imports this
 * function and grades it against the rows the database actually returned.
 *
 * ❗ THE FREE-TEXT CASE IS THE ONE THAT CATCHES PEOPLE, and it was caught here
 * by the probe rather than by review. A member who typed their city instead of
 * picking one has `city_id = null`, so `cities.state` is null and the database
 * puts them in tier 2 -- furthest away -- even when the text they typed is
 * "Pune" and the reader is in Pune. A client comparing city NAMES would label
 * that card "In Pune" while reach `city` filtered them out, so the label would
 * contradict the filter on the same screen. Hence: no state, no locality.
 *
 * The same applies to the reader. A member who typed their own city has no
 * state of their own, so nothing can be local to them and everything is
 * `elsewhere` -- which is exactly what the database does, and is why reach
 * `city` shows such a member nobody at all.
 */
export function localityTier(viewer: Locality, card: Locality): LocalityTier {
  // The reader cannot be placed, so nothing can be near them.
  if (!viewer.state) return "elsewhere";
  // The card cannot be placed. Tier 2 in SQL, whatever the typed name says.
  if (!card.state) return "elsewhere";
  if (card.state !== viewer.state) return "elsewhere";
  if (card.city && viewer.city && card.city === viewer.city) return "city";
  return "state";
}

/** Does this reach include this tier? Mirrors the one `case` in SQL. */
export function reachIncludes(reach: DiscoveryReach, tier: LocalityTier): boolean {
  if (reach === "city") return tier === "city";
  if (reach === "state") return tier === "city" || tier === "state";
  return true;
}

/** How many eligible members lie in each tier. Mirrors `discovery_availability`. */
export type DiscoveryAvailability = {
  inCity: number;
  inState: number;
  elsewhere: number;
};

export const NO_AVAILABILITY: DiscoveryAvailability = {
  inCity: 0,
  inState: 0,
  elsewhere: 0,
};

/**
 * How many people the member is not currently being shown because of their own
 * reach -- which is the number worth putting in front of them, and the only
 * one that makes widening a real offer rather than a guess.
 *
 * Zero at reach `country`: there is nothing beyond everywhere.
 */
export function beyondReach(
  reach: DiscoveryReach,
  availability: DiscoveryAvailability,
): number {
  if (reach === "city") return availability.inState + availability.elsewhere;
  if (reach === "state") return availability.elsewhere;
  return 0;
}

/**
 * The next wider reach, or null at the widest.
 *
 * Only ever offered to a member as something to press. Nothing in either client
 * calls this to change a reach on somebody's behalf, and that is the whole of
 * the "never silently widen" requirement on the client side -- the database
 * enforces its half by never widening either.
 */
export function widerReach(reach: DiscoveryReach): DiscoveryReach | null {
  if (reach === "city") return "state";
  if (reach === "state") return "country";
  return null;
}

/**
 * Group a list of cards into the three tiers, keeping the order within each.
 *
 * The database already returns nearest first, so this is a partition and never
 * a sort: re-sorting would throw away the stable per-viewer daily ordering that
 * stops the deck being a slot machine.
 */
export function groupByLocality<T extends Locality>(
  viewer: Locality,
  cards: readonly T[],
): { tier: LocalityTier; cards: T[] }[] {
  const buckets: Record<LocalityTier, T[]> = { city: [], state: [], elsewhere: [] };
  for (const card of cards) buckets[localityTier(viewer, card)].push(card);

  return (["city", "state", "elsewhere"] as const)
    .map((tier) => ({ tier, cards: buckets[tier] }))
    .filter((group) => group.cards.length > 0);
}
