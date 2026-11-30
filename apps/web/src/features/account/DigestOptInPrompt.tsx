"use client";

import { useEffect, useState } from "react";

import { useT } from "@/features/i18n/LocaleProvider";
import {
  dismissDigestPrompt,
  readDigestSettings,
  saveDigestPreference,
} from "@/features/account/notifications";

/**
 * Asking once whether Eraya may email somebody.
 *
 * ---------------------------------------------------------------------------
 * Why a prompt at all
 * ---------------------------------------------------------------------------
 * `activity_digest_default_optin` is false and stays false, so a member who is
 * never asked is never emailed. That is the right default and it is also the
 * reason the feature would otherwise do nothing: a preference buried in
 * Account -> Settings is a preference nobody finds. 183 unanswered interests do
 * not get answered by a toggle on a page the member has no reason to open.
 *
 * So the question is put in front of them, twice, in the two places where it is
 * about to be relevant: at the end of onboarding, and on the signed-in home.
 *
 * ---------------------------------------------------------------------------
 * The rules it has to keep
 * ---------------------------------------------------------------------------
 * **Nothing preselected.** Two buttons, neither chosen. A default here would be
 * a suggestion the member has to notice in order to disagree with, and the
 * suggestion would be "yes, email me" -- which is the consent nobody has given.
 *
 * **Declining and dismissing are different, and both are honoured.** "No
 * thanks" writes `activity_digest = false`, an explicit decline that nothing
 * overrides. The close button writes `digest_prompt_dismissed_at` and leaves
 * the preference null -- they have told us about the prompt, not about the
 * email. Collapsing the two would be the product answering a consent question
 * on somebody's behalf, in the direction nobody chose.
 *
 * **Asked once, then never again.** Both answers suppress it permanently; so
 * does any existing preference, including an unsubscribe. The gate below is
 * `preference === null && !promptDismissed`, so a member who unsubscribed by
 * email is never asked again by a prompt -- which would be the most irritating
 * possible way to lose somebody's trust.
 *
 * **Never blocks anything.** It is a card in the page flow with no overlay, no
 * modal and no focus trap. Ignoring it entirely is a supported outcome.
 *
 * ---------------------------------------------------------------------------
 * Why it fetches its own state
 * ---------------------------------------------------------------------------
 * It renders in a server component (the home page) and inside a client one
 * (the end of onboarding). Threading the state through both would mean the gate
 * existing in two places, and the gate is the part that must not be got wrong.
 * So it asks once on mount and renders nothing until it knows -- which also
 * means there is no flash of a prompt at somebody who already answered.
 *
 * ❗ `available: false` -- the migration not yet applied -- renders nothing.
 * Merging this deploys the website before the table exists, and a prompt whose
 * buttons cannot write is worse than no prompt.
 */
export function DigestOptInPrompt() {
  const t = useT();
  const [show, setShow] = useState(false);
  const [pending, setPending] = useState(false);
  const [answered, setAnswered] = useState<"yes" | "no" | null>(null);

  useEffect(() => {
    let live = true;
    void readDigestSettings().then((settings) => {
      if (!live) return;
      setShow(
        settings.available &&
          settings.preference === null &&
          !settings.promptDismissed,
      );
    });
    return () => {
      live = false;
    };
  }, []);

  if (!show) return null;

  async function choose(wanted: boolean) {
    if (pending) return;
    setPending(true);
    const result = await saveDigestPreference(wanted);
    setPending(false);
    // A failure leaves the card up rather than claiming an answer was recorded.
    if (result.ok) setAnswered(wanted ? "yes" : "no");
  }

  async function dismiss() {
    if (pending) return;
    setPending(true);
    await dismissDigestPrompt();
    setPending(false);
    // Gone either way: a dismissal that failed to persist will simply be asked
    // again next time, which is the harmless direction.
    setShow(false);
  }

  if (answered) {
    return (
      <section
        role="status"
        className="rounded-2xl border border-line p-5 text-[0.95rem] leading-relaxed text-ink-muted"
      >
        {answered === "yes"
          ? t("account.notifications.promptThanks")
          : t("account.notifications.promptDeclined")}
      </section>
    );
  }

  return (
    <section className="relative rounded-2xl border border-line p-5 sm:p-6">
      <button
        type="button"
        onClick={() => void dismiss()}
        disabled={pending}
        aria-label={t("account.notifications.promptDismiss")}
        className="absolute right-3 top-3 rounded-full p-1.5 text-ink-subtle transition-colors hover:text-ink"
      >
        <svg
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.6}
          strokeLinecap="round"
          aria-hidden="true"
          focusable="false"
          className="h-4 w-4"
        >
          <path d="M5 5l10 10M15 5L5 15" />
        </svg>
      </button>

      <h2 className="pr-8 text-name text-ink">
        {t("account.notifications.promptTitle")}
      </h2>
      <p className="mt-2 max-w-xl text-[0.95rem] leading-relaxed text-ink-muted">
        {t("account.notifications.promptBody")}
      </p>
      <p className="mt-2 max-w-xl text-[0.9rem] leading-relaxed text-ink-subtle">
        {t("account.notifications.note")}
      </p>

      <div className="mt-5 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void choose(true)}
          disabled={pending}
          className="rounded-full bg-ember px-4 py-2 text-[0.95rem] font-medium text-canvas transition-colors hover:bg-ember-strong disabled:opacity-60"
        >
          {t("account.notifications.promptAccept")}
        </button>
        <button
          type="button"
          onClick={() => void choose(false)}
          disabled={pending}
          className="rounded-full border border-line px-4 py-2 text-[0.95rem] font-medium text-ink-muted transition-colors hover:border-ink-subtle disabled:opacity-60"
        >
          {t("account.notifications.promptDecline")}
        </button>
      </div>
    </section>
  );
}
