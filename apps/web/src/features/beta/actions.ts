"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";

import type { TranslationKey } from "@eraya/i18n";

import { createClient } from "@/lib/supabase/server";
import { betaErrorKey } from "@/features/beta/errors";
import { BETA_INTENT_COOKIE } from "@/features/beta/intent";
import { BETA_SOURCE_COOKIE, normaliseSource } from "@/features/beta/source";
import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_SEVERITIES,
  type FeedbackCategory,
  type FeedbackSeverity,
} from "@/features/beta/types";

/**
 * The four things a participant can do.
 *
 * Every one of them is a thin wrapper. The rules -- the registration window,
 * the campaign status, the deadline, the rate limit, the duplicate checks --
 * all live in Postgres, and these functions exist to carry a form's values to
 * an RPC and a failure code back to a sentence.
 *
 * ❗ That is not a style preference. A server action is a POST endpoint that
 * anybody can call directly with any body, so a check performed here and not
 * in the database is a check that is not performed. The validation below is
 * therefore a convenience -- it saves a round trip on an obviously bad form --
 * and never the boundary.
 *
 * Nothing here takes a participant id. Who is acting comes from the session
 * inside the function, so there is no field to substitute.
 */

export type BetaResult =
  | { ok: true }
  | { ok: false; messageKey: TranslationKey };

function failure(error: { message?: string } | null): BetaResult {
  return { ok: false, messageKey: betaErrorKey(error?.message) };
}

export async function registerForBeta(form: FormData): Promise<BetaResult> {
  const supabase = await createClient();

  /*
   * ❗ The recruitment source is read from the COOKIE, never from the form.
   *
   * Not a security property -- a member can set their own cookie as easily as
   * they can edit a hidden field, and `beta_register` narrows whatever
   * arrives to the same closed list either way. It is a correctness one: the
   * cookie was written when they first arrived on a campaign link, and a
   * hidden field would be written by whichever page happened to render the
   * form, which after a sign-up detour is not the page that knew where they
   * came from.
   *
   * `undefined` when there is no cookie, so the RPC's own default applies and
   * the row records `unknown` -- which is the true answer for somebody who
   * found the programme without a campaign link.
   */
  const jar = await cookies();
  const source = normaliseSource(jar.get(BETA_SOURCE_COOKIE)?.value);

  const { error } = await supabase.rpc("beta_register", {
    p_play_email: String(form.get("playEmail") ?? "").trim().toLowerCase(),
    p_android: form.get("android") === "on",
    p_adult: form.get("adult") === "on",
    p_india: form.get("india") === "on",
    /*
     * The version the form was rendered with, not the version this deploy
     * happens to hold. They differ when somebody leaves the tab open across a
     * terms change, and `beta_register` refuses the mismatch rather than
     * recording an acceptance of words that were never on the screen.
     */
    p_terms_version: String(form.get("termsVersion") ?? ""),
    p_source: source ?? undefined,
  });

  if (error) return failure(error);

  /*
   * The intention has been carried out, so it is forgotten.
   *
   * ❗ The source cookie is deliberately NOT cleared beside it. The two look
   * alike and are opposite kinds of thing: the source is a label that has
   * just been written to a row and is worth keeping for the sixty days the
   * campaign runs, while the intent is an errand, and an errand that has been
   * run is finished. Leaving it would put somebody who registered this
   * afternoon back in front of the registration form at tonight's sign-in --
   * where `/beta-testers/register` would bounce them to their dashboard, so
   * harmless, but it is a redirect for no reason.
   *
   * Only on success. A registration the database refused has not happened,
   * and the person is going to try again.
   */
  try {
    jar.delete(BETA_INTENT_COOKIE);
  } catch {
    // Expires on its own within the day.
  }

  revalidatePath("/beta-testers");
  return { ok: true };
}

/**
 * Leaving the programme.
 *
 * ---------------------------------------------------------------------------
 * The confirmation is the point, and it is not here
 * ---------------------------------------------------------------------------
 * `WithdrawPanel` makes somebody type nothing and click twice, which is a
 * courtesy. `beta_withdraw(p_confirm => true)` is the rule: the function
 * refuses a call without it, so a mis-wired button, a prefetch, or a direct
 * POST at this action with an empty body cannot take somebody out of a
 * programme they are halfway through.
 *
 * What withdrawal does and does not do is set out on the function. The two
 * worth repeating where a reader of the website will find them: a reward
 * already approved or activated is untouched, and nobody is removed from
 * Google Play's tester list -- Eraya cannot do that and would not do it
 * silently if it could.
 */
export async function withdrawFromBeta(confirmed: boolean): Promise<BetaResult> {
  if (confirmed !== true) {
    return { ok: false, messageKey: "beta.errorWithdrawNotConfirmed" };
  }

  const supabase = await createClient();

  const { error } = await supabase.rpc("beta_withdraw", { p_confirm: true });
  if (error) return failure(error);

  revalidatePath("/beta-testers");
  return { ok: true };
}

export async function reportBetaStep(
  step: "group_joined" | "enrolled" | "installed",
): Promise<BetaResult> {
  const supabase = await createClient();

  const { error } = await supabase.rpc("beta_report_step", { p_step: step });
  if (error) return failure(error);

  revalidatePath("/beta-testers");
  return { ok: true };
}

/**
 * Feedback, and optionally a screenshot.
 *
 * The image is uploaded first, from the server, as the signed-in member --
 * which means the storage policy decides whether it is allowed rather than
 * this code, and the path has to begin with the member's own id or the policy
 * refuses it.
 *
 * ❗ The order is upload-then-insert, and the failure path matters. If the
 * row is refused after the file has landed, the object is orphaned: invisible
 * to the product, still occupying the free tier's gigabyte, and holding an
 * image somebody has no way to delete. So the upload is undone. This is the
 * same reasoning, and the same ordering, as `features/account/photos.ts`.
 */
export async function submitBetaFeedback(form: FormData): Promise<BetaResult> {
  const supabase = await createClient();

  const kind = form.get("kind") === "final" ? "final" : "interim";
  const category = String(form.get("category") ?? "");
  const severity = String(form.get("severity") ?? "");
  const description = String(form.get("description") ?? "").trim();

  if (!(FEEDBACK_CATEGORIES as readonly string[]).includes(category)) {
    return { ok: false, messageKey: "beta.errorGeneric" };
  }
  if (severity && !(FEEDBACK_SEVERITIES as readonly string[]).includes(severity)) {
    return { ok: false, messageKey: "beta.errorGeneric" };
  }
  if (description.length < 20) {
    return { ok: false, messageKey: "beta.feedbackDescriptionHint" };
  }

  let path: string | null = null;
  const file = form.get("screenshot");

  if (file instanceof File && file.size > 0) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { ok: false, messageKey: "beta.errorNotSignedIn" };

    /*
     * The bucket's own limits are 5 MB and three image types, and they are the
     * ones that actually hold. Repeating them here turns a storage rejection
     * somebody cannot read into a sentence in their own language, before they
     * have waited for the upload.
     */
    if (file.size > 5 * 1024 * 1024) {
      return { ok: false, messageKey: "beta.errorScreenshotUpload" };
    }

    const type =
      file.type === "image/png"
        ? "image/png"
        : file.type === "image/webp"
          ? "image/webp"
          : "image/jpeg";
    const extension = type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";

    // The first segment is the owner. The storage policy enforces it and the
    // `beta_feedback_screenshot_belongs_to_owner` trigger enforces it again.
    const candidate = `${user.id}/${Date.now()}.${extension}`;

    const { error: uploadError } = await supabase.storage
      .from("beta-screenshots")
      .upload(candidate, file, { contentType: type, upsert: false });

    if (uploadError) {
      return { ok: false, messageKey: "beta.errorScreenshotUpload" };
    }
    path = candidate;
  }

  const { error } = await supabase.rpc("beta_submit_feedback", {
    p_kind: kind,
    p_category: category as FeedbackCategory,
    p_description: description,
    p_severity: (severity || undefined) as FeedbackSeverity | undefined,
    p_screenshot_path: path ?? undefined,
  });

  if (error) {
    if (path) {
      await supabase.storage.from("beta-screenshots").remove([path]);
    }
    return failure(error);
  }

  revalidatePath("/beta-testers");
  return { ok: true };
}
