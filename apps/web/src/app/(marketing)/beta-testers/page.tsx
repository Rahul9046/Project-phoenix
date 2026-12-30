import type { Metadata } from "next";

import { BetaDashboard } from "@/features/beta/Dashboard";
import { BetaIntentCookie } from "@/features/beta/IntentCookie";
import { BetaLanding } from "@/features/beta/Landing";
import { BetaSourceCookie } from "@/features/beta/SourceCookie";
import {
  loadAnnouncements,
  loadMyFeedback,
  loadMyStatus,
  loadPublicCampaign,
} from "@/features/beta/data";
import { normaliseSource } from "@/features/beta/source";
import { loadAuthSession } from "@/features/auth/load-session";

/**
 * `/beta-testers` — the recruiting page and the tester's dashboard, at one
 * address.
 *
 * ---------------------------------------------------------------------------
 * ❗ Why not `/beta`
 * ---------------------------------------------------------------------------
 * Because `/beta` already means something. It was the Android download page
 * while the app was offered to testers, it has 308'd to `/download` since the
 * app went public, and that redirect is kept because the address is in
 * Instagram bios, WhatsApp messages and browser histories nobody can go back
 * and edit. The first draft of this feature took the address anyway; the cost
 * was that everybody following an old download link would arrive at a
 * fourteen-day testing commitment.
 *
 * A URL is cheap and a promise is not, so the programme moved and the
 * redirect stayed. `app/beta/page.tsx` carries the same note from the other
 * side.
 *
 * ---------------------------------------------------------------------------
 * One address, two pages
 * ---------------------------------------------------------------------------
 * A registered participant sees the landing page AND their dashboard below
 * it; everybody else sees the landing page alone. Not a redirect to
 * `/beta-testers/dashboard`, because the dates, the requirements and the
 * terms are things a participant looks up mid-programme, and sending them
 * somewhere else to find them is how a portal stops being the place people
 * go.
 *
 * ---------------------------------------------------------------------------
 * `?source=` is a recruitment label, nothing more
 * ---------------------------------------------------------------------------
 * `/beta-testers?source=instagram` records which post brought somebody. It is
 * validated here against a closed list before anything is written, so the
 * only values that reach a cookie are six words this repository chose. See
 * `features/beta/source.ts`; the database narrows it again.
 *
 * ---------------------------------------------------------------------------
 * Not in the sitemap, deliberately
 * ---------------------------------------------------------------------------
 * It is public, indexable and linkable, and it is a campaign page with an end
 * date. `sitemap.ts` is a written list of pages Eraya would be glad to have
 * found months from now; this one will be stale in February. The Instagram
 * campaign points people here directly, which is what it is for.
 */

export const metadata: Metadata = {
  title: "Beta testing programme",
  description:
    "Test the Eraya Android app, tell us what you find, and receive a year of Eraya Premium when it is ready.",
  alternates: { canonical: "/beta-testers" },
};

export default async function BetaTestersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  /*
   * The public campaign and the session are independent, so they are asked
   * for together. `loadMyStatus` is only worth a round trip for somebody
   * signed in -- it returns null for everybody else -- and the session read
   * is memoised by the layout above, so this costs one call, not two.
   */
  const [campaign, session, params] = await Promise.all([
    loadPublicCampaign(),
    loadAuthSession(),
    searchParams,
  ]);

  const rawSource = params.source;
  const source = normaliseSource(
    Array.isArray(rawSource) ? rawSource[0] : rawSource,
  );

  const signedIn = Boolean(session.user);
  const status = signedIn ? await loadMyStatus() : null;
  const participant = status?.participant ?? null;

  /*
   * The dashboard's two extra reads happen only for a participant. A stranger
   * reading the recruiting page should not pay for a feedback query that will
   * return nothing.
   */
  const [feedback, announcements] = participant
    ? await Promise.all([loadMyFeedback(), loadAnnouncements()])
    : [[], []];

  return (
    <>
      {/* Null unless the link carried one of the six listed channels. */}
      {source ? <BetaSourceCookie source={source} /> : null}

      {/*
        Signed out, so an auth detour is ahead of whichever door they take --
        the "Register for the programme" button, or the "Already taking part?
        Sign in" link beside it. Both lose the programme today; the cookie is
        what brings them back to it.

        ❗ Signed out only. A member who is already signed in has no detour,
        and a cookie written for them would survive until their next sign-in
        and divert an ordinary return to Eraya. See `IntentCookie.tsx`.
      */}
      {signedIn ? null : <BetaIntentCookie />}

      {participant && status ? (
        <BetaDashboard
          status={{ ...status, participant }}
          feedback={feedback}
          announcements={announcements}
        />
      ) : null}

      <BetaLanding
        campaign={campaign}
        signedIn={signedIn}
        isParticipant={participant !== null}
        source={source}
      />
    </>
  );
}
