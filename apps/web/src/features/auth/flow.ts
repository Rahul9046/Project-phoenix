import {
  stageAtLeast,
  type AuthSession,
  type AuthStage,
} from "@/features/auth/types";

/**
 * The order of the sign-up journey, and the rules that keep it from breaking
 * when someone uses the browser's back button or types a URL directly.
 */

export const authRoutes = {
  login: "/login",
  signup: "/signup",
  logout: "/logout",
  email: "/auth/email",
  phone: "/auth/phone",
  otp: "/auth/otp",
  basics: "/onboarding/basics",
  seeking: "/onboarding/seeking",
  city: "/onboarding/city",
  relationship: "/onboarding/relationship",
  religion: "/onboarding/religion",
  languages: "/onboarding/languages",
  story: "/onboarding/story",
  photo: "/onboarding/photo",
  complete: "/onboarding/complete",
} as const;

export type AuthRoute = (typeof authRoutes)[keyof typeof authRoutes];

/** The onboarding screens shown in the progress indicator. */
export const onboardingSteps = [
  { route: authRoutes.basics, label: "About you" },
  { route: authRoutes.seeking, label: "Who you'd like to meet" },
  { route: authRoutes.city, label: "City" },
  { route: authRoutes.relationship, label: "Chapter" },
  { route: authRoutes.religion, label: "Religion" },
  { route: authRoutes.languages, label: "Languages" },
  /*
   * The two optional questions, counted in the progress bar.
   *
   * It would be tempting to leave an optional step out of the count, and it
   * would be wrong: the indicator tells somebody how far through they are, and
   * a step that appears without having been counted makes the bar go backwards.
   * `photo` has always been in here for the same reason, and it has never been
   * required either.
   */
  { route: authRoutes.story, label: "In your own words" },
  { route: authRoutes.photo, label: "Photo" },
] as const;

export function onboardingStepIndex(route: string): number {
  return onboardingSteps.findIndex((step) => step.route === route);
}

/** Whether each onboarding screen has the answers it collects. */
function hasBasics(session: AuthSession): boolean {
  return Boolean(session.profile.firstName);
}

/*
 * An empty list, not a null check. The column is an array, and an empty one is
 * indistinguishable to the matcher from never having been asked -- so a member
 * who somehow got past this screen without choosing has not answered it.
 */
function hasSeeking(session: AuthSession): boolean {
  return session.profile.seeking.length > 0;
}

function hasCity(session: AuthSession): boolean {
  return Boolean(session.profile.city);
}

function hasRelationship(session: AuthSession): boolean {
  return Boolean(session.profile.relationshipStatus);
}

/*
 * Answered, which includes having answered "I would rather not say".
 *
 * A plain null check, and that is the whole point of storing the refusal as a
 * value rather than as an absence: null means the question has not been put to
 * them, which is true of every account made before it existed, and those
 * accounts must never be dragged back through onboarding on account of it.
 * `nextRoute` returns early for anybody already finished, which is what keeps
 * that promise.
 */
function hasReligion(session: AuthSession): boolean {
  return session.profile.religion !== null;
}

/*
 * Declining to answer is an answer. An empty list on its own only means the
 * question has not been reached -- the flag is what separates the two, exactly
 * as it does in the app's own routing.
 */
function hasLanguages(session: AuthSession): boolean {
  return session.profile.languages.length > 0 || session.profile.languagesUndisclosed;
}

/**
 * Where someone should be sent if they land on `route` without having earned
 * it yet. `null` means the route is theirs to see.
 *
 * The rule is "send them to the earliest thing they still need", never to a
 * dead end — no screen in this flow can reject a person outright.
 */
export function resolveRedirect(
  session: AuthSession,
  route: string,
): AuthRoute | null {
  // Signing out is always allowed, whoever you are.
  if (route === authRoutes.logout) return null;

  const isAuthenticated = stageAtLeast(session.stage, "authenticated");
  /*
   * Two different questions, and the phone screens ask the second one.
   *
   * `phoneStepBehindThem` is about the sequence: have they been offered this
   * yet. `session.phoneVerified` is about the number: has an SMS been answered
   * on it. Since verification became optional the two come apart for anybody
   * who declined, and each screen below needs whichever one it actually means.
   */
  const phoneStepBehindThem = stageAtLeast(session.stage, "phoneStepDone");

  // The two entry screens. Someone already part-way through should resume
  // rather than start again.
  if (route === authRoutes.login || route === authRoutes.signup) {
    return isAuthenticated ? nextRoute(session) : null;
  }

  if (route === authRoutes.email) {
    return isAuthenticated ? nextRoute(session) : null;
  }

  /*
   * The phone screens are gated on the number, not on the stage.
   *
   * This is what makes the account area's "Verify phone" work. A member who
   * skipped and finished onboarding is far past this point in the sequence, and
   * gating on the stage would bounce them forward the instant they arrived --
   * turning the entry point into a link that quietly does nothing. What should
   * turn them away is having already verified, and only that.
   */
  if (route === authRoutes.phone) {
    if (!isAuthenticated) return authRoutes.login;
    // Already verified — there is nothing here for them.
    return session.phoneVerified ? nextRoute(session) : null;
  }

  if (route === authRoutes.otp) {
    if (!isAuthenticated) return authRoutes.login;
    if (session.phoneVerified) return nextRoute(session);
    // No number entered yet, so there is nothing to confirm.
    return session.phone ? null : authRoutes.phone;
  }

  /*
   * Everything below is onboarding, and none of it needs a verified phone any
   * more. What it still needs is for the phone step to have been *reached* --
   * asked once, answered either way -- so that the offer is not skipped over by
   * someone typing a URL and then never made again.
   *
   * A member who verified but whose stage has somehow not caught up is let
   * through on the strength of the verification itself rather than being sent
   * back to a screen that has nothing left to ask them.
   */
  if (!isAuthenticated) return authRoutes.login;
  if (!phoneStepBehindThem && !session.phoneVerified) return authRoutes.phone;

  if (route === authRoutes.basics) return null;
  if (route === authRoutes.seeking) return hasBasics(session) ? null : authRoutes.basics;
  if (route === authRoutes.city) {
    if (!hasBasics(session)) return authRoutes.basics;
    return hasSeeking(session) ? null : authRoutes.seeking;
  }
  if (route === authRoutes.relationship) {
    if (!hasBasics(session)) return authRoutes.basics;
    if (!hasSeeking(session)) return authRoutes.seeking;
    return hasCity(session) ? null : authRoutes.city;
  }
  if (route === authRoutes.religion) {
    if (!hasBasics(session)) return authRoutes.basics;
    if (!hasSeeking(session)) return authRoutes.seeking;
    if (!hasCity(session)) return authRoutes.city;
    return hasRelationship(session) ? null : authRoutes.relationship;
  }
  if (route === authRoutes.languages) {
    if (!hasBasics(session)) return authRoutes.basics;
    if (!hasSeeking(session)) return authRoutes.seeking;
    if (!hasCity(session)) return authRoutes.city;
    if (!hasRelationship(session)) return authRoutes.relationship;
    return hasReligion(session) ? null : authRoutes.religion;
  }
  /*
   * The photo step, and the screen after it.
   *
   * Both need every question answered and neither needs the stage to say so,
   * because the stage is written on arrival at `complete` -- gating `complete`
   * on `onboardingCompleted` would mean bouncing away from the screen that sets
   * it, forever.
   */
  if (
    route === authRoutes.story ||
    route === authRoutes.photo ||
    route === authRoutes.complete
  ) {
    /*
     * Somebody who has already finished is not unfinished, whatever a column
     * says.
     *
     * The checks below ask whether each question has an answer, which is the
     * right question for a member still being onboarded and the wrong one for a
     * member who finished before a question existed. Religion is the live
     * example: every account made before 2026-09-22 has `religion` null and
     * `onboarding_stage` `onboarding_completed`, and without this line signing
     * in sent all of them here and then back to the religion screen -- a
     * question they were never asked, in the middle of a journey they completed
     * months ago, with no way past it but to answer.
     *
     * Null means "never asked", which is exactly true of them, and the right
     * thing to do about it is nothing. They can set it whenever they like from
     * the account area. `nextRoute` already returns early for the same reason;
     * this is the half that was missing, and it is the guard the app has
     * carried since the question shipped -- see `nextRouteFor` in
     * `apps/mobile/src/features/auth/routing.ts`.
     */
    if (session.stage === "onboardingCompleted") return null;

    if (!hasBasics(session)) return authRoutes.basics;
    if (!hasSeeking(session)) return authRoutes.seeking;
    if (!hasCity(session)) return authRoutes.city;
    if (!hasRelationship(session)) return authRoutes.relationship;
    if (!hasReligion(session)) return authRoutes.religion;
    return hasLanguages(session) ? null : authRoutes.languages;
  }

  return null;
}

/** The next screen this person should see, given how far they have come. */
export function nextRoute(session: AuthSession): AuthRoute {
  if (!stageAtLeast(session.stage, "authenticated")) return authRoutes.login;
  // The offer, once. Declining it moves the stage on exactly as accepting does.
  if (
    !stageAtLeast(session.stage, "phoneStepDone") &&
    !session.phoneVerified
  ) {
    return authRoutes.phone;
  }
  if (session.stage === "onboardingCompleted") return authRoutes.complete;
  if (!hasBasics(session)) return authRoutes.basics;
  if (!hasSeeking(session)) return authRoutes.seeking;
  if (!hasCity(session)) return authRoutes.city;
  if (!hasRelationship(session)) return authRoutes.relationship;
  if (!hasReligion(session)) return authRoutes.religion;
  if (!hasLanguages(session)) return authRoutes.languages;

  /*
   * The story and photo steps are deliberately absent from here.
   *
   * Every other step is derived from what is missing, which works because each
   * one is required. These two are not: a profile with no photograph and
   * nothing written is complete, so "has written nothing" can never mean
   * "unfinished" -- deciding otherwise would be an onboarding that nobody
   * declining either could ever leave, and 94 of the 102 members already here
   * would be dragged back into it on their next sign-in.
   *
   * They are reached by the languages step navigating to the story, the story
   * navigating to the photo, and the photo handing back here. Somebody who
   * closes the tab on either one and returns lands past both, which is the
   * right outcome for an optional question that has already been asked. The app
   * routes it the same way.
   */
  return authRoutes.complete;
}

/** Used by the mocked provider callbacks to advance the stage sensibly. */
export function advanceStage(
  current: AuthStage,
  target: AuthStage,
): AuthStage {
  return stageAtLeast(current, target) ? current : target;
}
