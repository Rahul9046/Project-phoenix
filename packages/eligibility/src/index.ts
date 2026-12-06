/**
 * Who Eraya is for.
 *
 * One rule, in one place, because it is enforced in three: the website, the app
 * and the database. Three copies of "eighteen" drift, and the way you find out
 * they have drifted is somebody being told they are too young by one client and
 * accepted by another.
 *
 * Eraya is 18+ for everybody. There is no different age for men and women, and
 * no jurisdiction here gets a different number.
 */

/** The only age Eraya has a rule about. */
export const MINIMUM_AGE = 18;

/**
 * A floor on how old a birth date may claim to be.
 *
 * The database has a ceiling and no floor -- `profiles_date_of_birth_adult`
 * asks whether somebody is over 18 and says nothing about how far over. Without
 * this the picker accepted 1850 and the profile advertised an age nobody would
 * read as real.
 */
export const EARLIEST_BIRTH_DATE = "1930-01-01";

/**
 * A date as `yyyy-mm-dd`, from local calendar parts.
 *
 * Deliberately not `toISOString()`. That converts to UTC first, so east of
 * Greenwich a local midnight becomes the previous day -- in IST this moved the
 * boundary a day earlier and quietly turned away people whose eighteenth
 * birthday was that very day.
 */
export function toIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * The same date, `years` earlier, clamped to a day that exists.
 *
 * JavaScript rolls invalid dates forward: `new Date(2010, 1, 29)` is the first
 * of March, because 2010 had no twenty-ninth of February. Left alone that makes
 * the boundary a day too generous every leap year, admitting somebody born on
 * the first of March who is still seventeen.
 *
 * Postgres clamps instead -- `date '2028-02-29' - interval '18 years'` is the
 * twenty-eighth of February 2010 -- so clamping here is also what keeps the
 * clients and the constraint answering the same question.
 */
function yearsEarlier(date: Date, years: number): Date {
  const year = date.getFullYear() - years;
  const month = date.getMonth();
  const lastDayOfMonth = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(date.getDate(), lastDayOfMonth));
}

/**
 * The most recent date of birth that has already reached its eighteenth
 * birthday, as `yyyy-mm-dd`.
 *
 * Used for the picker's maximum and for the check on submit, so the control and
 * the validation cannot disagree about where the line is.
 */
export function latestEligibleBirthDate(today: Date = new Date()): string {
  return toIsoDate(yearsEarlier(today, MINIMUM_AGE));
}

/**
 * Whether a birth date belongs to somebody who has already turned 18.
 *
 * Note "already". Turning eighteen today counts; turning eighteen tomorrow does
 * not. This is a whole-date comparison and never `currentYear - birthYear`,
 * which calls a seventeen-year-old an adult for most of the year.
 *
 * `yyyy-mm-dd` strings compare correctly with `<=` because the format is
 * fixed-width and big-endian; no parsing is needed, and none is done.
 */
export function isOldEnough(
  dateOfBirth: string,
  today: Date = new Date(),
): boolean {
  return dateOfBirth <= latestEligibleBirthDate(today);
}

/** Whether a birth date is old enough and not implausibly old. */
export function isPlausibleBirthDate(
  dateOfBirth: string,
  today: Date = new Date(),
): boolean {
  return (
    dateOfBirth >= EARLIEST_BIRTH_DATE && isOldEnough(dateOfBirth, today)
  );
}

/* ---------------------------------------------------------------------------
 * Relationship eligibility
 * ---------------------------------------------------------------------------
 *
 * The second thing Eraya has a rule about, and the newer one.
 *
 * Eraya is for people whose marriage ended. From 2026-12 it also admits adults
 * who have never been married and who say, explicitly, that they are here to
 * meet somebody who is divorced, separated or widowed. Two never-married
 * members are never introduced to each other -- that is the line that keeps
 * this a product about beginning again rather than a general dating app with an
 * unusual sign-up form.
 *
 * ❗ THIS IS A MIRROR, NOT THE AUTHORITY. The authority is
 * `public.relationship_statuses_may_meet` in
 * `20261206100200_expanded_relationship_eligibility.sql`, which decides what is
 * actually returned to a client and cannot be reached around. This copy exists
 * so a screen can explain itself -- "you have not opted into this", "two people
 * who have never been married are not introduced" -- without a round trip, and
 * so the apps and the website say the same sentence.
 *
 * Two copies of one rule drift. The way this one is stopped from drifting is
 * `npm run eligibility:local`, which evaluates the SQL function over every
 * combination of arguments and grades THIS function's answers against it. If
 * they ever disagree the probe fails and names the pair.
 */

/**
 * The chapters Eraya knows about, as the database enum spells them.
 *
 * Written out rather than imported from a generated `Database` type: this
 * package is shared by the website, both mobile platforms and a Node probe, and
 * three of those do not have the generated types in scope.
 */
export type RelationshipChapter =
  | "divorced"
  | "separated"
  | "widowed"
  | "never_married";

/** The one chapter the rules below treat differently. */
export const NEVER_MARRIED = "never_married";

/**
 * One side of the question: a chapter, and what they said about meeting
 * never-married members.
 *
 * `openToNeverMarried` is three-state and the third state is the point.
 * `null` means nobody has asked them -- true of every member who joined before
 * the question existed -- and is treated as "no" here, exactly as the database
 * treats it. It is deliberately NOT narrowed to `boolean` with a default,
 * because a screen has to be able to tell "declined" from "never asked" in
 * order to decide whether to ask.
 */
export type EligibilitySide = {
  chapter: RelationshipChapter | null;
  openToNeverMarried: boolean | null;
};

/**
 * Whether two people may be introduced.
 *
 * Symmetric: `mayMeet(a, b) === mayMeet(b, a)` for every input, which the probe
 * checks over the whole table rather than trusting the reading. An asymmetric
 * visibility rule produces a product where one person can see somebody who
 * cannot see them back.
 *
 * ❗ READ THE BRANCHES IN ORDER. The first one is the whole of "preserve all
 * existing relationship eligibility": a pair in which neither side has never
 * been married answers true before anything else is consulted -- not because
 * the switch is off, not because a default happens to allow it, but
 * structurally. So no change to this rule, this flag or these defaults can
 * alter the eligibility of anybody who was already here.
 *
 * A `null` chapter takes that branch too. Null is "not answered yet", it is not
 * never-married, and a rule about never-married pairings must not become a new
 * reason to hide somebody who is visible today.
 */
export function chaptersMayMeet(
  a: EligibilitySide,
  b: EligibilitySide,
  expansionActive: boolean,
): boolean {
  if (a.chapter !== NEVER_MARRIED && b.chapter !== NEVER_MARRIED) return true;
  if (!expansionActive) return false;
  // Rule 5, above both openness branches so no preference can reach it.
  if (a.chapter === NEVER_MARRIED && b.chapter === NEVER_MARRIED) return false;
  // The never-married side chose this by joining; the other side has to opt in.
  if (a.chapter === NEVER_MARRIED) return b.openToNeverMarried === true;
  return a.openToNeverMarried === true;
}

/**
 * Whether this member may be offered the never-married chapter.
 *
 * ❗ TWO CONDITIONS, AND THE SECOND ONE IS A BACKWARD-COMPATIBILITY RULE rather
 * than a product preference.
 *
 * An Android build published before 0.1.8 reads its own profile row straight
 * from `profiles` -- not through a card producer -- and throws on a chapter it
 * does not recognise. Nothing on the server can make such a bundle render an
 * unknown value, so the value must never reach a profile whose owner already
 * has an installed app with history. "Has finished onboarding" is the closest
 * honest proxy, and `profiles_guard_expanded_eligibility` enforces it in
 * Postgres where no client can reach around it.
 *
 * It is also the right product rule on its own terms: Eraya's members are
 * divorced, separated or widowed, and "never married" is not something that
 * happens to somebody afterwards. It is an answer an applicant gives.
 *
 * `alreadyChosen` is what keeps a never-married member able to see and change
 * their own answer. Without it the picker would hide the value they are
 * currently in, which reads as the product having lost it.
 */
export function neverMarriedIsOffered(
  expansionActive: boolean,
  { onboardingCompleted = false, alreadyChosen = false } = {},
): boolean {
  if (!expansionActive) return false;
  if (alreadyChosen) return true;
  return !onboardingCompleted;
}

/**
 * Whether to show this member the "are you open to never-married members"
 * control at all.
 *
 * Hidden for a never-married member, because the answer cannot matter: two
 * never-married members are never introduced, so there is no population their
 * preference could add. Showing a toggle that changes nothing is worse than
 * showing none -- the member would reasonably believe they had widened their
 * reach.
 */
export function opennessIsOffered(
  chapter: RelationshipChapter | null,
  expansionActive: boolean,
): boolean {
  return expansionActive && chapter !== NEVER_MARRIED;
}

/**
 * Whether a never-married applicant has done what requirement 2 asks.
 *
 * The database refuses the status without the timestamp
 * (`profiles_never_married_acknowledged`), so this is the client-side half of a
 * rule that is enforced in Postgres -- it exists to keep the Continue button
 * honest, not to be the check.
 */
export function needsExpandedEligibilityAcknowledgement(
  chapter: RelationshipChapter | null,
  acknowledgedAt: string | null,
): boolean {
  return chapter === NEVER_MARRIED && acknowledgedAt === null;
}

/**
 * The capability name a client puts in `x-eraya-supports` to say it can render
 * a relationship status it does not recognise.
 *
 * ❗ A client that does not send this is never shown a never-married member in
 * discovery, and is handed `null` instead of the new value everywhere else.
 * Every installed Android build up to and including 0.1.7 is in that position,
 * because each of them compiles a closed `Record<RelationshipStatus, …>` label
 * map and `t(undefined)` throws while a card is rendering.
 *
 * So this string is load-bearing in a way a constant rarely is: misspell it in
 * a client and that client silently loses the feature; misspell it in the SQL
 * and every client does. It is asserted on both sides by
 * `npm run eligibility:local`.
 */
export const EXPANDED_STATUSES_CAPABILITY = "expanded-statuses";

/** The header both clients send it in. */
export const CAPABILITY_HEADER = "x-eraya-supports";
