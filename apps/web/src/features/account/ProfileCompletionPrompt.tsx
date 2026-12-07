"use client";

import Link from "next/link";
import { useState } from "react";

import {
  COMPLETENESS_KEYS,
  type CompletenessItem,
} from "@eraya/completeness";
import type { TranslationKey } from "@eraya/i18n";

import { dismissProfilePrompt } from "@/features/account/profile-prompt";
import { appRoutes } from "@/features/app-shell/nav";
import { useT } from "@/features/i18n/LocaleProvider";
import { secondaryButtonClasses } from "@/shared/ui/SecondaryButton";

/**
 * One nudge about a profile, closeable for good.
 *
 * ---------------------------------------------------------------------------
 * Deliberately not a progress ring
 * ---------------------------------------------------------------------------
 * No percentage, no "3 of 5", no meter. A score on a person's profile turns
 * "tell us about yourself" into a chore with a mark out of ten, and the number
 * is never quite full because there is always one more field -- which is the
 * point of the pattern everywhere it is used, and the reason it is not used
 * here. Eraya's members are rebuilding after a divorce or a death; the last
 * thing that should happen when they open this is being graded.
 *
 * So it names what is still open to them, in a sentence, and says plainly that
 * none of it is required. The app's home screen says the same thing in the same
 * words -- both read `@eraya/completeness` and both render
 * `completeness.*.label`, so neither can invent its own list.
 *
 * ---------------------------------------------------------------------------
 * When it does not appear
 * ---------------------------------------------------------------------------
 * Nothing missing; already dismissed; or the only outstanding item is a
 * photograph waiting to be reviewed. That last one is the case worth naming: 9
 * members in production have uploaded a photograph that nobody can see yet, and
 * asking them for a photograph would be the product losing track of what it was
 * given. They get the reassurance line instead, and no ask.
 *
 * ---------------------------------------------------------------------------
 * "Later" means never, and says so by behaving that way
 * ---------------------------------------------------------------------------
 * The dismissal is written to the database, so closing it here closes it on the
 * phone too. The card goes whether or not that write lands: a dismissal that
 * failed to persist is asked again next time, which is the harmless direction.
 */
export function ProfileCompletionPrompt({
  missing,
  awaiting,
}: {
  missing: readonly CompletenessItem[];
  awaiting: readonly CompletenessItem[];
}) {
  const t = useT();
  const [closed, setClosed] = useState(false);
  const [pending, setPending] = useState(false);

  const waitingOnPhoto = awaiting.includes("photo");

  // A photograph in the queue is worth one quiet line even when there is
  // nothing to ask for -- it is the answer to "where did my picture go".
  if (closed || (missing.length === 0 && !waitingOnPhoto)) return null;

  async function close() {
    if (pending) return;
    setPending(true);
    await dismissProfilePrompt();
    setPending(false);
    setClosed(true);
  }

  const labels = missing.map((item) =>
    t(COMPLETENESS_KEYS[item].label as TranslationKey),
  );

  return (
    <section className="rounded-2xl border border-line p-5 sm:p-6">
      <h2 className="text-name text-ink">{t("home.completionTitle")}</h2>

      {missing.length > 0 ? (
        <p className="mt-2 max-w-xl text-[0.95rem] leading-relaxed text-ink-muted">
          {missing.length === 1
            ? t("completeness.oneLeft", { item: labels[0] as string })
            : /*
               * The separator is punctuation and is not a translated string. A
               * key whose value is ", " is an empty value to every tool that
               * trims before checking, including `npm run i18n:check`.
               */
              t("completeness.fewLeft", { items: labels.join(", ") })}
        </p>
      ) : null}

      {waitingOnPhoto ? (
        <p className="mt-2 max-w-xl text-[0.9rem] leading-relaxed text-ink-subtle">
          {t("completeness.photoWaiting")}
        </p>
      ) : null}

      <p className="mt-2 max-w-xl text-[0.9rem] leading-relaxed text-ink-subtle">
        {t("home.completionBody")}
      </p>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        {missing.length > 0 ? (
          <Link href={appRoutes.account} className={secondaryButtonClasses}>
            {t("home.promptCta")}
          </Link>
        ) : null}
        <button
          type="button"
          onClick={() => void close()}
          disabled={pending}
          className="rounded-full px-3 py-2 text-[0.95rem] font-medium text-ink-subtle underline underline-offset-4 transition-colors hover:text-ink disabled:opacity-60"
        >
          {t("home.promptLater")}
        </button>
      </div>
    </section>
  );
}
