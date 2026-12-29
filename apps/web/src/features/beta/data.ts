import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
import {
  asBoolean,
  asDict,
  asEnrolmentMode,
  asNumber,
  asPhase,
  asText,
  readParticipantState,
  type Announcement,
  type FeedbackRow,
  type MyStatus,
  type PublicCampaign,
} from "@/features/beta/types";

/**
 * Everything the beta portal reads.
 *
 * All four go through RPCs that check who is asking inside Postgres. There is
 * deliberately no direct table read here, even where an RLS policy would allow
 * one: a `from("beta_participants")` that worked today would become the thing
 * somebody reaches for when they need a column the function does not return,
 * and the function is where "the Play URLs belong to a registered participant"
 * is decided.
 *
 * Each is memoised per request. The page and the dashboard both want the
 * status, and asking Postgres twice to render one screen is the shape of thing
 * that put this Worker over its CPU budget in September.
 */

export const loadPublicCampaign = cache(async (): Promise<PublicCampaign | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("beta_public_campaign");

  if (error || !Array.isArray(data) || data.length === 0) return null;

  const row = data[0] as Record<string, unknown>;

  return {
    id: String(row.id),
    slug: String(row.slug),
    name: String(row.name),
    description: String(row.description ?? ""),
    phase: asPhase(row.phase),
    registrationOpensAt: String(row.registration_opens_at),
    registrationClosesAt: String(row.registration_closes_at),
    testingStartDeadline: String(row.testing_start_deadline),
    finalFeedbackDeadline: String(row.final_feedback_deadline),
    minTestingDays: asNumber(row.min_testing_days, 14),
    minInterimFeedbackDays: asNumber(row.min_interim_feedback_days, 3),
    finalFeedbackRequired: asBoolean(row.final_feedback_required),
    rewardMonths: asNumber(row.reward_months, 12),
    participantLimit:
      row.participant_limit === null ? null : asNumber(row.participant_limit),
    spacesLeft: row.spaces_left === null ? null : asNumber(row.spaces_left),
    termsVersion: String(row.terms_version),
    enrolmentMode: asEnrolmentMode(row.enrolment_mode),
  };
});

/**
 * The signed-in caller's own view, in one round trip.
 *
 * Returns `null` for a signed-out visitor rather than throwing, because the
 * landing page is public and renders for both. A failed call also returns
 * null, which the dashboard treats as "not registered" -- that is the safe
 * direction: somebody who is registered sees the landing page and can find
 * their way back, whereas inventing a participant from a failed read would
 * show them a dashboard full of zeroes.
 */
export const loadMyStatus = cache(async (): Promise<MyStatus | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("beta_my_status");

  if (error || data === null || data === undefined) return null;

  const d = asDict(data);
  const c = asDict(d.campaign);

  return {
    campaign: asText(c.id)
      ? {
          id: String(c.id),
          name: String(c.name ?? ""),
          phase: asPhase(c.phase),
          registrationOpensAt: String(c.registration_opens_at ?? ""),
          registrationClosesAt: String(c.registration_closes_at ?? ""),
          testingStartDeadline: String(c.testing_start_deadline ?? ""),
          finalFeedbackDeadline: String(c.final_feedback_deadline ?? ""),
          rewardMonths: asNumber(c.reward_months, 12),
          termsVersion: String(c.terms_version ?? ""),
          enrolmentMode: asEnrolmentMode(c.enrolment_mode),
          playOptInUrl: asText(c.play_optin_url),
          playInstallUrl: asText(c.play_install_url),
          groupUrl: asText(c.group_url),
          instructionsNote: asText(c.instructions_note),
        }
      : null,
    participant: readParticipantState(d.participant),
  };
});

export const loadMyFeedback = cache(async (): Promise<FeedbackRow[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("beta_my_feedback");

  if (error || !Array.isArray(data)) return [];

  return data.map((row: Record<string, unknown>) => ({
    id: String(row.id),
    kind: row.kind === "final" ? "final" : "interim",
    category: String(row.category),
    severity: asText(row.severity),
    description: String(row.description),
    screenshotPath: asText(row.screenshot_path),
    submittedAt: String(row.submitted_at),
    submittedOn: String(row.submitted_on),
    adminResponse: asText(row.admin_response),
    respondedAt: asText(row.responded_at),
  }));
});

export const loadAnnouncements = cache(async (): Promise<Announcement[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("beta_my_announcements");

  if (error || !Array.isArray(data)) return [];

  return data.map((row: Record<string, unknown>) => ({
    id: String(row.id),
    title: String(row.title),
    body: String(row.body),
    publishedAt: String(row.published_at),
  }));
});

/**
 * A short-lived link to one of the caller's own screenshots.
 *
 * Signed rather than public, and signed for ten minutes rather than an hour.
 * The bucket is private; a signed URL is the only way to see the bytes, and
 * `20261204100100` is the migration that learnt what an hour's validity means
 * -- a URL already issued cannot be taken back, so the life of the signature
 * is the window in which a mistake stays live. Ten minutes is longer than
 * anybody spends reading their own feedback list.
 *
 * Storage RLS decides whether this succeeds. The caller gets their own files
 * because the folder is named for them, and a moderator gets any of them
 * because `is_moderator()` is in the policy -- neither is decided here.
 */
export async function signScreenshot(path: string): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.storage
    .from("beta-screenshots")
    .createSignedUrl(path, 600);

  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}
