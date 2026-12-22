import type { TranslationKey } from "@eraya/i18n";

/**
 * Turning a Postgres exception into a sentence somebody can act on.
 *
 * Every refusal in the beta migration raises a bare, stable code --
 * `beta_already_registered`, `beta_campaign_full` -- and never a sentence.
 * That is the division of labour: Postgres knows WHY it refused, this file
 * knows which of six languages the person reads, and the two have no business
 * knowing each other's job. A message written in SQL would be English for
 * everybody and would need a migration to reword.
 *
 * The codes arrive inside a longer PostgREST message, so this matches rather
 * than compares. An unrecognised code falls through to the generic sentence,
 * which is honest: "that did not go through, nothing has changed" is true of
 * every unmapped failure, and inventing a specific explanation for one is how
 * somebody ends up retrying a thing that will never work.
 */

const CODES: readonly (readonly [string, TranslationKey])[] = [
  ["beta_not_signed_in", "beta.errorNotSignedIn"],
  ["beta_registration_not_open", "beta.errorNotOpen"],
  ["beta_no_campaign", "beta.errorNotOpen"],
  ["beta_already_registered", "beta.errorAlreadyRegistered"],
  ["beta_play_email_taken", "beta.errorPlayEmailTaken"],
  ["beta_play_email_invalid", "beta.errorPlayEmailInvalid"],
  ["beta_confirmations_required", "beta.errorConfirmations"],
  ["beta_campaign_full", "beta.errorFull"],
  ["beta_not_registered", "beta.errorNotRegistered"],
  ["beta_withdrawn", "beta.errorNotRegistered"],
  ["beta_no_profile", "beta.errorNotSignedIn"],
  ["beta_not_a_member_account", "beta.errorSuspended"],
  ["beta_account_suspended", "beta.errorSuspended"],
  ["beta_terms_version_mismatch", "beta.errorTermsChanged"],
  ["beta_feedback_too_fast", "beta.errorTooFast"],
  ["beta_feedback_rate_limited", "beta.errorRateLimited"],
  ["beta_past_deadline", "beta.errorPastDeadline"],
  ["beta_testing_period_not_finished", "beta.errorTestingNotFinished"],
  ["beta_final_already_submitted", "beta.errorFinalAlready"],
];

export function betaErrorKey(message: string | null | undefined): TranslationKey {
  const text = String(message ?? "");

  for (const [code, key] of CODES) {
    if (text.includes(code)) return key;
  }

  /*
   * Two constraint names worth translating, because they are the ones a real
   * person can trip. `beta_feedback_description_check` is a description below
   * the twenty-character floor -- the form already prevents it, and a stale
   * tab or a paste of whitespace gets round the form.
   */
  if (text.includes("beta_feedback_description_check")) {
    return "beta.feedbackDescriptionHint";
  }
  if (text.includes("beta_participants_one_per_play_account")) {
    return "beta.errorPlayEmailTaken";
  }

  return "beta.errorGeneric";
}
