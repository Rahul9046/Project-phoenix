"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { useT } from "@/features/i18n/LocaleProvider";
import { registerForBeta } from "@/features/beta/actions";

/**
 * The registration form: one address and four confirmations.
 *
 * ---------------------------------------------------------------------------
 * Why the confirmations are checkboxes and not a single "I agree"
 * ---------------------------------------------------------------------------
 * Each one is a different fact about a different thing, and bundling them
 * would make the record meaningless. The database stores all four and
 * constrains each to be true, so a row cannot exist for somebody who did not
 * say they were 18 -- and that is only worth anything if they were asked four
 * questions rather than shown one sentence with four clauses in it.
 *
 * The submit button is disabled until all four are ticked. That is a courtesy
 * and not a control: `beta_register` refuses the same combination, and a form
 * posted directly without any of them is refused in Postgres.
 *
 * ---------------------------------------------------------------------------
 * The terms version is a hidden field, deliberately
 * ---------------------------------------------------------------------------
 * It carries the version THIS PAGE rendered, so that a tab left open across a
 * terms change cannot record an acceptance of words nobody saw. The server
 * compares it to the campaign's own version and refuses a mismatch. It is the
 * one hidden input in the product that is load-bearing rather than
 * book-keeping.
 */
export function RegisterForm({
  email,
  termsVersion,
}: {
  /** The Eraya account address, shown so nobody types it in by mistake. */
  email: string | null;
  termsVersion: string;
}) {
  const t = useT();
  const router = useRouter();
  const formId = useId();

  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [ticks, setTicks] = useState({ android: false, adult: false, india: false, terms: false });

  const allTicked = ticks.android && ticks.adult && ticks.india && ticks.terms;

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError(null);

    startTransition(async () => {
      const result = await registerForBeta(form);
      if (!result.ok) {
        setError(t(result.messageKey));
        return;
      }
      /*
       * ❗ Both, and in this order.
       *
       * `push` moves them to `/beta-testers`, which is where their dashboard
       * now is. The first version of this called `refresh()` alone, on the
       * reasoning that the portal renders differently for a participant --
       * true, and irrelevant, because the person is standing on
       * `/beta-testers/register`. What it actually did was re-render the form
       * they had just submitted, with no confirmation and no sign anything
       * had happened. Found by filling the form in a browser; no type, lint
       * or build could have seen it.
       *
       * `refresh()` after it, because the portal's server components are
       * cached for this navigation and would otherwise render the state from
       * before the registration -- the landing page, again.
       */
      router.push("/beta-testers");
      router.refresh();
    });
  }

  return (
    <form onSubmit={onSubmit} className="mt-10 space-y-8">
      <input type="hidden" name="termsVersion" value={termsVersion} />

      <div>
        <p className="text-meta uppercase tracking-wide text-ink-subtle">
          {t("beta.accountLabel")}
        </p>
        <p className="mt-1 text-[1.02rem] text-ink">{email ?? "—"}</p>
      </div>

      <div>
        <label
          htmlFor={`${formId}-email`}
          className="block text-[0.95rem] font-medium text-ink"
        >
          {t("beta.playEmailLabel")}
        </label>
        <p className="mt-1.5 text-sm leading-relaxed text-ink-subtle">
          {t("beta.playEmailHint")}
        </p>
        <input
          id={`${formId}-email`}
          name="playEmail"
          type="email"
          required
          autoComplete="email"
          inputMode="email"
          spellCheck={false}
          className="mt-3 w-full rounded-xl border border-line bg-surface px-4 py-3 text-[1.02rem] text-ink outline-none focus:border-ink"
        />
      </div>

      <fieldset className="space-y-3">
        <legend className="sr-only">{t("beta.registerTitle")}</legend>

        {(
          [
            ["android", "beta.confirmAndroid"],
            ["adult", "beta.confirmAdult"],
            ["india", "beta.confirmIndia"],
            ["terms", "beta.confirmTerms"],
          ] as const
        ).map(([name, key]) => (
          <label
            key={name}
            className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-surface px-4 py-3"
          >
            <input
              type="checkbox"
              name={name}
              checked={ticks[name]}
              onChange={(event) =>
                setTicks((current) => ({ ...current, [name]: event.target.checked }))
              }
              className="mt-1 h-4 w-4 shrink-0 accent-[color:var(--color-ember,#b4461f)]"
            />
            <span className="text-[0.98rem] leading-relaxed text-ink-muted">
              {t(key)}
            </span>
          </label>
        ))}
      </fieldset>

      {error ? (
        <p role="alert" className="text-[0.95rem] leading-relaxed text-ember-text">
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={pending || !allTicked}
        className="inline-flex items-center justify-center gap-2 rounded-full bg-ember px-7 py-3.5 text-base font-medium text-canvas transition-colors hover:bg-ember-strong disabled:cursor-not-allowed disabled:opacity-60"
      >
        {t("beta.registerSubmit")}
      </button>
    </form>
  );
}
