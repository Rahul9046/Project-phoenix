"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { useT } from "@/features/i18n/LocaleProvider";
import { submitBetaFeedback } from "@/features/beta/actions";
import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_SEVERITIES,
  categoryKey,
  severityKey,
} from "@/features/beta/types";

/**
 * Where a tester writes down what is wrong.
 *
 * ---------------------------------------------------------------------------
 * The severity field has an explicit "not a problem" option
 * ---------------------------------------------------------------------------
 * A required severity turns every observation into a defect, and the most
 * useful thing a tester says is often not one -- "I did not understand what
 * this screen wanted" has no severity and is worth more than most crashes.
 * The empty option is first and selected, so saying nothing is the default.
 *
 * ---------------------------------------------------------------------------
 * The screenshot warning is above the file input, not below it
 * ---------------------------------------------------------------------------
 * Somebody who has already chosen a file has already taken the screenshot,
 * and a warning read at that point is a warning about work already done. It
 * is placed where it is read before the picker opens, which is the only
 * placement that can change what gets uploaded.
 *
 * ---------------------------------------------------------------------------
 * Twenty characters, counted in the browser and again in Postgres
 * ---------------------------------------------------------------------------
 * The counter here is so nobody writes four paragraphs and is then refused.
 * The constraint in the table is what actually holds, because this form is a
 * POST endpoint like any other.
 */
export function FeedbackForm({
  finalOpen,
  finalRequired,
  finalSubmitted,
  daysNeeded,
  disabled,
}: {
  finalOpen: boolean;
  finalRequired: boolean;
  finalSubmitted: boolean;
  daysNeeded: number;
  /** Past the deadline, or withdrawn. The form is replaced by a sentence. */
  disabled: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const formId = useId();
  const formRef = useRef<HTMLFormElement>(null);

  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [length, setLength] = useState(0);
  const [kind, setKind] = useState<"interim" | "final">("interim");

  const canSendFinal = finalRequired && finalOpen && !finalSubmitted;

  if (disabled) return null;

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError(null);
    setSent(false);

    startTransition(async () => {
      const result = await submitBetaFeedback(form);
      if (!result.ok) {
        setError(t(result.messageKey));
        return;
      }
      setSent(true);
      setLength(0);
      setKind("interim");
      formRef.current?.reset();
      router.refresh();
    });
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} className="mt-6 space-y-6">
      {/*
        The kind is a radio pair only while the final write-up is actually
        available. Before then there is one thing a tester can send, and
        offering a second disabled option is a smaller, more irritating version
        of the sentence underneath.
      */}
      {canSendFinal ? (
        <fieldset>
          <legend className="text-[0.95rem] font-medium text-ink">
            {t("beta.feedbackTitle")}
          </legend>
          <div className="mt-3 flex flex-wrap gap-2">
            {(
              [
                ["interim", "beta.feedbackKindInterim"],
                ["final", "beta.feedbackKindFinal"],
              ] as const
            ).map(([value, key]) => (
              <label
                key={value}
                className={`cursor-pointer rounded-full border px-4 py-2 text-[0.92rem] ${
                  kind === value
                    ? "border-ember bg-ember text-canvas"
                    : "border-line text-ink-muted hover:border-line-strong"
                }`}
              >
                <input
                  type="radio"
                  name="kind"
                  value={value}
                  checked={kind === value}
                  onChange={() => setKind(value)}
                  className="sr-only"
                />
                {t(key)}
              </label>
            ))}
          </div>
        </fieldset>
      ) : (
        <>
          <input type="hidden" name="kind" value="interim" />
          {finalRequired && !finalSubmitted ? (
            <p className="rounded-xl border border-line bg-sand px-4 py-3 text-sm leading-relaxed text-ink-muted">
              {t("beta.feedbackFinalLocked", { days: daysNeeded })}
            </p>
          ) : null}
        </>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label
            htmlFor={`${formId}-category`}
            className="block text-[0.95rem] font-medium text-ink"
          >
            {t("beta.feedbackCategory")}
          </label>
          <select
            id={`${formId}-category`}
            name="category"
            required
            defaultValue="other"
            className="mt-2 w-full rounded-xl border border-line bg-surface px-4 py-3 text-[1rem] text-ink outline-none focus:border-ink"
          >
            {FEEDBACK_CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {t(categoryKey(value))}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor={`${formId}-severity`}
            className="block text-[0.95rem] font-medium text-ink"
          >
            {t("beta.feedbackSeverity")}
          </label>
          <select
            id={`${formId}-severity`}
            name="severity"
            defaultValue=""
            className="mt-2 w-full rounded-xl border border-line bg-surface px-4 py-3 text-[1rem] text-ink outline-none focus:border-ink"
          >
            <option value="">{t("beta.feedbackSeverityNone")}</option>
            {FEEDBACK_SEVERITIES.map((value) => {
              const key = severityKey(value);
              return key ? (
                <option key={value} value={value}>
                  {t(key)}
                </option>
              ) : null;
            })}
          </select>
        </div>
      </div>

      <div>
        <label
          htmlFor={`${formId}-description`}
          className="block text-[0.95rem] font-medium text-ink"
        >
          {t("beta.feedbackDescription")}
        </label>
        <p className="mt-1.5 text-sm leading-relaxed text-ink-subtle">
          {t("beta.feedbackDescriptionHint")}
        </p>
        <textarea
          id={`${formId}-description`}
          name="description"
          required
          rows={5}
          minLength={20}
          maxLength={4000}
          onChange={(event) => setLength(event.target.value.trim().length)}
          className="mt-3 w-full rounded-xl border border-line bg-surface px-4 py-3 text-[1.02rem] leading-relaxed text-ink outline-none focus:border-ink"
        />
      </div>

      <div>
        <p className="rounded-xl border border-line bg-sand px-4 py-3 text-sm leading-relaxed text-ink-muted">
          {t("beta.feedbackScreenshotWarning")}
        </p>
        <label
          htmlFor={`${formId}-screenshot`}
          className="mt-3 block text-[0.95rem] font-medium text-ink"
        >
          {t("beta.feedbackScreenshot")}
        </label>
        <input
          id={`${formId}-screenshot`}
          name="screenshot"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="mt-2 block w-full text-sm text-ink-muted file:mr-4 file:rounded-full file:border file:border-line-strong file:bg-transparent file:px-4 file:py-2 file:text-sm file:text-ink"
        />
      </div>

      {error ? (
        <p role="alert" className="text-[0.95rem] leading-relaxed text-ember-text">
          {error}
        </p>
      ) : null}
      {sent ? (
        <p role="status" className="text-[0.95rem] leading-relaxed text-ink">
          {t("beta.feedbackSent")}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={pending || length < 20}
        className="inline-flex items-center justify-center rounded-full bg-ember px-7 py-3.5 text-base font-medium text-canvas transition-colors hover:bg-ember-strong disabled:cursor-not-allowed disabled:opacity-60"
      >
        {t("beta.feedbackSubmit")}
      </button>
    </form>
  );
}
