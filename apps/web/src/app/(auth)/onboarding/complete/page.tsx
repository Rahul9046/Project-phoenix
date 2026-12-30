import type { Metadata } from "next";
import { cookies } from "next/headers";

import { CompleteScreen } from "@/features/auth/screens/CompleteScreen";
import { BETA_INTENT_COOKIE, normaliseBetaIntent } from "@/features/beta/intent";

export const metadata: Metadata = {
  title: "You're all set",
  robots: { index: false, follow: false },
};

/**
 * The last screen of the auth flow, and so the one place every journey meets.
 *
 * A new account that signed up with Google, one that typed a code from an
 * email, one that abandoned onboarding on the city question and came back a
 * day later: all of them arrive here. That is why the beta programme's return
 * is honoured here rather than in each of the ways in -- one intercept
 * instead of five, on a screen whose whole job is "what happens next".
 *
 * The cookie is read on the server so the screen knows at its first render
 * which of its two endings it is, and there is no flash of "Enter Eraya"
 * before a redirect. Clearing it is the client's job, because a Server
 * Component cannot write a cookie; `forgetBetaIntentInBrowser` does it at the
 * moment the redirect is taken.
 *
 * ❗ `normaliseBetaIntent` and not a truthiness check. The value arrives from
 * a browser and is matched against the one word the product wrote, so that a
 * cookie somebody edited by hand is treated as no cookie at all.
 */
export default async function CompletePage() {
  const jar = await cookies();
  const betaIntent = normaliseBetaIntent(jar.get(BETA_INTENT_COOKIE)?.value);

  return <CompleteScreen betaReturn={betaIntent !== null} />;
}
