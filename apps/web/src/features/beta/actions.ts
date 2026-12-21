"use server";

import { revalidatePath } from "next/cache";

import type { TranslationKey } from "@eraya/i18n";

import { createClient } from "@/lib/supabase/server";
import { betaErrorKey } from "@/features/beta/errors";
import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_SEVERITIES,
  type FeedbackCategory,
  type FeedbackSeverity,
} from "@/features/beta/types";

/**
 * The three things a participant can do.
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
  });

  if (error) return failure(error);

  revalidatePath("/beta");
  return { ok: true };
}

export async function reportBetaStep(
  step: "enrolled" | "installed",
): Promise<BetaResult> {
  const supabase = await createClient();

  const { error } = await supabase.rpc("beta_report_step", { p_step: step });
  if (error) return failure(error);

  revalidatePath("/beta");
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

  revalidatePath("/beta");
  return { ok: true };
}
