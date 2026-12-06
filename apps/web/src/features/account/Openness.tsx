"use client";

import { useId, useState } from "react";

import { ErrorMessage } from "@/features/auth/components/ErrorMessage";
import { useT } from "@/features/i18n/LocaleProvider";
import { saveOpenness } from "@/features/account/openness-preference";

/**
 * Choosing whether to be introduced to never-married members.
 *
 * ---------------------------------------------------------------------------
 * Neither option is selected until the member answers
 * ---------------------------------------------------------------------------
 * The same rendering as `NotificationPreference` and the opposite of
 * `PhotoVisibility`, and the reason is the difference between describing the
 * present and taking a decision.
 *
 * A member's photographs ARE visible to eligible members right now, so showing
 * that option as selected is the truth. Nobody has decided anything about
 * never-married members, and preselecting "no" would be the product answering
 * for them -- which is precisely what "do not automatically opt existing
 * members in" rules out. It would also be unreadable later: there would be no
 * way to tell a member who declined from one who has never seen this panel,
 * which is the difference between asking once and nagging.
 *
 * ---------------------------------------------------------------------------
 * The two sentences under the options
 * ---------------------------------------------------------------------------
 * `opennessKept` is the one that stops this looking like a trap. Somebody
 * weighing "yes" needs to know that changing their mind later will not take
 * away a conversation they are in -- it will not, the rule has an explicit
 * exception for a connection that already exists -- and a member who reads that
 * only after it has happened has been treated badly either way.
 *
 * `opennessAppNotice` is the honest version of a limitation rather than a
 * marketing line. An Android build published before this feature compiles a
 * closed map from the relationship status to a label, so the server does not
 * send it never-married members at all. A member who opts in here and then
 * opens an older app sees no change, and would have no way at all to work out
 * why.
 */

export function Openness({ current }: { current: boolean | null }) {
  const t = useT();
  const groupId = useId();

  const [choice, setChoice] = useState<boolean | null>(current);
  const [pending, setPending] = useState<boolean | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const options = [
    {
      value: false,
      label: "eligibility.opennessClosed",
      hint: "eligibility.opennessClosedHint",
    },
    {
      value: true,
      label: "eligibility.opennessOpen",
      hint: "eligibility.opennessOpenHint",
    },
  ] as const;

  async function choose(wanted: boolean) {
    if (pending !== null || wanted === choice) return;

    setPending(wanted);
    setError(null);
    setSaved(false);

    const result = await saveOpenness(wanted);

    setPending(null);
    if (!result.ok) {
      /*
       * The previous selection stays on screen. Moving it and then failing
       * would leave somebody believing they had opened up -- or closed down --
       * when the database still holds the other answer.
       */
      setError(t("eligibility.opennessFailed"));
      return;
    }

    setChoice(wanted);
    setSaved(true);
  }

  return (
    <div>
      <p className="mt-1 text-[0.95rem] leading-relaxed text-ink-muted">
        {t("eligibility.opennessLede")}
      </p>

      <div
        role="radiogroup"
        aria-label={t("eligibility.opennessGroupLabel")}
        id={groupId}
        className="mt-4 grid gap-2.5"
      >
        {options.map((option) => {
          const selected = choice === option.value;
          return (
            <button
              key={String(option.value)}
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

      <p className="mt-4 text-[0.9rem] leading-relaxed text-ink-subtle">
        {t("eligibility.opennessKept")}
      </p>
      <p className="mt-2 text-[0.9rem] leading-relaxed text-ink-subtle">
        {t("eligibility.opennessAppNotice")}
      </p>

      {saved ? (
        <p role="status" className="mt-3 text-[0.9rem] text-ink-muted">
          {t("eligibility.opennessSaved")}
        </p>
      ) : null}

      {error ? <ErrorMessage className="mt-3">{error}</ErrorMessage> : null}
    </div>
  );
}
