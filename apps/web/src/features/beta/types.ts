import type { TranslationKey } from "@eraya/i18n";

/**
 * The shapes the beta portal reads, and the two closed lists it renders.
 *
 * `beta_my_status` and `beta_participant_state` return `jsonb` rather than a
 * typed row, which is deliberate in SQL -- the dashboard needs one round trip
 * on a Worker with a 10 ms CPU budget, and a function per panel would be five.
 * The cost of that choice is paid here: these types are a hand-written
 * description of a shape the database does not enforce, so every read goes
 * through the narrowing helpers below rather than through a cast.
 *
 * `asNumber` and friends are not defensive noise. A field that arrives as a
 * string because somebody changed a `::integer` to a `::text` in SQL would,
 * under a cast, render as a progress bar with `NaN` segments; through these it
 * renders as zero and the page still works.
 */

export const FEEDBACK_CATEGORIES = [
  "install_login",
  "onboarding",
  "profile",
  "discovery",
  "photo_privacy",
  "messaging",
  "notifications",
  "safety_reporting",
  "performance",
  "other",
] as const;

export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

/**
 * The label for each category, as a key rather than a sentence.
 *
 * ❗ A closed map indexed by a database value, which is exactly the shape that
 * crashed every installed Android build when the relationship enum gained a
 * value. It is safe here for a reason worth writing down rather than assuming:
 * this map is only ever indexed by a value the same deploy put in the form, the
 * categories are a `check` constraint rather than an enum, and no mobile client
 * reads any of it. `categoryKey` still falls back, because the cheap habit is
 * the one that does not have to be re-reasoned about next time.
 */
const CATEGORY_KEYS: Record<FeedbackCategory, TranslationKey> = {
  install_login: "beta.categoryInstallLogin",
  onboarding: "beta.categoryOnboarding",
  profile: "beta.categoryProfile",
  discovery: "beta.categoryDiscovery",
  photo_privacy: "beta.categoryPhotoPrivacy",
  messaging: "beta.categoryMessaging",
  notifications: "beta.categoryNotifications",
  safety_reporting: "beta.categorySafetyReporting",
  performance: "beta.categoryPerformance",
  other: "beta.categoryOther",
};

export function categoryKey(value: string): TranslationKey {
  return CATEGORY_KEYS[value as FeedbackCategory] ?? "beta.categoryOther";
}

export const FEEDBACK_SEVERITIES = [
  "blocker",
  "major",
  "minor",
  "cosmetic",
] as const;

export type FeedbackSeverity = (typeof FEEDBACK_SEVERITIES)[number];

const SEVERITY_KEYS: Record<FeedbackSeverity, TranslationKey> = {
  blocker: "beta.severityBlocker",
  major: "beta.severityMajor",
  minor: "beta.severityMinor",
  cosmetic: "beta.severityCosmetic",
};

export function severityKey(value: string | null): TranslationKey | null {
  if (!value) return null;
  return SEVERITY_KEYS[value as FeedbackSeverity] ?? null;
}

/** draft is never rendered: the public read returns no rows for one. */
export type CampaignPhase = "draft" | "upcoming" | "open" | "paused" | "closed";

/**
 * How testers reach Google Play's tester list.
 *
 * `email_list` is the original behaviour and the column default, so every
 * campaign written before December 2026 reads back as one: an administrator
 * exports a CSV and pastes addresses into the Console. `google_group` is
 * self-service -- the Console reads a Google Group and participants join it
 * themselves, so no invitation step exists at all.
 *
 * ❗ Narrowed by `asEnrolmentMode`, which falls back to `email_list`. That is
 * the safe direction: the manual journey tells somebody to wait for a person,
 * which is merely slow, whereas defaulting to the group journey would show a
 * "Join the group" step with no group behind it.
 */
export const ENROLMENT_MODES = ["email_list", "google_group"] as const;

export type EnrolmentMode = (typeof ENROLMENT_MODES)[number];

export function asEnrolmentMode(value: unknown): EnrolmentMode {
  return ENROLMENT_MODES.includes(value as EnrolmentMode)
    ? (value as EnrolmentMode)
    : "email_list";
}

export type PublicCampaign = {
  id: string;
  slug: string;
  name: string;
  description: string;
  phase: CampaignPhase;
  registrationOpensAt: string;
  registrationClosesAt: string;
  testingStartDeadline: string;
  finalFeedbackDeadline: string;
  minTestingDays: number;
  minInterimFeedbackDays: number;
  finalFeedbackRequired: boolean;
  rewardMonths: number;
  participantLimit: number | null;
  /** Null when there is no limit, which is the normal case. */
  spacesLeft: number | null;
  termsVersion: string;
  /** Which journey the recruiting page should describe. Never the group URL. */
  enrolmentMode: EnrolmentMode;
};

/**
 * How a registration came about.
 *
 * `accountOrigin` is derived in SQL from one snapshot timestamp and the
 * campaign's opening date — see `beta_participant_state` for the three rules.
 * It describes the registration and is never written back to the profile.
 */
export type ParticipantRecruitment = {
  source: string;
  accountCreatedAt: string | null;
  accountOrigin:
    | "existing"
    | "joined_to_register"
    | "joined_during_campaign"
    | "unknown";
  priorAccount: boolean;
};

/**
 * Days the app was opened inside the testing window, split by platform.
 *
 * ❗ `days` is distinct calendar days across every platform, not the sum of
 * the per-platform counts: one Tuesday with both the app and the website open
 * is one day of testing. And all of it is zero until a testing start date
 * exists, because activity from before somebody joined the programme is not
 * participation in it.
 */
export type ObservedActivity = {
  days: number;
  androidDays: number;
  webDays: number;
  iosDays: number;
  /** Sessions whose client sent no recognised platform. Counted, not guessed. */
  unattributedDays: number;
  lastSeenAt: string | null;
  windowFrom: string | null;
  windowTo: string | null;
};

export type ParticipantState = {
  participantId: string;
  registeredAt: string;
  playEmail: string;
  withdrawnAt: string | null;
  withdrawnSource: "participant" | "administrator" | null;
  terms: {
    minTestingDays: number;
    minInterimDays: number;
    finalFeedbackRequired: boolean;
    rewardMonths: number;
    finalDeadline: string;
  };
  recruitment: ParticipantRecruitment;
  /** Which journey this participant is on, read from their campaign. */
  enrolmentMode: EnrolmentMode;
  /**
   * What the participant told us. Their word, kept as their word.
   *
   * ❗ `groupJoinedAt` is NOT verified and cannot be. There is no Google
   * Groups API here, and the Play Console reports only how many testers are
   * opted in -- never which. It sits beside the other two self-reports
   * precisely so nothing is tempted to file it under `administrator`.
   */
  selfReported: {
    groupJoinedAt: string | null;
    enrolledAt: string | null;
    installedAt: string | null;
  };
  /**
   * What a moderator did, and what they reviewed.
   *
   * `invitedAt` is an act — this address was added to Google's tester list —
   * and is no evidence that anybody opted in. `evidenceReviewedAt` is a
   * judgement about something the PARTICIPANT supplied. Neither is a Play
   * Console reading: the Console reports an aggregate opted-in count and no
   * per-tester status at all.
   */
  administrator: { invitedAt: string | null; evidenceReviewedAt: string | null };
  /** What Eraya observed. Evidence of use, never of Play opt-in. */
  observed: ObservedActivity;
  testing: {
    startedOn: string | null;
    startSource: "self_reported" | "administrator" | null;
    daysDone: number;
    daysNeeded: number;
    complete: boolean;
  };
  feedback: {
    interimDays: number;
    interimNeeded: number;
    interimComplete: boolean;
    finalRequired: boolean;
    finalAt: string | null;
    finalComplete: boolean;
    finalOpen: boolean;
    deadline: string;
    pastDeadline: boolean;
  };
  readyForReview: boolean;
  reward: {
    status:
      | "not_yet"
      | "awaiting_review"
      | "pending"
      | "approved"
      | "declined"
      | "activated"
      | "revoked";
    months: number;
    decidedAt: string | null;
    note: string | null;
    activatedAt: string | null;
  };
};

export type MyStatus = {
  campaign: {
    id: string;
    name: string;
    phase: CampaignPhase;
    registrationOpensAt: string;
    registrationClosesAt: string;
    testingStartDeadline: string;
    finalFeedbackDeadline: string;
    rewardMonths: number;
    termsVersion: string;
    /** Public, exactly as it is on the recruiting page. */
    enrolmentMode: EnrolmentMode;
    /**
     * Only populated for a registered participant.
     *
     * `groupUrl` is withheld from everybody else for the same reason as the
     * two Play URLs: joining the group is what puts an address on Google's
     * tester list, so publishing it opens the closed test to the world.
     */
    playOptInUrl: string | null;
    playInstallUrl: string | null;
    groupUrl: string | null;
    instructionsNote: string | null;
  } | null;
  participant: ParticipantState | null;
};

export type FeedbackRow = {
  id: string;
  kind: "interim" | "final";
  category: string;
  severity: string | null;
  description: string;
  screenshotPath: string | null;
  submittedAt: string;
  submittedOn: string;
  adminResponse: string | null;
  respondedAt: string | null;
};

export type Announcement = {
  id: string;
  title: string;
  body: string;
  publishedAt: string;
};

/* ------------------------------------------------------------------------ */
/* Narrowing                                                                 */
/* ------------------------------------------------------------------------ */

type Dict = Record<string, unknown>;

export function asDict(value: unknown): Dict {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Dict)
    : {};
}

export function asText(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

export function asBoolean(value: unknown): boolean {
  return value === true || value === "true";
}

const PHASES: readonly string[] = ["draft", "upcoming", "open", "paused", "closed"];

export function asPhase(value: unknown): CampaignPhase {
  /*
   * An unknown phase is `closed`, not `open`.
   *
   * The failure this chooses between is "a campaign that is running looks
   * shut" and "a campaign that is shut shows a registration button". The first
   * is a bug somebody reports; the second takes registrations the server will
   * refuse, which wastes a stranger's time and makes Eraya look broken at the
   * exact moment it is asking to be trusted.
   */
  return PHASES.includes(String(value)) ? (value as CampaignPhase) : "closed";
}

export function readParticipantState(raw: unknown): ParticipantState | null {
  const d = asDict(raw);
  const id = asText(d.participant_id);
  if (!id) return null;

  const terms = asDict(d.terms);
  const self = asDict(d.self_reported);
  const admin = asDict(d.administrator);
  const observed = asDict(d.observed);
  const testing = asDict(d.testing);
  const feedback = asDict(d.feedback);
  const reward = asDict(d.reward);
  const recruitment = asDict(d.recruitment);

  const source = asText(testing.start_source);
  const leftBy = asText(d.withdrawn_source);
  const origin = asText(recruitment.account_origin);

  return {
    participantId: id,
    registeredAt: asText(d.registered_at) ?? "",
    playEmail: asText(d.play_email) ?? "",
    withdrawnAt: asText(d.withdrawn_at),
    withdrawnSource:
      leftBy === "participant" || leftBy === "administrator" ? leftBy : null,
    terms: {
      minTestingDays: asNumber(terms.min_testing_days, 14),
      minInterimDays: asNumber(terms.min_interim_days, 3),
      finalFeedbackRequired: asBoolean(terms.final_feedback_required),
      rewardMonths: asNumber(terms.reward_months, 12),
      finalDeadline: asText(terms.final_deadline) ?? "",
    },
    recruitment: {
      source: asText(recruitment.source) ?? "unknown",
      accountCreatedAt: asText(recruitment.account_created_at),
      /*
       * An unrecognised origin reads as `unknown`, not as `existing`. The
       * classification decides nothing a participant can feel, but it is
       * shown to an operator, and a narrowing that guessed would make the
       * breakdown quietly wrong rather than visibly incomplete.
       */
      accountOrigin:
        origin === "existing" ||
        origin === "joined_to_register" ||
        origin === "joined_during_campaign"
          ? origin
          : "unknown",
      priorAccount: asBoolean(recruitment.prior_account),
    },
    enrolmentMode: asEnrolmentMode(d.enrolment_mode),
    selfReported: {
      groupJoinedAt: asText(self.group_joined_at),
      enrolledAt: asText(self.enrolled_at),
      installedAt: asText(self.installed_at),
    },
    administrator: {
      invitedAt: asText(admin.invited_at),
      evidenceReviewedAt: asText(admin.evidence_reviewed_at),
    },
    observed: {
      days: asNumber(observed.days),
      androidDays: asNumber(observed.android_days),
      webDays: asNumber(observed.web_days),
      iosDays: asNumber(observed.ios_days),
      unattributedDays: asNumber(observed.unattributed_days),
      lastSeenAt: asText(observed.last_seen_at),
      windowFrom: asText(observed.window_from),
      windowTo: asText(observed.window_to),
    },
    testing: {
      startedOn: asText(testing.started_on),
      startSource:
        source === "self_reported" || source === "administrator" ? source : null,
      daysDone: asNumber(testing.days_done),
      daysNeeded: asNumber(testing.days_needed, 14),
      complete: asBoolean(testing.complete),
    },
    feedback: {
      interimDays: asNumber(feedback.interim_days),
      interimNeeded: asNumber(feedback.interim_needed, 3),
      interimComplete: asBoolean(feedback.interim_complete),
      finalRequired: asBoolean(feedback.final_required),
      finalAt: asText(feedback.final_at),
      finalComplete: asBoolean(feedback.final_complete),
      finalOpen: asBoolean(feedback.final_open),
      deadline: asText(feedback.deadline) ?? "",
      pastDeadline: asBoolean(feedback.past_deadline),
    },
    readyForReview: asBoolean(d.ready_for_review),
    reward: {
      status: (asText(reward.status) ?? "not_yet") as ParticipantState["reward"]["status"],
      months: asNumber(reward.months, 12),
      decidedAt: asText(reward.decided_at),
      note: asText(reward.note),
      activatedAt: asText(reward.activated_at),
    },
  };
}
