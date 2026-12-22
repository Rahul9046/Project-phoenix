"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { useT } from "@/features/i18n/LocaleProvider";
import { withdrawFromBeta } from "@/features/beta/actions";

/**
 * Leaving the programme, from the dashboard.
 *
 * ---------------------------------------------------------------------------
 * Two clicks, and the second one tells the truth first
 * ---------------------------------------------------------------------------
 * The first click does nothing but open the explanation. The explanation is
 * not a "are you sure?" — it is the four specific consequences, because the
 * question somebody actually has is "what happens to the twelve months I am
 * nine days into earning", and a dialog that answers "this cannot be undone"
 * has answered a different question.
 *
 * What it says, and what the database does, match exactly:
 *
 *   · an unfinished reward stops being earnable — `ready_for_review` is false
 *     for a withdrawn participant
 *   · a reward already approved is kept — `beta_withdraw` does not touch
 *     `beta_rewards`
 *   · nothing is deleted, and the Eraya account is untouched
 *   · Google Play is not told, because Eraya cannot tell it
 *
 * ---------------------------------------------------------------------------
 * Deliberately quiet
 * ---------------------------------------------------------------------------
 * Bottom of the dashboard, no colour, no icon. A programme that puts its exit
 * next to its call to action is nagging; one that hides the exit is worse.
 * This is the same placement the account-deletion control uses.
 */
export function WithdrawPanel() {
  const t = useT();
  const router = useRouter();

  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function confirm() {
    setError(null);
    startTransition(async () => {
      // `true` is passed explicitly here and checked again in SQL. The
      // function refuses a call without it.
      const result = await withdrawFromBeta(true);
      if (!result.ok) {
        setError(t(result.messageKey));
        return;
      }
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <div className="mt-10 border-t border-line pt-8">
      {!open ? (
        <>
          <p className="text-[0.95rem] leading-relaxed text-ink-subtle">
            {t("beta.withdrawLede")}
          </p>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="mt-3 text-[0.95rem] text-ink-muted underline underline-offset-4"
          >
            {t("beta.withdrawCta")}
          </button>
        </>
      ) : (
        <div className="rounded-2xl border border-line bg-sand px-5 py-5">
          <p className="text-[1rem] font-medium text-ink">
            {t("beta.withdrawConfirmTitle")}
          </p>

          <ul className="mt-3 grid gap-2 pl-5">
            {[
              "beta.withdrawEffectUnfinished",
              "beta.withdrawEffectApproved",
              "beta.withdrawEffectNothingDeleted",
              "beta.withdrawEffectPlay",
            ].map((key) => (
              <li
                key={key}
                className="list-disc text-[0.95rem] leading-relaxed text-ink-muted"
              >
                {t(key as Parameters<typeof t>[0])}
              </li>
            ))}
          </ul>

          {error ? (
            <p role="alert" className="mt-4 text-[0.95rem] text-ember-text">
              {error}
            </p>
          ) : null}

          <div className="mt-5 flex flex-wrap items-center gap-4">
            <button
              type="button"
              disabled={pending}
              onClick={confirm}
              className="rounded-full border border-ember px-5 py-2 text-[0.95rem] text-ember-text disabled:opacity-50"
            >
              {t("beta.withdrawConfirmCta")}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                setOpen(false);
                setError(null);
              }}
              className="text-[0.95rem] text-ink-muted underline underline-offset-4"
            >
              {t("beta.withdrawCancel")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
