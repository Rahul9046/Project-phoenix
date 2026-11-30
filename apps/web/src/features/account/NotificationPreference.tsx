"use client";

import { useId, useState } from "react";

import { ErrorMessage } from "@/features/auth/components/ErrorMessage";
import { useT } from "@/features/i18n/LocaleProvider";
import {
  type DigestPreference,
  saveDigestPreference,
} from "@/features/account/notifications";

/**
 * Turning the activity email on, or off again.
 *
 * ---------------------------------------------------------------------------
 * Nothing is preselected when the member has never been asked
 * ---------------------------------------------------------------------------
 * The same rule the religion field follows, for the same reason. A default
 * here would be a suggestion the member has to notice in order to disagree
 * with -- and the suggestion would be "yes, email me", which is precisely the
 * consent nobody has given. So a null preference renders as two unchosen
 * options and the panel reads as an offer rather than as a setting that is
 * already doing something.
 *
 * Two explicit choices rather than a single checkbox, because a checkbox has no
 * way to look un-answered. An unchecked box says "off", which is a claim about
 * a decision the member has not made.
 *
 * ---------------------------------------------------------------------------
 * The note is not decoration
 * ---------------------------------------------------------------------------
 * Somebody deciding whether to let a product like this into their inbox is
 * really asking what a person looking over their shoulder would see. So the
 * panel says, before they choose, that the email names nobody, carries no
 * photograph and never quotes anything anybody wrote. That is a promise the
 * copy keeps and `digest-copy.test.ts` enforces.
 */
export function NotificationPreference({ current }: { current: DigestPreference }) {
  const t = useT();
  const groupId = useId();

  const [choice, setChoice] = useState<DigestPreference>(current);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function choose(wanted: boolean) {
    if (pending || wanted === choice) return;

    setPending(true);
    setError(null);
    setSaved(false);

    const result = await saveDigestPreference(wanted);

    setPending(false);
    if (!result.ok) {
      // The old value stays on screen. Showing the new one and then failing
      // would leave somebody believing they had unsubscribed.
      setError(t("account.notifications.failed"));
      return;
    }

    setChoice(wanted);
    setSaved(true);
  }

  return (
    <div>
      <p className="mt-1 text-[0.95rem] leading-relaxed text-ink-muted">
        {t("account.notifications.lede")}
      </p>
      <p className="mt-2 text-[0.9rem] leading-relaxed text-ink-subtle">
        {t("account.notifications.note")}
      </p>

      <div
        role="radiogroup"
        aria-label={t("account.notifications.toggleLabel")}
        id={groupId}
        className="mt-4 flex flex-wrap gap-2"
      >
        {([true, false] as const).map((value) => {
          const selected = choice === value;
          return (
            <button
              key={String(value)}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={pending}
              onClick={() => void choose(value)}
              className={[
                "rounded-full border px-4 py-2 text-[0.95rem] font-medium transition-colors",
                selected
                  ? "border-ember-strong bg-ember-tint text-ember-text"
                  : "border-line text-ink-muted hover:border-ink-subtle",
                pending ? "opacity-60" : "",
              ].join(" ")}
            >
              {value ? t("account.notifications.on") : t("account.notifications.off")}
            </button>
          );
        })}
      </div>

      {saved ? (
        <p role="status" className="mt-3 text-[0.9rem] text-ink-muted">
          {t("account.notifications.saved")}
        </p>
      ) : null}

      {error ? <ErrorMessage className="mt-3">{error}</ErrorMessage> : null}
    </div>
  );
}
