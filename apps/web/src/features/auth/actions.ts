"use server";

import { revalidatePath } from "next/cache";

import { LEGAL_VERSION } from "@eraya/legal";

import { createClient } from "@/lib/supabase/server";
import { stageToDatabase } from "@/features/auth/types";
import type { Database } from "@/lib/supabase/database.types";

/**
 * Writing onboarding answers.
 *
 * Server actions rather than client-side inserts, so the browser never decides
 * which row it is writing — the id comes from the verified session. Row Level
 * Security enforces the same rule underneath; this is belt and braces on the
 * part that is easy to get wrong.
 */

export type ActionResult = { ok: true } | { ok: false; message: string };

const GENERIC_FAILURE =
  "We couldn't save that just now. Please try again in a moment.";

/**
 * Says what actually went wrong, on the server.
 *
 * These actions returned a generic sentence and discarded the database error
 * entirely, which is fine for the member and useless for anyone trying to work
 * out why a save failed -- the message is identical whether the cause is an
 * invalid enum, a constraint, an expired session or a dropped connection.
 *
 * The member still sees the generic sentence. Postgres error text is written for
 * developers and can name columns and constraints, which is not something to put
 * in front of someone.
 */
/**
 * Turns a database rejection into something the member can act on.
 *
 * "Please try again in a moment" is the right sentence for a dropped connection
 * and precisely the wrong one for a violated constraint: the value is the
 * problem, so retrying is guaranteed to fail. Someone following that advice
 * retries forever and concludes the product is broken.
 *
 * Only constraints whose cause a member can actually fix are named. Everything
 * else stays generic, because Postgres error text is written for developers.
 */
function describeSaveFailure(error: unknown): string {
  const code = (error as { code?: string } | null)?.code;
  const message = (error as { message?: string } | null)?.message ?? "";

  if (code === "23514" && message.includes("profiles_date_of_birth_adult")) {
    return "Eraya is for people aged 18 and over. Please check the year in your date of birth.";
  }

  if (code === "22P02") {
    return "One of those answers was not recognised. Please reselect it and try again.";
  }

  return GENERIC_FAILURE;
}

function logFailure(where: string, error: unknown) {
  const detail =
    error && typeof error === "object"
      ? {
          code: (error as { code?: string }).code,
          message: (error as { message?: string }).message,
          details: (error as { details?: string }).details,
          hint: (error as { hint?: string }).hint,
        }
      : { message: String(error) };

  console.error(`[eraya] ${where} failed:`, detail);
}

type Gender = Database["public"]["Enums"]["gender"];
type RelationshipStatus = Database["public"]["Enums"]["relationship_status"];
type Religion = Database["public"]["Enums"]["religion"];

/** The signed-in member's id, or null. Never trust one from the client. */
async function requireUserId(): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

/**
 * The onboarding stage only ever moves forward. Someone revisiting an earlier
 * screen to change an answer must not be demoted to that step.
 */
const STAGE_RANK = {
  authenticated: 0,
  phone_verified: 1,
  onboarding_started: 2,
  onboarding_completed: 3,
} as const;

type StageValue = keyof typeof STAGE_RANK;

async function advanceStage(
  userId: string,
  target: StageValue,
): Promise<StageValue> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select("onboarding_stage")
    .eq("id", userId)
    .maybeSingle();

  const current = (data?.onboarding_stage ?? "authenticated") as StageValue;
  return STAGE_RANK[current] >= STAGE_RANK[target] ? current : target;
}

export async function saveBasics(input: {
  firstName: string;
  dateOfBirth: string;
  gender: Gender;
}): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!userId) return { ok: false, message: "Please sign in again." };

  const supabase = await createClient();

  const { error } = await supabase
    .from("profiles")
    .update({
      first_name: input.firstName.trim(),
      date_of_birth: input.dateOfBirth,
      // No cast. `input.gender` is typed as Gender by the caller, so a value the
      // enum does not accept is now a build error rather than a runtime 22P02.
      gender: input.gender,
      onboarding_stage: await advanceStage(userId, "onboarding_started"),
    })
    .eq("id", userId);

  if (error) {
    logFailure("profile action", error);
    return { ok: false, message: describeSaveFailure(error) };
  }

  revalidatePath("/onboarding", "layout");
  return { ok: true };
}

/**
 * Records where someone lives.
 *
 * A city outside the launch list is stored as free text and is never a reason
 * to stop: `city_id` is simply null and `other_city` carries the name. Naming
 * it is optional too.
 */
export async function saveCity(input: {
  cityId: string | null;
  otherCity: string | null;
}): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!userId) return { ok: false, message: "Please sign in again." };

  const supabase = await createClient();

  const { error } = await supabase
    .from("profiles")
    .update({
      city_id: input.cityId,
      other_city: input.cityId ? null : (input.otherCity?.trim() || null),
      onboarding_stage: await advanceStage(userId, "onboarding_started"),
    })
    .eq("id", userId);

  if (error) {
    logFailure("profile action", error);
    return { ok: false, message: describeSaveFailure(error) };
  }

  revalidatePath("/onboarding", "layout");
  return { ok: true };
}

/**
 * Who this member would like to meet.
 *
 * Stored as an array of genders, the same column and the same values the app
 * writes, so a profile started on one and finished on the other is one profile
 * rather than two half-answered ones.
 *
 * Validated against the enum here as well as in the UI. The screen offers three
 * choices, but a server action is a public endpoint -- it is reachable by
 * anything that can sign in, not only by the form -- and the column would
 * happily take `prefer_not_to_say`, which is a real gender and an unmatchable
 * preference.
 */
/**
 * Marks onboarding finished.
 *
 * Called by the last screen on arrival rather than by the last question, so a
 * profile is only complete once every question has actually been put -- the
 * optional photo step included. Safe to call more than once: the screen calls it
 * on arrival and again if somebody presses the button before the first write has
 * landed, and writing the same stage twice changes nothing.
 */
export async function completeOnboarding(): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!userId) return { ok: false, message: "Please sign in again." };

  const supabase = await createClient();

  /*
   * Which documents they agreed to, recorded with the stage.
   *
   * Agreement itself happened at sign-in, under the form, where the notice and
   * both links are. This is the first point afterwards at which somebody has
   * definitely gone on to make an account, so it is where the version is
   * written down -- recording it at the notice would also record the people who
   * read it and left.
   *
   * Written unconditionally rather than only when null. Someone returning to
   * finish an abandoned signup after the wording changed agreed to the wording
   * they were shown this time, not the one they saw in a previous attempt.
   */
  const { error } = await supabase
    .from("profiles")
    .update({
      onboarding_stage: stageToDatabase("onboardingCompleted"),
      legal_version_accepted: LEGAL_VERSION,
      legal_accepted_at: new Date().toISOString(),
    })
    .eq("id", userId);

  if (error) {
    logFailure("completeOnboarding", error);
    return { ok: false, message: describeSaveFailure(error) };
  }

  revalidatePath("/onboarding", "layout");
  return { ok: true };
}

export async function saveSeeking(seeking: string[]): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!userId) return { ok: false, message: "Please sign in again." };

  const allowed: Gender[] = ["woman", "man", "non_binary"];
  const chosen = [...new Set(seeking)].filter((value): value is Gender =>
    (allowed as string[]).includes(value),
  );

  if (chosen.length === 0) {
    return { ok: false, message: "Choose at least one." };
  }

  const supabase = await createClient();

  const { error } = await supabase
    .from("profiles")
    .update({
      seeking: chosen,
      onboarding_stage: await advanceStage(userId, "onboarding_started"),
    })
    .eq("id", userId);

  if (error) {
    logFailure("saveSeeking", error);
    return { ok: false, message: describeSaveFailure(error) };
  }

  revalidatePath("/onboarding", "layout");
  return { ok: true };
}

/**
 * What the member said about their religion, and only that.
 *
 * The argument is typed as `Religion`, so this cannot be handed anything the
 * database enum does not hold -- the lesson `genderOptions` records, where a
 * hyphen against an underscore cost a fortnight of silently failed saves.
 *
 * `prefer_not_to_say` is written like any other value. It is an answer, and
 * storing it is what lets the product tell somebody who declined from somebody
 * who was never asked -- which is null, and which every account created before
 * this question still holds.
 *
 * Nothing here derives a value from a name, a city or a language, and no path
 * exists that could: the only input is the one the member chose.
 *
 * Used by onboarding and by the account screen, because changing an answer and
 * giving it the first time are the same write. Changing it to
 * `prefer_not_to_say` is how somebody withdraws it, and the moment that lands
 * they leave every religion filter and the row leaves every other member's view
 * of their profile -- both read the disclosed value, which is then null.
 */
export async function saveReligion(religion: Religion): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!userId) return { ok: false, message: "Please sign in again." };

  const supabase = await createClient();

  const { error } = await supabase
    .from("profiles")
    .update({
      religion,
      onboarding_stage: await advanceStage(userId, "onboarding_started"),
    })
    .eq("id", userId);

  if (error) {
    // The value is deliberately absent from this line. Religion is sensitive
    // personal information and a failed write is not a reason to put it in a
    // log that somebody else will read.
    logFailure("saveReligion", error);
    return { ok: false, message: describeSaveFailure(error) };
  }

  revalidatePath("/onboarding", "layout");
  revalidatePath("/account");
  return { ok: true };
}

/**
 * The member's chapter, and -- when it is `never_married` -- the confirmation
 * that has to come with it.
 *
 * ❗ ONE UPDATE, BOTH COLUMNS. `profiles_never_married_acknowledged` is a check
 * constraint, so it is evaluated on the finished row: writing the status first
 * and the timestamp second would fail on the first statement, and writing them
 * in the other order would record a confirmation for a status that was never
 * stored. Sending them together is the only sequence that works, which is the
 * sequence the constraint was shaped to force.
 *
 * `acknowledged` is ignored for the other three chapters rather than rejected.
 * A client that sends it for `divorced` is confused, not dangerous, and
 * `expanded_eligibility_acknowledged_at` means "confirmed what Eraya is for",
 * which a divorced member has not been asked to do.
 *
 * Nothing here checks whether the expansion is switched on. It deliberately
 * does not: `profiles_guard_expanded_eligibility` refuses the write in Postgres,
 * so the rule holds for a direct PATCH to the REST API as well as for this
 * action, and duplicating it here would be a second implementation of a rule
 * that is already enforced where it cannot be reached around.
 */
export async function saveRelationshipStatus(
  status: string,
  acknowledged = false,
): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!userId) return { ok: false, message: "Please sign in again." };

  const supabase = await createClient();

  const neverMarried = status === "never_married";

  const { error } = await supabase
    .from("profiles")
    .update({
      relationship_status: status as RelationshipStatus,
      ...(neverMarried
        ? {
            expanded_eligibility_acknowledged_at: acknowledged
              ? new Date().toISOString()
              : null,
            /*
             * Rule 5, written rather than merely enforced. Two never-married
             * members are never introduced, so this member's own openness
             * cannot mean anything -- and `profiles_never_married_not_open`
             * refuses the row if it is left set from a previous answer.
             */
            open_to_never_married: false,
          }
        : {}),
      onboarding_stage: await advanceStage(userId, "onboarding_started"),
    })
    .eq("id", userId);

  if (error) {
    logFailure("saveRelationshipStatus", error);
    return { ok: false, message: describeSaveFailure(error) };
  }

  revalidatePath("/onboarding", "layout");
  return { ok: true };
}

/**
 * Replaces the member's languages.
 *
 * `undisclosed` is stored as a flag rather than a language row, so declining to
 * answer can never be mistaken for speaking something.
 */
export async function saveLanguages(input: {
  languageIds: string[];
  undisclosed: boolean;
}): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!userId) return { ok: false, message: "Please sign in again." };

  const supabase = await createClient();

  // Replace rather than merge: the screen presents the full set every time, so
  // an unchecked language means removed.
  const { error: clearError } = await supabase
    .from("profile_languages")
    .delete()
    .eq("profile_id", userId);

  if (clearError) return { ok: false, message: GENERIC_FAILURE };

  if (!input.undisclosed && input.languageIds.length > 0) {
    const { error: insertError } = await supabase
      .from("profile_languages")
      .insert(
        input.languageIds.map((languageId) => ({
          profile_id: userId,
          language_id: languageId,
        })),
      );

    if (insertError) return { ok: false, message: GENERIC_FAILURE };
  }

  const { error } = await supabase
    .from("profiles")
    .update({
      languages_undisclosed: input.undisclosed,
      /*
       * Not `onboardingCompleted`. Languages used to finish onboarding, which
       * meant somebody who closed the tab on the last question was silently
       * marked complete -- and left no room for the optional photo step that
       * comes after it. The stage is written by the screen at the end now,
       * exactly as the app writes it on its welcome screen.
       */
      onboarding_stage: await advanceStage(userId, "onboarding_started"),
    })
    .eq("id", userId);

  if (error) {
    logFailure("profile action", error);
    return { ok: false, message: describeSaveFailure(error) };
  }

  revalidatePath("/onboarding", "layout");
  return { ok: true };
}

/**
 * Moves the onboarding stage on, once the phone step is behind them.
 *
 * Called from both sides of an optional step: by the code screen after a number
 * is verified, and by "Skip for now" on the phone screen. That is deliberate
 * and not a shortcut -- what this records is that the question was asked and
 * answered, which is equally true of both answers. It writes no number, no
 * timestamp and no status, so a member who declines leaves here with exactly
 * the verification state they arrived with: none.
 *
 * It no longer writes `phone_verified_at`, and could not if it tried: that
 * column is set by the verify edge function holding the service role, and a
 * trigger on `profiles` refuses it to every client. This used to write it
 * itself, which was honest while the column meant "number added" and became a
 * hole the moment it started meaning "somebody answered an SMS on this number".
 *
 * The stage is a different thing — a record of how far through the questions
 * somebody is, not a claim about them — so it stays here.
 */
export async function recordPhoneStepComplete(): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!userId) return { ok: false, message: "Please sign in again." };

  const supabase = await createClient();

  const { error } = await supabase
    .from("profiles")
    .update({ onboarding_stage: await advanceStage(userId, "phone_verified") })
    .eq("id", userId);

  if (error) {
    logFailure("recordPhoneStepComplete", error);
    return { ok: false, message: describeSaveFailure(error) };
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * What a member says about themselves, in their own words.
 *
 * ---------------------------------------------------------------------------
 * The website could not write these at all
 * ---------------------------------------------------------------------------
 * `profiles.about` and `profiles.looking_for` have existed since the first
 * migration and the website had no path to either of them: the account area is
 * read-only apart from religion, and onboarding never asked. Every one of the
 * 8 members who has written anything did it in the Android app, from Edit
 * profile, which is a screen they had to go looking for.
 *
 * So 8 of 102 have an `about` and 7 have a `looking_for`, while every question
 * onboarding insists on sits at 100%. That is a fact about the product, not
 * about the members.
 *
 * ---------------------------------------------------------------------------
 * Both fields optional, and blank is a real answer
 * ---------------------------------------------------------------------------
 * An empty or whitespace-only string is stored as NULL rather than as "". The
 * two would be indistinguishable to a reader and very distinguishable to
 * `profileCompleteness`, `member_card` and every count in the analysis -- a
 * member who typed a space would have scored as having written about
 * themselves.
 *
 * `undefined` means "not submitted on this form" and leaves the column alone,
 * so the account panel can save one field without erasing the other. This
 * mirrors the app's `saveStory` exactly, because the two clients are writing
 * the same two columns and a difference in how they treat blanks is a
 * difference in what the product thinks a member said.
 *
 * ❗ Nothing here advances `onboarding_stage`. The story step is optional and
 * skippable; marking somebody as having started onboarding because they typed
 * into an optional box on the account screen would be false, and the stage is
 * what every guard on both clients routes from.
 */
export async function saveStory(values: {
  about?: string | null;
  lookingFor?: string | null;
}): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!userId) return { ok: false, message: "Please sign in again." };

  const next: { about?: string | null; looking_for?: string | null } = {};
  if (values.about !== undefined) next.about = values.about?.trim() || null;
  if (values.lookingFor !== undefined) {
    next.looking_for = values.lookingFor?.trim() || null;
  }

  // Nothing to write is a success. A member who pressed Save on an untouched
  // panel has not failed at anything.
  if (Object.keys(next).length === 0) return { ok: true };

  const supabase = await createClient();
  const { error } = await supabase.from("profiles").update(next).eq("id", userId);

  if (error) {
    /*
     * The values are deliberately absent from this line. They are free text a
     * member wrote about their own life, and a failed write is not a reason to
     * put it in a log somebody else will read -- the same rule `saveReligion`
     * follows.
     */
    logFailure("saveStory", error);
    return { ok: false, message: describeSaveFailure(error) };
  }

  revalidatePath("/onboarding", "layout");
  revalidatePath("/account");
  /*
   * The signed-in layout, because the home screen's completion prompt reads
   * these two columns and must not keep asking for something that has just
   * been given.
   */
  revalidatePath("/", "layout");
  return { ok: true };
}
