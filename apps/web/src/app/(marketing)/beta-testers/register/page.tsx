import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { loadAuthSession } from "@/features/auth/load-session";
import { loadMyStatus, loadPublicCampaign } from "@/features/beta/data";
import { BetaIntentCookie } from "@/features/beta/IntentCookie";
import { RegisterForm } from "@/features/beta/RegisterForm";
import { BetaSourceCookie } from "@/features/beta/SourceCookie";
import { normaliseSource } from "@/features/beta/source";
import { getT } from "@/features/i18n/server";
import { Button } from "@/shared/ui/Button";
import { Container } from "@/shared/ui/Container";

/**
 * The registration form, on its own page.
 *
 * ---------------------------------------------------------------------------
 * Why this is not behind the proxy's auth guard
 * ---------------------------------------------------------------------------
 * `PROTECTED_PREFIXES` would send a signed-out visitor to `/login`, and the
 * proxy clears the query string when it redirects -- so there is nowhere to
 * put a return address and the person lands in the signed-in product with no
 * idea how to get back to a campaign they were two clicks from joining.
 *
 * Widening the auth flow to carry a return path is a change to the most
 * safety-critical routing in the product, for one campaign page. So instead
 * this page renders its own signed-out state: it explains that an account is
 * needed, offers both doors, and names the address to come back to. Nothing
 * about the existing auth flow is touched.
 *
 * ❗ The recruitment source survives that detour on a cookie rather than on
 * the URL, for exactly the same reason -- see `features/beta/source.ts`. The
 * `?source=` here is only for somebody who arrives at the form directly.
 *
 * ---------------------------------------------------------------------------
 * Every refusal here is a courtesy; the server refuses again
 * ---------------------------------------------------------------------------
 * The redirects below spare somebody a form they cannot submit. They are not
 * the control: `beta_register` checks the campaign status, the window, the
 * confirmations, the terms version, the participant limit and the account's
 * standing, under a row lock, and a POST straight at the server action is
 * refused by exactly the same rules.
 */

export const metadata: Metadata = {
  title: "Register as a beta tester",
  // A form, not a destination. `/beta-testers` is the page worth finding.
  robots: { index: false, follow: true },
};

export default async function BetaRegisterPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = await getT();

  const [campaign, session, params] = await Promise.all([
    loadPublicCampaign(),
    loadAuthSession(),
    searchParams,
  ]);

  const rawSource = params.source;
  const source = normaliseSource(
    Array.isArray(rawSource) ? rawSource[0] : rawSource,
  );

  /*
   * No campaign, or one that is not taking registrations. Back to
   * `/beta-testers`, which can explain which of the five states it is in --
   * this page cannot, and a form with an apology on it is worse than the page
   * that has the dates on it.
   */
  if (!campaign || campaign.phase !== "open") redirect("/beta-testers");

  /*
   * Somebody who has already registered has no form to fill in. Sending them
   * to `/beta-testers` puts them on their dashboard rather than in front of a
   * form `beta_register` would refuse with "you are already registered" --
   * which is true, unhelpful, and looks like a failure.
   *
   * Read through `loadMyStatus` rather than a second query: it is memoised for
   * this request and the portal is about to use it anyway.
   */
  if (session.user) {
    const status = await loadMyStatus();
    if (status?.participant) redirect("/beta-testers");
  }

  if (!session.user) {
    return (
      <Container>
        {source ? <BetaSourceCookie source={source} /> : null}

        {/*
          The two buttons below lead out of the programme and into the auth
          flow, and until this cookie existed nothing led back. Written here
          rather than on the buttons so that it is set even for somebody who
          reaches `/login` by some other route from this page -- the browser
          back button, a bookmark, a link they typed.
        */}
        <BetaIntentCookie />

        <div className="max-w-xl py-20 sm:py-28">
          <h1 className="text-title text-ink">
            {t("beta.registerNeedAccountTitle")}
          </h1>
          <p className="mt-5 text-lg leading-relaxed text-ink-muted">
            {t("beta.registerNeedAccountBody")}
          </p>
          <p className="mt-4 text-[0.98rem] leading-relaxed text-ink-subtle">
            {t("beta.signedOutNote")}
          </p>

          <div className="mt-10 flex flex-wrap items-center gap-4">
            <Button href="/signup" size="lg">
              {t("beta.createAccount")}
            </Button>
            <Link
              href="/login"
              className="text-[0.98rem] text-ember-text underline underline-offset-4"
            >
              {t("beta.signIn")}
            </Link>
          </div>

          <p className="mt-10">
            <Link
              href="/beta-testers"
              className="text-[0.95rem] text-ink-subtle underline underline-offset-4"
            >
              {t("beta.registerBack")}
            </Link>
          </p>
        </div>
      </Container>
    );
  }

  return (
    <Container>
      {source ? <BetaSourceCookie source={source} /> : null}
      <div className="max-w-xl py-20 sm:py-24">
        <h1 className="text-title text-ink">{t("beta.registerTitle")}</h1>
        <p className="mt-5 text-lg leading-relaxed text-ink-muted">
          {t("beta.registerLede")}
        </p>

        <RegisterForm
          email={session.user.email}
          /*
           * The campaign's version, not the package constant. They are the
           * same today and will not be the first time the terms are amended
           * without the campaign being moved onto the new wording -- and it is
           * the campaign's version a registration is recorded against.
           */
          termsVersion={campaign.termsVersion}
        />

        <p className="mt-8 text-[0.95rem] leading-relaxed text-ink-subtle">
          {t("beta.privacyNote")}
        </p>

        <p className="mt-6">
          <Link
            href="/beta-testers#terms"
            className="text-[0.95rem] text-ember-text underline underline-offset-4"
          >
            {t("beta.termsTitle")}
          </Link>
        </p>

        <p className="mt-10">
          <Link
            href="/beta-testers"
            className="text-[0.95rem] text-ink-subtle underline underline-offset-4"
          >
            {t("beta.registerBack")}
          </Link>
        </p>
      </div>
    </Container>
  );
}
