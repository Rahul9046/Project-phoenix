"use server";

import { revalidatePath } from "next/cache";

import { requireModerator } from "@/features/admin/access";
import { createClient } from "@/lib/supabase/server";

/**
 * What a moderator can do to the beta programme.
 *
 * Each guards with `requireModerator()` and each calls an RPC that checks
 * `is_moderator()` again inside the database. The repetition is the same
 * deliberate arrangement as `features/admin/actions.ts`: the guard here gives
 * an honest 404 to somebody browsing, and the check in the function is what
 * actually holds if this file is refactored, imported from somewhere
 * unexpected, or reached by a direct POST — which a server action always can
 * be.
 *
 * None of these takes an administrator identity. Who acted comes from
 * `auth.uid()` inside Postgres and is written to `beta_events` there, so there
 * is no field a caller could use to attribute a decision to somebody else.
 */

export type AdminBetaResult =
  | { ok: true; count?: number }
  | { ok: false; message: string };

/** One sentence for every failure. A moderator needs to know it did not work. */
const FAILED = "That did not go through. Nothing has changed — try again.";

/**
 * Postgres's own words, where they are safe to show.
 *
 * Unlike the participant side, an administrator is better served by the actual
 * code than by a generic sentence: `beta_requirements_not_met` and
 * `beta_decision_needs_a_reason` are both actionable, and the person reading
 * this screen is the person who wrote the campaign. Only the recognised codes
 * are surfaced — an unmapped database error falls back to `FAILED` rather than
 * putting a raw Postgres message, which can contain row data, on a page.
 */
const MESSAGES: Record<string, string> = {
  beta_requirements_not_met:
    "This participant has not finished the published requirements, so the reward cannot be approved. Relax the requirement for everybody on the campaign if that is what you mean to do.",
  beta_decision_needs_a_reason:
    "Declining or revoking needs a reason. The participant is shown it.",
  beta_reward_already_activated:
    "This reward has already been activated and cannot be changed.",
  beta_nothing_to_revoke: "There is no approved reward here to revoke.",
  beta_activation_disabled:
    "Reward activation is switched off. Turn on ops_config.beta_rewards_activation_enabled when Premium is ready.",
  beta_no_matching_plan:
    "No active premium plan matches this reward's length, so no term could be granted.",
  beta_cannot_redraft_with_participants:
    "People have already registered, so this campaign cannot go back to draft. Pause or close it instead.",
  beta_campaigns_dates_ordered:
    "Those dates do not make a sequence: registration must open before it closes, close on or before the testing deadline, and the final deadline must come last.",
  beta_start_date_in_future: "A testing start date cannot be in the future.",
  beta_too_many_at_once: "Too many at once. Select 500 or fewer.",
  beta_no_campaign: "There is no current campaign.",
  not_authorised: "You are not authorised to do that.",
};

function describe(error: { message?: string } | null): string {
  const text = String(error?.message ?? "");
  for (const [code, message] of Object.entries(MESSAGES)) {
    if (text.includes(code)) return message;
  }
  return FAILED;
}

function refresh() {
  revalidatePath("/admin/beta");
  revalidatePath("/admin/beta/feedback");
  // The participant's own view changes too — a reward decision and a reply are
  // both things somebody is waiting to read.
  revalidatePath("/beta");
}

export async function markInvited(
  participantIds: string[],
  invited: boolean,
): Promise<AdminBetaResult> {
  await requireModerator();

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_beta_mark_invited", {
    p_participants: participantIds,
    p_invited: invited,
  });

  if (error) return { ok: false, message: describe(error) };

  refresh();
  return { ok: true, count: typeof data === "number" ? data : undefined };
}

export async function confirmEnrolment(
  participantIds: string[],
  confirmed: boolean,
): Promise<AdminBetaResult> {
  await requireModerator();

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_beta_confirm_enrolment", {
    p_participants: participantIds,
    p_confirmed: confirmed,
  });

  if (error) return { ok: false, message: describe(error) };

  refresh();
  return { ok: true, count: typeof data === "number" ? data : undefined };
}

export async function setTestingStart(
  participantId: string,
  date: string | null,
  note?: string,
): Promise<AdminBetaResult> {
  await requireModerator();

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_beta_set_testing_start", {
    p_participant: participantId,
    // An empty string from a cleared date input is "no date", not "today".
    p_date: date && date.length > 0 ? date : (null as unknown as string),
    p_note: note ?? undefined,
  });

  if (error) return { ok: false, message: describe(error) };

  refresh();
  return { ok: true };
}

export async function setParticipantNote(
  participantId: string,
  note: string,
): Promise<AdminBetaResult> {
  await requireModerator();

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_beta_set_note", {
    p_participant: participantId,
    p_note: note,
  });

  if (error) return { ok: false, message: describe(error) };

  refresh();
  return { ok: true };
}

export async function reviewReward(
  participantId: string,
  decision: "approved" | "declined" | "revoked",
  note?: string,
): Promise<AdminBetaResult> {
  await requireModerator();

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_beta_review_reward", {
    p_participant: participantId,
    p_decision: decision,
    p_note: note ?? undefined,
  });

  if (error) return { ok: false, message: describe(error) };

  refresh();
  return { ok: true };
}

export async function respondToFeedback(
  feedbackId: string,
  response: string,
): Promise<AdminBetaResult> {
  await requireModerator();

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_beta_respond", {
    p_feedback: feedbackId,
    p_response: response,
  });

  if (error) return { ok: false, message: describe(error) };

  refresh();
  return { ok: true };
}

export async function publishAnnouncement(
  title: string,
  body: string,
  publish: boolean,
): Promise<AdminBetaResult> {
  await requireModerator();

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_beta_announce", {
    p_title: title,
    p_body: body,
    p_publish: publish,
  });

  if (error) return { ok: false, message: describe(error) };

  refresh();
  return { ok: true };
}

export async function setAnnouncementPublished(
  announcementId: string,
  published: boolean,
): Promise<AdminBetaResult> {
  await requireModerator();

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_beta_set_announcement_published", {
    p_announcement: announcementId,
    p_published: published,
  });

  if (error) return { ok: false, message: describe(error) };

  refresh();
  return { ok: true };
}

/**
 * Editing the campaign.
 *
 * The patch is built by the form from only the fields it rendered, and key
 * PRESENCE is what the function acts on — so clearing the participant limit
 * sends an explicit null and leaving a field alone sends nothing. That
 * distinction is why this takes a record rather than a long argument list.
 */
export async function updateCampaign(
  patch: Record<string, string | number | boolean | null>,
): Promise<AdminBetaResult> {
  await requireModerator();

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_beta_update_campaign", {
    p_patch: patch,
  });

  if (error) return { ok: false, message: describe(error) };

  refresh();
  return { ok: true };
}

/**
 * Opening, pausing and closing, which is deliberately its own call.
 *
 * ❗ Separate from `updateCampaign` so that the status cannot be changed by
 * the same submit that fixes a typo. Opening registration is the one action
 * here with consequences for people rather than for a page, and it should
 * take a decision rather than a side effect.
 */
export async function setCampaignStatus(
  status: "draft" | "open" | "paused" | "closed",
): Promise<AdminBetaResult> {
  await requireModerator();

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_beta_set_status", {
    p_status: status,
  });

  if (error) return { ok: false, message: describe(error) };

  refresh();
  return { ok: true };
}

/**
 * Turning an approved reward into a complimentary term.
 *
 * Shipped switched off: `admin_beta_activate_reward` refuses while
 * `ops_config.beta_rewards_activation_enabled` is false, which it is on apply
 * and until Premium exists. This wrapper is here so the path is reviewed now
 * rather than written in a hurry on the day, and the administration screen
 * only renders a control for it when the overview reports the switch is on.
 */
export async function activateReward(rewardId: string): Promise<AdminBetaResult> {
  await requireModerator();

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_beta_activate_reward", {
    p_reward: rewardId,
  });

  if (error) return { ok: false, message: describe(error) };

  refresh();
  return { ok: true };
}
