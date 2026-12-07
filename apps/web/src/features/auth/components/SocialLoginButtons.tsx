"use client";

import { useState } from "react";

import { ErrorMessage } from "@/features/auth/components/ErrorMessage";
import { ProviderIcon } from "@/features/auth/components/ProviderIcon";
import { PrimaryButton } from "@/shared/ui/PrimaryButton";
import { SecondaryButton } from "@/shared/ui/SecondaryButton";
import type { TranslationKey } from "@eraya/i18n";

import { useT } from "@/features/i18n/LocaleProvider";

const providerLabelKeys: Record<string, TranslationKey> = {
  google: "auth.providers.google",
  apple: "auth.providers.apple",
  facebook: "auth.providers.facebook",
};
import { useAuth } from "@/features/auth/AuthSessionProvider";
import { describeAuthError } from "@/features/auth/describeAuthError";
import type { SocialProviderId } from "@/features/auth/types";

// Which providers to offer is decided by the server from Supabase's own
// settings — see lib/data/auth-settings.ts for why it cannot be hardcoded.

/**
 * Google, Apple and Facebook, in that order.
 *
 * `signInWithSocial` hands off to Supabase OAuth: the browser navigates away to
 * the provider and comes back through /auth/callback, which establishes the
 * session. `pending` therefore never clears on success — the page is already
 * leaving — and only resets when the hand-off itself fails.
 *
 * ---------------------------------------------------------------------------
 * The first provider can wear the primary skin, and on signup it does
 * ---------------------------------------------------------------------------
 * Measured on 2026-12-06, over 128 members:
 *
 *     Google   92 signups, 82 completed onboarding   89.1%
 *     Email    36 signups, 20 completed onboarding   55.6%
 *
 * 34 points, and 19 of the 26 accounts that never finished came in by email.
 * Ten of those never confirmed an address and six of the ten addresses
 * hard-bounced -- the mailbox does not exist.
 *
 * So the better path is made to look like the better path. ❗ Emphasis only:
 * email is still here, still one tap, still in the same place, and nothing
 * about the email flow is removed or made harder. A product that hides the way
 * in that does not require a Google account is a product that has decided who
 * is allowed to join.
 */
export function SocialLoginButtons({
  providers,
  emphasiseFirst = false,
}: {
  providers: readonly SocialProviderId[];
  /**
   * Draws the first provider in the primary skin, with a line under the set
   * saying why. Set on signup, where the conversion gap is; left off on login,
   * where somebody already knows which door they came through and being
   * nudged towards a different one is only confusing.
   */
  emphasiseFirst?: boolean;
}) {
  const t = useT();
  const { signInWithSocial } = useAuth();
  const [pending, setPending] = useState<SocialProviderId | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handle(provider: SocialProviderId) {
    if (pending) return;
    setPending(provider);
    setError(null);
    try {
      await signInWithSocial(provider);
      // On success the browser is already leaving for the provider. `pending`
      // stays set so nothing can be pressed during the hand-off; the session
      // is established afterwards by /auth/callback.
    } catch (cause) {
      setError(describeAuthError(cause));
      setPending(null);
    }
  }

  return (
    <div>
      <div className="grid gap-3">
        {providers.map((provider, index) => {
          const Button =
            emphasiseFirst && index === 0 ? PrimaryButton : SecondaryButton;

          return (
            <Button
              key={provider}
              onClick={() => handle(provider)}
              loading={pending === provider}
              loadingLabel={t("auth.providers.connecting")}
              // Pressing one provider should not let you start another.
              disabled={pending !== null && pending !== provider}
            >
              <ProviderIcon provider={provider} />
              {t(providerLabelKeys[provider])}
            </Button>
          );
        })}
      </div>

      {/*
        Why it is first, rather than only that it is first.

        An emphasised button with no explanation reads as the product preferring
        something for its own reasons. This says what it is actually offering:
        one tap and no code to wait for -- which is the real difference for
        somebody on a phone with a slow inbox.
      */}
      {emphasiseFirst ? (
        <p className="mt-3 text-center text-[0.9rem] leading-relaxed text-ink-subtle">
          {t("auth.providers.googleHint")}
        </p>
      ) : null}

      {error ? <ErrorMessage className="mt-4">{error}</ErrorMessage> : null}
    </div>
  );
}
