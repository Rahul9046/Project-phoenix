"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { useT } from "@/features/i18n/LocaleProvider";
import { registerForBeta } from "@/features/beta/actions";
import { playEmailPrefill } from "@/features/beta/play-email";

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

  /*
   * The Eraya address, pre-filled, for the one reason that it is usually
   * right and retyping it is how people typo it.
   *
   * ❗ State and `value`, not `defaultValue`. An uncontrolled input with a
   * `defaultValue` is the smaller change and it breaks in a way that is hard
   * to see: the hint below needs to know whether what is in the box is still
   * the pre-filled address or something the person has typed, and an
   * uncontrolled input cannot tell it. The difference matters because
   * "we have filled this in from your Eraya account" is a false sentence to
   * leave on the screen once somebody has replaced it.
   *
   * Empty when the account has no usable address -- a phone sign-up -- in
   * which case the field is simply blank and required, as it always was.
   */
  const prefill = playEmailPrefill(email);
  const [playEmail, setPlayEmail] = useState(prefill);
  const showingPrefill = prefill !== "" && playEmail === prefill;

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
          value={playEmail}
          onChange={(event) => setPlayEmail(event.target.value)}
          aria-describedby={`${formId}-email-help`}
          className="mt-3 w-full rounded-xl border border-line bg-surface px-4 py-3 text-[1.02rem] text-ink outline-none focus:border-ink"
        />

        <div id={`${formId}-email-help`} className="mt-3 space-y-3">
          {/*
            ❗ Shown only while the box still holds what we put in it.

            The sentence is about the pre-fill, and once somebody has typed
            their own address it is describing something that is no longer on
            the screen. It also carries the correction that matters most here:
            Eraya has not checked this against Google Play and cannot. A
            pre-filled field looks like a verified one, and the only thing
            standing between those two readings is this line.
          */}
          {showingPrefill ? (
            <p className="rounded-xl border border-line bg-sand px-4 py-3 text-sm leading-relaxed text-ink-muted">
              {t("beta.playEmailPrefilled")}
            </p>
          ) : null}

          {/*
            How to find out which Google account the Play Store is actually
            signed in to. Three steps, on the page, rather than "check your
            Play Store account" -- which is the instruction everybody has
            already read and nobody has followed.
          */}
          <div className="rounded-xl border border-line bg-surface px-4 py-3">
            <p className="text-sm font-medium text-ink">
              {t("beta.playEmailFindTitle")}
            </p>
            <ol className="mt-2 grid gap-1 pl-5">
              {[
                t("beta.playEmailFindStep1"),
                t("beta.playEmailFindStep2"),
                t("beta.playEmailFindStep3"),
              ].map((step) => (
                <li
                  key={step}
                  className="list-decimal text-sm leading-relaxed text-ink-muted"
                >
                  {step}
                </li>
              ))}
            </ol>
          </div>

          {/*
            The same-account rule, stated before registration rather than only
            on the dashboard afterwards.

            It is the one mistake that breaks the whole journey silently:
            Google matches the tester list by account, so somebody who joins
            the group as one person and opens Play as another is simply not a
            tester, and the only symptom is a store page saying the app is
            unavailable. The dashboard says this too, and by then the address
            is already recorded.
          */}
          <p className="rounded-xl border border-line bg-sand px-4 py-3 text-sm leading-relaxed text-ink-muted">
            {t("beta.playEmailSameAccount")}
          </p>
        </div>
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
