"use client";

import { useId, useState } from "react";

import { ErrorMessage } from "@/features/auth/components/ErrorMessage";
import { useT } from "@/features/i18n/LocaleProvider";
import {
  type PhotoVisibility as Choice,
  savePhotoVisibility,
} from "@/features/account/photo-privacy";

/**
 * Choosing who sees your photographs.
 *
 * ---------------------------------------------------------------------------
 * Two full sentences, and one of them is always selected
 * ---------------------------------------------------------------------------
 * The opposite of `NotificationPreference`, deliberately, and the difference is
 * worth stating because the two panels sit two screens apart.
 *
 * The digest renders nothing as selected until a member answers, because
 * emailing somebody who has not consented is a thing done TO them, and a
 * preselected "yes" would be the product answering a consent question on their
 * behalf. This setting is not consent -- it is a description of what is
 * currently true. A member's photographs are visible to eligible members right
 * now, whether or not they have ever opened this screen, so showing neither
 * option selected would be the panel lying about the present.
 *
 * Each option carries a hint beneath it rather than a label alone. Somebody
 * reading this is trying to answer "what will strangers see", and
 * "connections only" does not tell them whether sending interest counts. The
 * hint says it does not — on either side — because that is the question, and a
 * privacy control that leaves its central question to be discovered is not a
 * privacy control.
 *
 * ---------------------------------------------------------------------------
 * The delay note is not decoration
 * ---------------------------------------------------------------------------
 * A photograph somebody has already loaded stays on their screen until the
 * signed URL expires, and nothing can recall an image that is already on a
 * device. That is said here, in the words of the screen, rather than left in a
 * migration comment — because the member deciding to restrict their
 * photographs is the one person who needs to know it, and a privacy screen that
 * promises more than the system delivers is the worst kind of wrong.
 */

const OPTIONS = [
  {
    value: "eligible_members",
    label: "photos.visibility.eligibleMembers",
    hint: "photos.visibility.eligibleMembersHint",
  },
  {
    value: "connections_only",
    label: "photos.visibility.connectionsOnly",
    hint: "photos.visibility.connectionsOnlyHint",
  },
] as const satisfies readonly { value: Choice; label: string; hint: string }[];

export function PhotoVisibility({ current }: { current: Choice }) {
  const t = useT();
  const groupId = useId();

  const [choice, setChoice] = useState<Choice>(current);
  const [pending, setPending] = useState<Choice | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function choose(wanted: Choice) {
    if (pending || wanted === choice) return;

    setPending(wanted);
    setError(null);
    setSaved(false);

    const result = await savePhotoVisibility(wanted);

    setPending(null);
    if (!result.ok) {
      /*
       * The old value stays on screen. Moving the selection and then failing
       * would leave somebody believing they had restricted their photographs
       * when every eligible member can still see them -- which is the one
       * failure on this panel that could actually hurt.
       */
      setError(t("photos.visibility.failed"));
      return;
    }

    setChoice(wanted);
    setSaved(true);
  }

  return (
    <div>
      <p className="mt-1 text-[0.95rem] leading-relaxed text-ink-muted">
        {t("photos.visibility.lede")}
      </p>

      <div
        role="radiogroup"
        aria-label={t("photos.visibility.groupLabel")}
        id={groupId}
        className="mt-4 grid gap-2.5"
      >
        {OPTIONS.map((option) => {
          const selected = choice === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={pending !== null}
              onClick={() => void choose(option.value)}
              className={[
                "rounded-2xl border px-4 py-3.5 text-left transition-colors",
                selected
                  ? "border-ember-strong bg-ember-tint"
                  : "border-line hover:border-ink-subtle",
                pending !== null && pending !== option.value ? "opacity-60" : "",
              ].join(" ")}
            >
              <span
                className={`block text-[0.95rem] font-medium ${
                  selected ? "text-ember-text" : "text-ink"
                }`}
              >
                {t(option.label)}
              </span>
              <span className="mt-1 block text-[0.9rem] leading-relaxed text-ink-muted">
                {t(option.hint)}
              </span>
            </button>
          );
        })}
      </div>

      {/*
        Always shown, and not only after a change. Somebody weighing whether to
        restrict their photographs needs this before they decide, not as an
        apology afterwards.
      */}
      <p className="mt-4 text-[0.9rem] leading-relaxed text-ink-subtle">
        {t("photos.visibility.delay")}
      </p>

      {saved ? (
        <p role="status" className="mt-3 text-[0.9rem] text-ink-muted">
          {t("photos.visibility.saved")}
        </p>
      ) : null}

      {error ? <ErrorMessage className="mt-3">{error}</ErrorMessage> : null}
    </div>
  );
}
