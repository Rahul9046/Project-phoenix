"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { useT } from "@/features/i18n/LocaleProvider";
import { reportBetaStep } from "@/features/beta/actions";

/**
 * "I have done this" — the participant's own report, and nothing more.
 *
 * It is a button rather than a checkbox because it cannot be un-ticked. The
 * install report starts the fourteen-day clock, and a control that looked
 * reversible would invite somebody to toggle it and silently restart their own
 * testing period. The server uses `coalesce`, so a second press changes
 * nothing; the UI should not imply otherwise.
 *
 * Once reported, the row above it says who said so and when. That wording is
 * the whole of promise 3 in the migration: this records a claim, and the
 * screen never upgrades a claim into a confirmation.
 */
export function StepButton({
  step,
  labelKey,
}: {
  step: "group_joined" | "enrolled" | "installed";
  labelKey:
    | "beta.markGroupJoined"
    | "beta.markEnrolled"
    | "beta.markInstalled";
}) {
  const t = useT();
  const router = useRouter();

  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function act() {
    setError(null);
    startTransition(async () => {
      const result = await reportBetaStep(step);
      if (!result.ok) {
        setError(t(result.messageKey));
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="mt-4">
      <button
        type="button"
        onClick={act}
        disabled={pending}
        className="inline-flex items-center justify-center rounded-full border border-line-strong bg-transparent px-5 py-2.5 text-[0.95rem] font-medium text-ink transition-colors hover:border-ink hover:bg-sand disabled:cursor-not-allowed disabled:opacity-60"
      >
        {t(labelKey)}
      </button>
      {error ? (
        <p role="alert" className="mt-2 text-sm text-ember-text">
          {error}
        </p>
      ) : null}
    </div>
  );
}
