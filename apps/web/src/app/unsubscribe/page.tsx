import type { Metadata } from "next";

import { UnsubscribeForm } from "@/features/account/UnsubscribeForm";
import { getT } from "@/features/i18n/server";
import { Container } from "@/shared/ui/Container";

/**
 * Stopping the email, without signing in.
 *
 * ---------------------------------------------------------------------------
 * Why this page exists at all
 * ---------------------------------------------------------------------------
 * Requiring a session to stop unwanted mail is the oldest dark pattern there
 * is, and it is also useless: the person who most wants out is the one least
 * likely to be signed in on the device they are reading the email on. So the
 * link in every digest lands here, carrying an unguessable per-member token,
 * and this page works for somebody who has never signed in on this browser.
 *
 * ---------------------------------------------------------------------------
 * ❗ A GET must not unsubscribe anybody
 * ---------------------------------------------------------------------------
 * Mail clients, link scanners and corporate security gateways prefetch URLs in
 * email. If merely fetching this address turned the setting off, members would
 * be unsubscribed by software they have never heard of, and would conclude the
 * product had lost their preference.
 *
 * So the state change is a POST, from the form below. The GET renders a
 * question. The one-click path required by RFC 8058 -- the "unsubscribe" button
 * a mail client draws itself -- is a separate POST-only endpoint at
 * `/api/unsubscribe`, which is what the `List-Unsubscribe-Post` header names.
 *
 * ---------------------------------------------------------------------------
 * Nothing is disclosed about the token
 * ---------------------------------------------------------------------------
 * The page renders identically for a valid token, an expired one, a mistyped
 * one and one belonging to a deleted account, and `unsubscribe_by_token` always
 * answers true for the same reason. A page that said "no such subscriber" would
 * turn the link into an oracle for testing whether a token -- and therefore an
 * account -- exists.
 */

export const metadata: Metadata = {
  title: "Unsubscribe",
  robots: { index: false, follow: false },
};

export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const [{ token }, t] = await Promise.all([searchParams, getT()]);
  const value = Array.isArray(token) ? token[0] : token;

  return (
    <main className="py-16">
      <Container>
        <div className="mx-auto max-w-prose">
          <h1 className="text-balance text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
            {t("unsubscribe.title")}
          </h1>
          <p className="mt-4 text-[1.05rem] leading-relaxed text-ink-muted">
            {t("unsubscribe.lede")}
          </p>
          <div className="mt-8">
            <UnsubscribeForm token={value ?? ""} />
          </div>
        </div>
      </Container>
    </main>
  );
}
