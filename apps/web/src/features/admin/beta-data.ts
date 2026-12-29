import "server-only";

import { createClient } from "@/lib/supabase/server";
import {
  asBoolean,
  asDict,
  asEnrolmentMode,
  asNumber,
  asPhase,
  asText,
  readParticipantState,
  type CampaignPhase,
  type EnrolmentMode,
  type ParticipantState,
} from "@/features/beta/types";

/**
 * Reading the beta programme as a moderator.
 *
 * Everything goes through `admin_beta_*`, each of which checks
 * `is_moderator()` inside the database before it reads a row. There is
 * deliberately no direct table read and no service-role client here: the
 * moderation area already works this way, and a `createAdminClient()` in this
 * file would be a way to read participant rows that does not consult the
 * allowlist.
 *
 * ❗ Note what the participant list does NOT carry: no photograph, no city, no
 * relationship status, no message. `admin_beta_participants` returns a first
 * name and an account id and nothing else from `profiles`, because privilege
 * to run a beta programme is not privilege to browse the members in it.
 */

export type AdminCampaign = {
  id: string;
  slug: string;
  name: string;
  description: string;
  status: "draft" | "open" | "paused" | "closed";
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
  playOptInUrl: string | null;
  playInstallUrl: string | null;
  /**
   * How testers reach the Play tester list.
   *
   * `email_list` is the default and what every campaign before December 2026
   * was: addresses pasted into the Console by hand. `google_group` is
   * self-service and has no invitation step at all, which is why the screen
   * hides the CSV export and the invitation filters when it is set.
   */
  enrolmentMode: EnrolmentMode;
  /** The group participants join. Required before a `google_group` campaign
      may open — `beta_open_blockers` returns `group_url` while it is null. */
  groupUrl: string | null;
  instructionsNote: string | null;
  termsVersion: string;
  /**
   * The aggregate opted-in tester count a moderator read in the Play Console,
   * and when they read it. The Console reports no per-tester status, so this
   * is the only Play-side figure that exists.
   */
  playOptInCount: number | null;
  playOptInCountAt: string | null;
};

export type AdminOverview = {
  campaign: AdminCampaign | null;
  counts: {
    registered: number;
    withdrawn: number;
    /** Both are meaningless on a `google_group` campaign, where nobody is
        added by hand. Kept because they are the only record of what happened
        on a campaign that ran the other way. */
    awaitingInvitation: number;
    invited: number;
    /** ❗ Self-reported. Eraya cannot see a Google Group's membership. */
    reportedGroupJoined: number;
    reportedEnrolled: number;
    reportedInstalled: number;
    /** A moderator reviewed evidence the participant supplied. Not a Play
        Console reading — the Console has no per-tester status to read. */
    evidenceReviewed: number;
    existingAccounts: number;
    newAccounts: number;
    testingNow: number;
    observedActive: number;
    awaitingReview: number;
    approved: number;
    declined: number;
  };
  feedback: {
    total: number;
    interim: number;
    final: number;
    unanswered: number;
    withScreenshot: number;
  };
  /** How many registrations arrived on each campaign link, keyed by the
      stored `recruitment_source` and including `unknown`. */
  bySource: Record<string, number>;
  /**
   * Everything that must be settled before registration may open. Empty means
   * the Open button is safe to offer; `admin_beta_set_status` refuses while
   * it is not, so the screen and the database cannot disagree about it.
   */
  openBlockers: string[];
  /** False until Premium exists. The screen says so rather than offering a
      button that `admin_beta_activate_reward` would refuse. */
  activationEnabled: boolean;
};

const EMPTY_COUNTS: AdminOverview["counts"] = {
  registered: 0,
  withdrawn: 0,
  awaitingInvitation: 0,
  invited: 0,
  reportedGroupJoined: 0,
  reportedEnrolled: 0,
  reportedInstalled: 0,
  evidenceReviewed: 0,
  existingAccounts: 0,
  newAccounts: 0,
  testingNow: 0,
  observedActive: 0,
  awaitingReview: 0,
  approved: 0,
  declined: 0,
};

function readCampaign(raw: unknown): AdminCampaign | null {
  const c = asDict(raw);
  const id = asText(c.id);
  if (!id) return null;

  const status = asText(c.status) ?? "draft";

  return {
    id,
    slug: String(c.slug ?? ""),
    name: String(c.name ?? ""),
    description: String(c.description ?? ""),
    status: (["draft", "open", "paused", "closed"].includes(status)
      ? status
      : "draft") as AdminCampaign["status"],
    phase: asPhase(c.phase),
    registrationOpensAt: String(c.registration_opens_at ?? ""),
    registrationClosesAt: String(c.registration_closes_at ?? ""),
    testingStartDeadline: String(c.testing_start_deadline ?? ""),
    finalFeedbackDeadline: String(c.final_feedback_deadline ?? ""),
    minTestingDays: asNumber(c.min_testing_days, 14),
    minInterimFeedbackDays: asNumber(c.min_interim_feedback_days, 3),
    finalFeedbackRequired: asBoolean(c.final_feedback_required),
    rewardMonths: asNumber(c.reward_months, 12),
    participantLimit:
      c.participant_limit === null || c.participant_limit === undefined
        ? null
        : asNumber(c.participant_limit),
    playOptInUrl: asText(c.play_optin_url),
    playInstallUrl: asText(c.play_install_url),
    enrolmentMode: asEnrolmentMode(c.enrolment_mode),
    groupUrl: asText(c.group_url),
    instructionsNote: asText(c.instructions_note),
    termsVersion: String(c.terms_version ?? ""),
    playOptInCount:
      c.play_optin_count === null || c.play_optin_count === undefined
        ? null
        : asNumber(c.play_optin_count),
    playOptInCountAt: asText(c.play_optin_count_at),
  };
}

/**
 * `{instagram: 4, unknown: 1}`, narrowed.
 *
 * Keys this deploy does not recognise are kept rather than dropped. The list
 * they come from is a database check constraint, so a value the website has
 * not heard of is still a real registration, and a breakdown that silently
 * omitted it would not add up to the total beside it.
 */
function readSourceCounts(raw: unknown): Record<string, number> {
  const dict = asDict(raw);
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(dict)) out[key] = asNumber(value);
  return out;
}

/**
 * `null` means the overview could not be read, which is not the same as there
 * being no campaign — the same distinction `listArchivedReports` draws, and
 * for the same reason. The likeliest cause of a failure here is the migration
 * not having been applied yet, and a screen that answered "no campaign" would
 * invite somebody to create a second one.
 */
export async function loadBetaOverview(): Promise<AdminOverview | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_beta_overview");

  if (error || data === null || data === undefined) return null;

  const d = asDict(data);
  const counts = asDict(d.counts);
  const feedback = asDict(d.feedback);

  return {
    campaign: readCampaign(d.campaign),
    counts: {
      ...EMPTY_COUNTS,
      registered: asNumber(counts.registered),
      withdrawn: asNumber(counts.withdrawn),
      awaitingInvitation: asNumber(counts.awaiting_invitation),
      invited: asNumber(counts.invited),
      reportedGroupJoined: asNumber(counts.reported_group_joined),
      reportedEnrolled: asNumber(counts.reported_enrolled),
      reportedInstalled: asNumber(counts.reported_installed),
      evidenceReviewed: asNumber(counts.evidence_reviewed),
      existingAccounts: asNumber(counts.existing_accounts),
      newAccounts: asNumber(counts.new_accounts),
      testingNow: asNumber(counts.testing_now),
      observedActive: asNumber(counts.observed_active),
      awaitingReview: asNumber(counts.awaiting_review),
      approved: asNumber(counts.approved),
      declined: asNumber(counts.declined),
    },
    feedback: {
      total: asNumber(feedback.total),
      interim: asNumber(feedback.interim),
      final: asNumber(feedback.final),
      unanswered: asNumber(feedback.unanswered),
      withScreenshot: asNumber(feedback.with_screenshot),
    },
    bySource: readSourceCounts(counts.by_source),
    /*
     * ❗ An unreadable `open_blockers` becomes a synthetic entry, never an
     * empty array. Empty means "nothing is stopping you opening
     * registration", and answering that from a failed read is exactly how a
     * campaign gets opened with no Play links in it.
     */
    openBlockers: Array.isArray(d.open_blockers)
      ? d.open_blockers.filter((item): item is string => typeof item === "string")
      : ["unreadable"],
    activationEnabled: asBoolean(d.activation_enabled),
  };
}

export type AdminParticipant = {
  id: string;
  profileId: string;
  firstName: string | null;
  playEmail: string;
  registeredAt: string;
  invitedAt: string | null;
  evidenceReviewedAt: string | null;
  enrolmentSelfReportedAt: string | null;
  installSelfReportedAt: string | null;
  testingStartedOn: string | null;
  testingStartSource: string | null;
  withdrawnAt: string | null;
  withdrawnSource: string | null;
  recruitmentSource: string;
  accountCreatedAt: string | null;
  adminNote: string | null;
  state: ParticipantState | null;
};

export const PARTICIPANT_FILTERS = [
  "all",
  "awaiting_invitation",
  "invited",
  "reported_enrolled",
  "reported_installed",
  "testing",
  "evidence_reviewed",
  "existing_accounts",
  "new_accounts",
  "awaiting_review",
  "approved",
  "declined",
  "withdrawn",
] as const;

export type ParticipantFilter = (typeof PARTICIPANT_FILTERS)[number];

export const PAGE_SIZE = 25;

export async function listBetaParticipants(options: {
  filter: ParticipantFilter;
  search: string | null;
  page: number;
  /** One of the listed channels, or null for every source. Narrowed again in
      SQL, so an unrecognised value filters nothing rather than erroring. */
  source?: string | null;
}): Promise<{ rows: AdminParticipant[]; total: number }> {
  const supabase = await createClient();

  const { data, error } = await supabase.rpc("admin_beta_participants", {
    p_filter: options.filter,
    p_search: options.search ?? undefined,
    p_limit: PAGE_SIZE,
    p_offset: Math.max(0, options.page - 1) * PAGE_SIZE,
    p_source: options.source ?? undefined,
  });

  if (error || !Array.isArray(data)) return { rows: [], total: 0 };

  return {
    // `total_count` is a window function over the filtered set, so every row
    // carries the same number and the first one is as good as any.
    total: asNumber((data[0] as Record<string, unknown>)?.total_count),
    rows: data.map((row: Record<string, unknown>) => ({
      id: String(row.id),
      profileId: String(row.profile_id),
      firstName: asText(row.first_name),
      playEmail: String(row.play_email),
      registeredAt: String(row.registered_at),
      invitedAt: asText(row.invited_at),
      evidenceReviewedAt: asText(row.evidence_reviewed_at),
      enrolmentSelfReportedAt: asText(row.enrolment_self_reported_at),
      installSelfReportedAt: asText(row.install_self_reported_at),
      testingStartedOn: asText(row.testing_started_on),
      testingStartSource: asText(row.testing_start_source),
      withdrawnAt: asText(row.withdrawn_at),
      withdrawnSource: asText(row.withdrawn_source),
      recruitmentSource: asText(row.recruitment_source) ?? "unknown",
      accountCreatedAt: asText(row.account_created_at),
      adminNote: asText(row.admin_note),
      state: readParticipantState(row.state),
    })),
  };
}

export type AdminFeedback = {
  id: string;
  participantId: string;
  profileId: string;
  firstName: string | null;
  kind: "interim" | "final";
  category: string;
  severity: string | null;
  description: string;
  screenshotPath: string | null;
  submittedAt: string;
  adminResponse: string | null;
  respondedAt: string | null;
};

export const FEEDBACK_FILTERS = [
  "all",
  "unanswered",
  "answered",
  "interim",
  "final",
  "blockers",
  "screenshots",
] as const;

export type AdminFeedbackFilter = (typeof FEEDBACK_FILTERS)[number];

export async function listBetaFeedback(options: {
  filter: AdminFeedbackFilter;
  search: string | null;
  page: number;
}): Promise<{ rows: AdminFeedback[]; total: number }> {
  const supabase = await createClient();

  const { data, error } = await supabase.rpc("admin_beta_feedback", {
    p_filter: options.filter,
    p_search: options.search ?? undefined,
    p_limit: PAGE_SIZE,
    p_offset: Math.max(0, options.page - 1) * PAGE_SIZE,
  });

  if (error || !Array.isArray(data)) return { rows: [], total: 0 };

  return {
    total: asNumber((data[0] as Record<string, unknown>)?.total_count),
    rows: data.map((row: Record<string, unknown>) => ({
      id: String(row.id),
      participantId: String(row.participant_id),
      profileId: String(row.profile_id),
      firstName: asText(row.first_name),
      kind: row.kind === "final" ? "final" : "interim",
      category: String(row.category),
      severity: asText(row.severity),
      description: String(row.description),
      screenshotPath: asText(row.screenshot_path),
      submittedAt: String(row.submitted_at),
      adminResponse: asText(row.admin_response),
      respondedAt: asText(row.responded_at),
    })),
  };
}

export type AdminAnnouncement = {
  id: string;
  title: string;
  body: string;
  publishedAt: string | null;
  createdAt: string;
};

export async function listBetaAnnouncements(): Promise<AdminAnnouncement[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_beta_announcements");

  if (error || !Array.isArray(data)) return [];

  return data.map((row: Record<string, unknown>) => ({
    id: String(row.id),
    title: String(row.title),
    body: String(row.body),
    publishedAt: asText(row.published_at),
    createdAt: String(row.created_at),
  }));
}

/**
 * The Play addresses, for the CSV.
 *
 * Returned as rows rather than a formatted string so the route handler owns
 * the escaping and this owns the read. The two have different failure modes
 * and mixing them is how a comma in a field becomes a broken column.
 */
export async function listPlayEmails(
  onlyUninvited: boolean,
): Promise<{ playEmail: string; registeredAt: string; invitedAt: string | null }[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_beta_play_emails", {
    p_only_uninvited: onlyUninvited,
  });

  if (error || !Array.isArray(data)) return [];

  return data.map((row: Record<string, unknown>) => ({
    playEmail: String(row.play_email),
    registeredAt: String(row.registered_at),
    invitedAt: asText(row.invited_at),
  }));
}
