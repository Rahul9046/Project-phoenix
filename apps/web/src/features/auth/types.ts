import type { Database } from "@/lib/supabase/database.types";

/**
 * The shape of Eraya's account state.
 *
 * Nothing here is specific to the mocked implementation. When a real identity
 * provider and database arrive, these types stay and only
 * `mock-auth-provider.ts` is replaced.
 */

/** Identity providers Eraya offers. Instagram is deliberately not one. */
export type SocialProviderId = "google" | "apple" | "facebook";

export type AuthProviderId = SocialProviderId | "email";

/**
 * The five states the application needs to distinguish. They are ordered — a
 * later stage implies every earlier one has been reached.
 *
 * `phoneStepDone` is a position in the questions and not a claim about anybody.
 * It means the phone step is behind them: they were offered verification and
 * answered, either by verifying or by declining. Whether a number was actually
 * checked is `AuthSession.phoneVerified`, which is read from the profile and is
 * the only thing that may put a mark on a profile.
 *
 * The two were the same thing while the step was compulsory. Keeping the names
 * apart is what stops a skipped step from being read as a verified number the
 * next time somebody reaches for the stage.
 */
export type AuthStage =
  | "unauthenticated"
  | "authenticated"
  | "phoneStepDone"
  | "onboardingStarted"
  | "onboardingCompleted";

export const AUTH_STAGE_ORDER: readonly AuthStage[] = [
  "unauthenticated",
  "authenticated",
  "phoneStepDone",
  "onboardingStarted",
  "onboardingCompleted",
];

/** True when `stage` is at least `required`. */
export function stageAtLeast(stage: AuthStage, required: AuthStage): boolean {
  return (
    AUTH_STAGE_ORDER.indexOf(stage) >= AUTH_STAGE_ORDER.indexOf(required)
  );
}

/**
 * The life chapters Eraya is built around. "Single" is intentionally absent —
 * this is not a general-purpose dating product.
 *
 * Taken from the generated database types rather than restated, for exactly the
 * reason the note on `Gender` below gives. It was a hand-written union of three
 * strings until `never_married` was added to the enum, at which point a
 * restated type would have compiled perfectly while being wrong about the
 * database — and the failure would have surfaced as a chapter chip that never
 * rendered rather than as a type error.
 *
 * `never_married` is not "single". It is an adult who has never been married
 * and who has confirmed they are here to meet somebody who is divorced,
 * separated or widowed; two of them are never introduced to each other. The
 * rule is `@eraya/eligibility`'s `chaptersMayMeet`, and the authority is
 * `public.relationship_statuses_may_meet` in Postgres.
 */
export type RelationshipStatus =
  Database["public"]["Enums"]["relationship_status"];

/**
 * Taken from the generated database types rather than restated here.
 *
 * Restating it is what caused the bug this replaced: the screen offered
 * "non-binary" while the enum held "non_binary", and a cast in the save action
 * hid the difference from the compiler. Anything that must equal a database enum
 * should be derived from it.
 */
export type Gender = Database["public"]["Enums"]["gender"];

/**
 * Taken from the database, for the same reason `Gender` is.
 *
 * Includes `prefer_not_to_say`, which is a choice a member makes rather than
 * the absence of one -- that is `null`, and it is what every account created
 * before this question existed still holds.
 */
export type Religion = Database["public"]["Enums"]["religion"];

export type AuthUser = {
  id: string;
  provider: AuthProviderId;
  email: string | null;
  displayName: string | null;
  createdAt: string;
};

export type PhoneNumber = {
  /** Dialling code including the plus, e.g. "+91". */
  countryCode: string;
  /** Digits only, no spaces. */
  nationalNumber: string;
};

export type OnboardingProfile = {
  firstName: string | null;
  dateOfBirth: string | null;
  gender: string | null;
  /**
   * Who this member would like to meet. Empty means "not answered", which
   * `genders_are_compatible` treats as no constraint -- so leaving it unset is
   * not a neutral default, it opts the member into being shown to everyone.
   */
  seeking: Gender[];
  city: string | null;
  /** Free text, only set when `city` is the "Another city" option. */
  otherCity: string | null;
  relationshipStatus: RelationshipStatus | null;
  /**
   * What they said, including having said they would rather not.
   *
   * Null means the question has not been answered -- true of every member who
   * joined before it was asked, and the reason onboarding can tell "not yet"
   * from "declined". What another member may see is decided in SQL, not here.
   */
  religion: Religion | null;
  languages: string[];
  /**
   * "I would rather not say" is an answer, and an empty list is not. Without
   * this flag the two are identical on the client, so the flow cannot tell a
   * member who declined from one who has not reached the question yet.
   */
  languagesUndisclosed: boolean;
  /**
   * What the member wrote about themselves, and what they are hoping for.
   *
   * Both optional and both nullable, and null here means "has written
   * nothing" -- there is no declined state to distinguish, because nobody is
   * asked to decline: the story step can be skipped and a profile with
   * neither is complete.
   *
   * On the client so the step can be revisited without losing what is already
   * there, and so `StoryScreen` seeds its boxes from the member's own words
   * rather than from blank.
   */
  about: string | null;
  lookingFor: string | null;
};

export type AuthSession = {
  stage: AuthStage;
  user: AuthUser | null;
  /**
   * The number awaiting verification. Client-only and transient — it is not a
   * stored column. See `lib/auth/pending-phone.ts`.
   */
  phone: PhoneNumber | null;
  /**
   * Whether an SMS was actually answered on this member's number.
   *
   * Read from `phone_verified_at` *and* `phone_verified_via`, because only the
   * second separates a real message from the pre-launch stand-in. Deliberately
   * not derived from `stage`: a member who declined the step has passed it
   * without anything being checked, and the day those two are conflated is the
   * day somebody who skipped is shown a verified mark.
   */
  phoneVerified: boolean;
  profile: OnboardingProfile;
};

export const emptyProfile: OnboardingProfile = {
  firstName: null,
  dateOfBirth: null,
  gender: null,
  seeking: [],
  city: null,
  otherCity: null,
  relationshipStatus: null,
  religion: null,
  languages: [],
  languagesUndisclosed: false,
  about: null,
  lookingFor: null,
};

export const anonymousSession: AuthSession = {
  stage: "unauthenticated",
  user: null,
  phone: null,
  phoneVerified: false,
  profile: emptyProfile,
};

/**
 * Failures the UI knows how to render. The mock never raises these, but every
 * call site handles them so a real provider can start throwing them without a
 * single component changing.
 */
export type AuthErrorKind =
  | "network"
  | "invalid_code"
  | "rate_limited"
  /** The provider exists in the UI but is not configured in Supabase yet. */
  | "provider_unavailable"
  | "generic";

export class AuthError extends Error {
  readonly kind: AuthErrorKind;
  /**
   * How long the *server* says to wait, when it says so.
   *
   * Only a cooldown carries one. It exists so a countdown on screen can be
   * corrected by the authority rather than guessing: the client's own timer is
   * a courtesy, and when the two disagree this is the one that is true.
   */
  readonly retryAfterSeconds?: number;

  constructor(
    kind: AuthErrorKind,
    message: string,
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "AuthError";
    this.kind = kind;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/**
 * The seam between Eraya's UI and whoever actually verifies identity.
 *
 * Real OAuth *navigates away* rather than returning a user, and email sign-in
 * sends a link rather than completing inline, so neither resolves with an
 * `AuthUser`. The session arrives afterwards, from the server, via the auth
 * callback — which is why nothing here returns one.
 */
export interface AuthClient {
  /** Redirects to the provider. Resolves only if the redirect fails. */
  signInWithSocial(provider: SocialProviderId): Promise<void>;
  /** Sends a six-digit code. The person comes back to this tab with it. */
  signInWithEmail(email: string): Promise<void>;
  /** Checks that code and, on success, establishes the session. */
  verifyEmailCode(email: string, code: string): Promise<void>;
  /**
   * `resend` picks the provider call, not a different rule. MSG91's widget
   * distinguishes the first send from a retry; every limit that governs either
   * is enforced server-side before the widget is opened at all.
   */
  sendVerificationCode(
    phone: PhoneNumber,
    options?: { resend?: boolean },
  ): Promise<void>;
  verifyCode(phone: PhoneNumber, code: string): Promise<void>;
  signOut(): Promise<void>;
}

/** Maps the database enum onto the stage names the UI has always used. */
export function stageFromDatabase(
  value: string | null | undefined,
): AuthStage {
  switch (value) {
    case "onboarding_completed":
      return "onboardingCompleted";
    case "onboarding_started":
      return "onboardingStarted";
    // The database value is unchanged: it has always recorded the step rather
    // than the check. Only the name on this side says so now.
    case "phone_verified":
      return "phoneStepDone";
    case "authenticated":
      return "authenticated";
    default:
      return "unauthenticated";
  }
}

/** The inverse, for writing back. */
export function stageToDatabase(
  stage: Exclude<AuthStage, "unauthenticated">,
):
  | "authenticated"
  | "phone_verified"
  | "onboarding_started"
  | "onboarding_completed" {
  switch (stage) {
    case "authenticated":
      return "authenticated";
    case "phoneStepDone":
      return "phone_verified";
    case "onboardingStarted":
      return "onboarding_started";
    case "onboardingCompleted":
      return "onboarding_completed";
  }
}

export function formatPhone(phone: PhoneNumber): string {
  const digits = phone.nationalNumber;
  if (digits.length === 10) {
    return `${phone.countryCode} ${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  return `${phone.countryCode} ${digits}`;
}

/** Masks all but the last two digits, for the "we sent a code to…" line. */
export function maskPhone(phone: PhoneNumber): string {
  const digits = phone.nationalNumber;
  if (digits.length < 3) return formatPhone(phone);
  const visible = digits.slice(-2);
  const hidden = "•".repeat(Math.max(digits.length - 2, 0));
  const masked = `${hidden}${visible}`;
  if (masked.length === 10) {
    return `${phone.countryCode} ${masked.slice(0, 5)} ${masked.slice(5)}`;
  }
  return `${phone.countryCode} ${masked}`;
}
