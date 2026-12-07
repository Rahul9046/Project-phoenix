/**
 * What is left to add to a profile, as one calculation both clients agree on.
 *
 * It lives here rather than in either app because the two were measuring
 * different things and both were measuring the wrong one. The website counted
 * name, age, city, chapter and languages -- every item of which onboarding
 * requires, so the score read 5 of 5 for all 102 onboarded members and the
 * section below it said "Nothing left to add" to people whose profiles were
 * empty. The app showed its nudge card to everybody, unconditionally, including
 * to the member who had just filled in every field it was asking for.
 *
 * ---------------------------------------------------------------------------
 * What it counts, and why only three things
 * ---------------------------------------------------------------------------
 * Read against production on 2026-12-06, over the 102 onboarded members:
 *
 *     religion              102 / 102
 *     languages declared    102 / 102
 *     city                  100 / 102  (the other two typed a city we could
 *                                       not place, which is still an answer)
 *     a visible photograph   34 / 102
 *     `about`                 8 / 102
 *     `looking_for`           7 / 102
 *
 * Everything onboarding insists on is at 100%. Everything optional is close to
 * zero. So a completeness score is only worth showing if it is made of the
 * optional things -- the three a member can still do something about -- and
 * including the mandatory ones would do nothing but dilute it towards a number
 * that is always nearly full.
 *
 * ❗ This is deliberately NOT the score out of four in
 * `artifacts/ERAYA-ENGAGEMENT-AND-CONVERSION-ANALYSIS.md`. That one counted
 * city as a fourth item, which is why 92 members scored exactly 1: the city
 * every one of them was required to give. The product's score is out of three
 * and counts only what is still open to them, which is the question a member
 * reading it is actually asking.
 *
 * ---------------------------------------------------------------------------
 * Two rules it must not break
 * ---------------------------------------------------------------------------
 * ❗ **A restricted photograph is complete.** `photo_visibility` is not an
 * input here and must never become one. A member who has chosen
 * `connections_only` has made a decision about who sees their face, and marking
 * their profile incomplete for it would be the product disagreeing with a
 * privacy setting it offered them -- a nudge to undo a considered choice,
 * dressed up as a missing answer. The same reasoning has kept the phone off
 * every completeness list since verification became optional: a choice is not
 * an omission.
 *
 * ❗ **A photograph awaiting review is not a missing photograph.** 11 of the 54
 * member photographs in production are `pending`, and 9 members have nothing
 * else -- they uploaded a picture and nobody can see it. Asking those 9 for a
 * photograph would be the product losing track of what it was given. So a
 * pending photograph scores as not-yet-visible, which is the truth, but it
 * leaves `missing` and arrives in `awaiting` instead, where the interface can
 * say "we are looking at it" rather than "add one".
 */

/** The three things a member can still add. Ordered as they are presented. */
export type CompletenessItem = "about" | "lookingFor" | "photo";

export const COMPLETENESS_ITEMS: readonly CompletenessItem[] = [
  "about",
  "lookingFor",
  "photo",
] as const;

/**
 * Mirrors `public.photo_moderation_state`.
 *
 * Declared rather than imported: this package is shared by two apps with two
 * generated type files, and depending on either would make the other one wrong.
 * `grandfathered` is the state the 43 photographs that predate moderation sit
 * in, and it is visible exactly as `approved` is.
 */
export type PhotoModerationState =
  | "pending"
  | "approved"
  | "rejected"
  | "grandfathered";

/** Whether a photograph in this state can be seen by anybody but its owner. */
export function photoIsVisible(state: PhotoModerationState): boolean {
  return state === "approved" || state === "grandfathered";
}

export type CompletenessInput = {
  /** `profiles.about`. */
  about: string | null | undefined;
  /** `profiles.looking_for`. */
  lookingFor: string | null | undefined;
  /**
   * The states of this member's own photographs, in any order.
   *
   * ❗ Read from `my_photos()` or from an owner's own select, never from
   * `member_photos` -- that view hides a pending photograph from everybody but
   * a moderator, so a client reading it would see an empty list for exactly the
   * 9 members this calculation exists to be careful about.
   */
  photos: readonly PhotoModerationState[];
};

export type Completeness = {
  /** How many of the three are done. */
  done: number;
  /** Always `COMPLETENESS_ITEMS.length`. Named so callers need not assume. */
  total: number;
  /** What is still open to them, in presentation order. */
  missing: readonly CompletenessItem[];
  /**
   * What they have already done that is waiting on Eraya rather than on them.
   *
   * Only ever `["photo"]` today. It is a list because the shape should not have
   * to change the first time something else is reviewed.
   */
  awaiting: readonly CompletenessItem[];
};

/** Blank, whitespace and null are the same answer: nothing written. */
function written(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

export function profileCompleteness(input: CompletenessInput): Completeness {
  const hasVisiblePhoto = input.photos.some(photoIsVisible);
  const hasPendingPhoto = input.photos.some((state) => state === "pending");

  const state: Record<CompletenessItem, "done" | "awaiting" | "missing"> = {
    about: written(input.about) ? "done" : "missing",
    lookingFor: written(input.lookingFor) ? "done" : "missing",
    /*
     * A rejected photograph is `missing` and says so by omission.
     *
     * It is not reported as awaiting, because nothing is: the review happened
     * and the answer was no. The refusal and its reason are shown on the photos
     * screen by `photoStatusKey`, which is where a member can act on it -- a
     * completeness prompt is the wrong place to deliver that news.
     */
    photo: hasVisiblePhoto ? "done" : hasPendingPhoto ? "awaiting" : "missing",
  };

  return {
    done: COMPLETENESS_ITEMS.filter((item) => state[item] === "done").length,
    total: COMPLETENESS_ITEMS.length,
    missing: COMPLETENESS_ITEMS.filter((item) => state[item] === "missing"),
    awaiting: COMPLETENESS_ITEMS.filter((item) => state[item] === "awaiting"),
  };
}

/**
 * Whether there is anything worth putting a prompt on screen for.
 *
 * `missing` rather than `done < total`: a member whose only outstanding item is
 * a photograph under review has nothing to be asked for, and asking anyway is
 * the failure this whole module exists to avoid.
 */
export function hasSomethingToAdd(completeness: Completeness): boolean {
  return completeness.missing.length > 0;
}

/**
 * The translation keys for one item, so neither client writes its own labels.
 *
 * Strings rather than a `TranslationKey` import, for the same reason the
 * moderation states are declared here: the two apps resolve `@eraya/i18n`
 * differently and this package must not depend on either resolution. Both
 * clients narrow these at the call site, which keeps a typo a build error.
 */
export const COMPLETENESS_KEYS: Record<
  CompletenessItem,
  { label: string; prompt: string }
> = {
  about: {
    label: "completeness.about.label",
    prompt: "completeness.about.prompt",
  },
  lookingFor: {
    label: "completeness.lookingFor.label",
    prompt: "completeness.lookingFor.prompt",
  },
  photo: {
    label: "completeness.photo.label",
    prompt: "completeness.photo.prompt",
  },
} as const;
