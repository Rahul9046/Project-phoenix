"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { DigestOptInPrompt } from "@/features/account/DigestOptInPrompt";
import { AuthLayout } from "@/features/auth/components/AuthLayout";
import { AuthLoading } from "@/features/auth/components/AuthLoading";
import { StartOverLink } from "@/features/auth/components/StartOverLink";
import { PrimaryButton } from "@/shared/ui/PrimaryButton";
import { secondaryButtonClasses } from "@/shared/ui/SecondaryButton";
import { completeOnboarding } from "@/features/auth/actions";

import { appRoutes } from "@/features/app-shell/nav";
import { authRoutes } from "@/features/auth/flow";
import { useAuthGuard } from "@/features/auth/useAuthGuard";
import {
  BETA_REGISTER_PATH,
  forgetBetaIntentInBrowser,
} from "@/features/beta/intent";
import { ErayaMark } from "@/shared/brand/Logo";
import { useT } from "@/features/i18n/LocaleProvider";

/**
 * The end of signup.
 *
 * Given more room and less furniture than any other screen in the flow: no
 * progress marks, no back link, no "account created" receipt. Someone has just
 * answered questions about a divorce or a death in order to try again, and the
 * moment is worth a breath.
 *
 * The mark appears here at a size it takes nowhere else in the product. It is
 * the approved lockup exactly as supplied — rounded square, solid ground, no
 * surrounding circle — used once, where the phoenix actually means what the page
 * is saying, rather than sprinkled through the app as decoration.
 */
export function CompleteScreen({
  betaReturn = false,
}: {
  /**
   * True when this person set out to register as a beta tester before they
   * were sent away to make an account. Read from a cookie on the server by
   * `app/(auth)/onboarding/complete/page.tsx`, so that this screen knows which
   * of its two endings it is before it paints anything.
   */
  betaReturn?: boolean;
} = {}) {
  const { session, allowed } = useAuthGuard(authRoutes.complete);
  if (!allowed) return <AuthLoading />;
  return (
    <Complete firstName={session.profile.firstName} betaReturn={betaReturn} />
  );
}

function Complete({
  firstName,
  betaReturn,
}: {
  firstName: string | null;
  betaReturn: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const [pending, setPending] = useState(false);

  /*
   * The stage is written here rather than by the last question, so somebody who
   * closes the tab on the languages screen is not silently marked complete --
   * and so the optional photo step still has somewhere to sit. It runs once, on
   * arrival.
   *
   * ❗ And, for somebody who came here on their way to the beta programme, the
   * write is what the redirect waits for. Leaving early would land them on
   * `/beta-testers/register` with a profile that does not yet say it is
   * finished, which is the same race the "Enter Eraya" button below documents
   * -- except that there would be no button press to blame it on.
   */
  useEffect(() => {
    void completeOnboarding().then(() => {
      if (betaReturn) {
        /*
         * Honoured, so forgotten. Before the navigation rather than after:
         * `replace` tears this component down and an effect that has not run
         * by then never runs at all.
         */
        forgetBetaIntentInBrowser();
        /*
         * `replace`, not `push`. The completion screen is not somewhere the
         * back button should return to -- it re-runs `completeOnboarding` and
         * redirects again, which is a loop a person cannot get out of except
         * by closing the tab.
         */
        router.replace(BETA_REGISTER_PATH);
        return;
      }
      router.refresh();
    });
  }, [betaReturn, router]);

  /*
   * On the way to the programme, so the welcome is not the point.
   *
   * Rendered instead of the full screen rather than behind it, because a
   * finished "You're ready" that is yanked away mid-sentence reads as a bug.
   * This says what is happening and is gone in the time the redirect takes.
   */
  if (betaReturn) {
    return (
      <AuthLayout>
        <div className="animate-rise text-center">
          <div className="flex justify-center">
            <ErayaMark className="h-20 w-20" />
          </div>

          <p className="mt-8 text-xs font-medium uppercase tracking-[0.22em] text-ember-text">
            {t("onboarding.complete.eyebrow")}
          </p>

          <h1 className="mt-5 text-heading text-ink">
            {firstName
              ? `You're ready, ${firstName}.`
              : t("onboarding.complete.title")}
          </h1>

          <p className="mx-auto mt-5 max-w-md text-lg leading-relaxed text-ink-muted">
            {t("onboarding.complete.betaReturning")}
          </p>
        </div>

        {/*
          A link, not only a redirect. The navigation above is a client-side
          one, and a browser with script half-loaded or a connection that
          stalls leaves somebody looking at a sentence with no way forward.
        */}
        <div className="mt-11 grid gap-3">
          <Link
            href={BETA_REGISTER_PATH}
            className={`${secondaryButtonClasses} w-full`}
          >
            {t("onboarding.complete.betaReturningCta")}
          </Link>
        </div>
      </AuthLayout>
    );
  }

  /*
   * Wait for that write before leaving.
   *
   * The signed-in shell sends an unfinished profile back to where it belongs,
   * which is this screen. So a link that navigates regardless means anybody who
   * reads the sentence quickly arrives at the shell before their profile says
   * they have finished, and is bounced straight back here -- the page twice,
   * looking as though the product has lost its place.
   *
   * Awaited rather than disabling the button: the write has almost always landed
   * by the time anyone presses, and on a slow connection a button that thinks
   * for a moment is better than one that cannot be pressed at all.
   */
  async function enter() {
    setPending(true);
    await completeOnboarding();
    router.push(appRoutes.home);
  }

  return (
    <AuthLayout>
      <div className="animate-rise text-center">
        <div className="flex justify-center">
          <ErayaMark className="h-20 w-20" />
        </div>

        <p className="mt-8 text-xs font-medium uppercase tracking-[0.22em] text-ember-text">
          {t("onboarding.complete.eyebrow")}
        </p>

        <h1 className="mt-5 text-heading text-ink">
          {firstName
            ? `You're ready, ${firstName}.`
            : t("onboarding.complete.title")}
        </h1>

        <p className="mx-auto mt-5 max-w-md text-lg leading-relaxed text-ink-muted">
          {t("onboarding.complete.lede")}
        </p>
      </div>

      {/*
        Asked here because this is the moment it is about to matter: the next
        thing that happens to this account is somebody expressing interest in
        it, and until now there was no way to say so.

        Below the welcome and above the buttons, so it is read rather than
        skipped past -- and it renders nothing at all if they have answered
        before, dismissed it before, or the migration is not yet applied. It
        never blocks: the buttons below work whether or not it is answered.
      */}
      <div className="mt-10">
        <DigestOptInPrompt />
      </div>

      {/*
        Two ways forward, and "not just yet" is a real one. A completion screen
        with a single insistent button treats leaving as a failure state; this is
        a product whose whole claim is that nothing is urgent.
      */}
      <div className="mt-11 grid gap-3">
        <PrimaryButton
          type="button"
          loading={pending}
          loadingLabel="Just a moment…"
          onClick={() => void enter()}
        >
          {t("onboarding.complete.cta")}
        </PrimaryButton>

        <Link href="/" className={`${secondaryButtonClasses} w-full`}>
          {t("onboarding.complete.secondaryCta")}
        </Link>
      </div>

      <p className="mt-9 text-center text-[0.95rem] text-ink-subtle">
        Not {firstName ?? "you"}? <StartOverLink label="Sign out" />
      </p>
    </AuthLayout>
  );
}
