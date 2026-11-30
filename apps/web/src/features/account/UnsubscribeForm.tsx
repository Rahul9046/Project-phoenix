"use client";

import { useState } from "react";

import { unsubscribeByToken } from "@/features/account/unsubscribe";
import { useT } from "@/features/i18n/LocaleProvider";
import { Button } from "@/shared/ui/Button";
import { PrimaryButton } from "@/shared/ui/PrimaryButton";

/**
 * The button that does it, and the sentence afterwards.
 *
 * One state change, from a POST, so a mail client prefetching the page link
 * cannot unsubscribe anybody -- see `app/unsubscribe/page.tsx`.
 *
 * There is no failure branch, deliberately. `unsubscribeByToken` answers the
 * same way for a valid token, an unknown one and one already used, because a
 * page that distinguished them would be an oracle for testing whether an
 * account exists. A member clicking twice, or arriving from a link their mail
 * client already fetched, sees "done" both times, which is also simply true:
 * the state they asked for is the state they are in.
 *
 * A transport failure is the one case worth showing, and it shows as the
 * button not having worked rather than as a false "done" -- claiming somebody
 * is unsubscribed when the write never landed is the single worst outcome this
 * screen can produce.
 */
export function UnsubscribeForm({ token }: { token: string }) {
  const t = useT();
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function stop() {
    if (pending) return;
    setPending(true);
    setFailed(false);

    const ok = await unsubscribeByToken(token);

    setPending(false);
    if (ok) setDone(true);
    else setFailed(true);
  }

  if (done) {
    return (
      <div>
        <p className="text-[1.05rem] font-medium text-ink">{t("unsubscribe.doneTitle")}</p>
        <p className="mt-2 text-[1.05rem] leading-relaxed text-ink-muted">
          {t("unsubscribe.doneBody")}
        </p>
        <div className="mt-6">
          <Button href="/" variant="secondary">
            {t("unsubscribe.back")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <PrimaryButton type="button" onClick={() => void stop()} disabled={pending}>
        {t("unsubscribe.action")}
      </PrimaryButton>
      {failed ? (
        <p role="alert" className="mt-3 text-sm leading-relaxed text-ember-text">
          {t("auth.errors.generic")}
        </p>
      ) : null}
    </div>
  );
}
