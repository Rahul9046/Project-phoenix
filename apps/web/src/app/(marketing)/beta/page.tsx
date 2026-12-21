import type { Metadata } from "next";

import { BetaDashboard } from "@/features/beta/Dashboard";
import { BetaLanding } from "@/features/beta/Landing";
import {
  loadAnnouncements,
  loadMyFeedback,
  loadMyStatus,
  loadPublicCampaign,
} from "@/features/beta/data";
import { loadAuthSession } from "@/features/auth/load-session";

/**
 * `/beta` — the recruiting page and the tester's dashboard, at one address.
 *
 * ---------------------------------------------------------------------------
 * ❗ This address used to mean something else
 * ---------------------------------------------------------------------------
 * Until this milestone `/beta` was a 308 to `/download`. It had been the
 * Android download page while the app was offered to testers, and the redirect
 * was kept because the address is in Instagram bios, WhatsApp messages and
 * browser histories that nobody gets to go back and edit.
 *
 * That redirect is gone, because the brief asks for the campaign at exactly
 * this address and because the address now means what it says again. The cost
 * is real and is not hidden: somebody following an old bio link expecting a
 * download now lands on a testing programme. So every state of this page --
 * including "no campaign is running" -- carries a plain link to `/download`,
 * and that link is the first thing under the fold in the empty state. See the
 * completion report, which flags this for a decision rather than burying it.
 *
 * ---------------------------------------------------------------------------
 * One address, two pages
 * ---------------------------------------------------------------------------
 * A registered participant sees the landing page AND their dashboard below
 * it; everybody else sees the landing page alone. Not a redirect to
 * `/beta/dashboard`, because the dates, the requirements and the terms are
 * things a participant looks up mid-programme, and sending them somewhere
 * else to find them is how a portal stops being the place people go.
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
  alternates: { canonical: "/beta" },
};

export default async function BetaPage() {
  /*
   * The public campaign and the session are independent, so they are asked
   * for together. `loadMyStatus` is only worth a round trip for somebody
   * signed in -- it returns null for everybody else -- and the session read
   * is memoised by the layout above, so this costs one call, not two.
   */
  const [campaign, session] = await Promise.all([
    loadPublicCampaign(),
    loadAuthSession(),
  ]);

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
      />
    </>
  );
}
