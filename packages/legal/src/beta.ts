import type { LegalDocument } from "./types";

/**
 * The terms of the beta testers programme.
 *
 * A fourth document, and the first one that is not about using Eraya. It
 * describes an exchange: somebody spends a fortnight testing an app and
 * writing down what is wrong with it, and Eraya gives them a year of Premium
 * for doing it. That is close enough to a transaction to deserve writing down
 * properly, and far enough from one that these terms say plainly there is no
 * money in either direction.
 *
 * Three things in here matter more than the rest, and each is in the document
 * because leaving it out would be the kind of omission somebody discovers at
 * the worst moment:
 *
 *   1. PREMIUM DOES NOT EXIST YET. The reward is twelve months of something
 *      that is built but not on sale. The honest version of the offer says so
 *      in the offer itself, not in a footnote -- and says what happens if it
 *      never opens.
 *
 *   2. ERAYA CANNOT SEE GOOGLE PLAY. The programme asks people to stay opted
 *      in for a fortnight and has no way to verify that independently. These
 *      terms say how it is checked instead, so that "we could not confirm you
 *      stayed in the test" is never a surprise.
 *
 *      ❗ An earlier draft of this document said a moderator would confirm
 *      "that the Console showed you opted in on a particular day". That is
 *      not something the Play Console can show: it reports how many testers
 *      are opted in and never which. The paragraph was corrected rather than
 *      softened, because a terms document promising a check nobody can
 *      perform is worse than one that admits the limit.
 *
 *   3. THE REQUIREMENTS CANNOT BE TIGHTENED UNDER SOMEBODY. The database
 *      enforces this -- `beta_agreed_terms` takes the kinder of what was
 *      agreed and what the campaign now says -- and the document promises it,
 *      because a rule enforced in SQL that nobody was told about is not a
 *      protection anybody can rely on.
 *
 * Nothing here asks for a review, a rating or a public word about Eraya
 * anywhere, and the document says so. Incentivised reviews are against
 * Google Play's own policy, and a tester who believes praise is expected is a
 * tester who has stopped being useful.
 *
 * English only, like the other three, and for the reason set out in
 * `index.ts`: a machine translation of a terms document reads exactly like a
 * reviewed one and the person relying on it cannot tell which they have. The
 * programme's own instructions and every screen around these words are in all
 * six languages.
 */
export const betaProgrammeTerms: LegalDocument = {
  // The union in `types.ts` is widened for this; the three site documents are
  // unchanged and still render from the same components.
  id: "beta",
  title: "Beta Testers Programme Terms",
  lede:
    "What Eraya is asking of you, what you get for it, and what Eraya can and cannot check.",
  sections: [
    {
      id: "what-this-is",
      heading: "What this programme is",
      blocks: [
        {
          kind: "paragraph",
          text: "Eraya runs a closed test of its Android app on Google Play. This programme invites people to join that test, use the app for a period, and tell Eraya what they find. In return, everyone who completes the programme receives a complimentary period of Eraya Premium.",
        },
        {
          kind: "paragraph",
          text: "It is a testing programme, not a job and not a sale. No money changes hands in either direction, and nothing here creates an employment or contracting relationship.",
        },
        {
          kind: "paragraph",
          text: "Google is not a party to this programme and has not endorsed it. Google Play is only where the test build is distributed.",
        },
      ],
    },
    {
      id: "who-can-take-part",
      heading: "Who can take part",
      blocks: [
        {
          kind: "list",
          items: [
            "You are 18 or over.",
            "You have an Eraya account, or you create one. Existing members and new members are equally welcome.",
            "You have an Android phone you can install apps on.",
            "Your Google Play account can reach the Indian store.",
          ],
        },
        {
          kind: "paragraph",
          text: "Being an Eraya member already, or having used the app before, does not earn the reward by itself. Everyone completes the same programme.",
        },
        {
          kind: "paragraph",
          text: "One reward per person and one registration per Google Play account. An account that is suspended for breaking Eraya's Terms of Service or Community and Safety guidelines cannot take part.",
        },
      ],
    },
    {
      id: "what-is-asked",
      heading: "What is asked of you",
      blocks: [
        {
          kind: "paragraph",
          text: "The exact numbers are shown on the programme page and in your tester dashboard, because they belong to a particular campaign rather than to these terms. At the time of writing they are fourteen days of testing, feedback on at least three different days, and one final write-up.",
        },
        {
          kind: "list",
          items: [
            "Register during the campaign's registration period. If you came from a particular link — an Instagram post, an invitation — Eraya records which one, and nothing more than which one.",
            "Join the Eraya testers' group on Google Groups, using the Google account you gave us. Google Play reads that group to decide who is on the test, so joining it is what puts you on the list. The link is in your tester dashboard once you have registered.",
            "Join the closed test on Google Play using that same Google account, and install the app from there.",
            "Stay in the test for the stated number of days.",
            "Use the app genuinely during that time.",
            "Send feedback on at least the stated number of different days.",
            "Send a final write-up once the testing period is complete.",
          ],
        },
        {
          kind: "paragraph",
          text: "Eraya is not asking for a positive review, a rating, or anything at all on the Google Play store, and the reward does not depend on any of those. Critical feedback is the point of the programme and will never count against you.",
        },
      ],
    },
    {
      id: "what-eraya-can-check",
      heading: "What Eraya can and cannot check",
      blocks: [
        {
          kind: "paragraph",
          text: "Eraya has no automated connection to the Google Play Console and cannot see, by itself, whether you joined the test or are still opted in to it.",
        },
        {
          kind: "paragraph",
          text: "The Play Console does not hold that information for Eraya to read either. It reports how many testers are opted in to a closed test; it does not say which accounts they are. So there is no screen anybody at Eraya can look at to check an individual person, with or without an automated connection.",
        },
        {
          kind: "paragraph",
          text: "Eraya cannot see the membership of the Google Group either. You join it yourself on Google's own website, and Eraya has no connection to Google Groups that would let it read who is in one. So the date your dashboard shows against joining the group is the day you told us you had joined — not a membership Eraya has checked.",
        },
        {
          kind: "list",
          items: [
            "What an administrator did: for a campaign that enrols people through a Google Group, which is how the current one works, there is no such act — you join the group yourself and Google Play reads it. On a campaign run the older way, an administrator pastes addresses into the Play Console by hand, and your dashboard shows the day yours was added. Either way it only ever means an address is on a list, never that you opted in: being on the list and following the opt-in link are two different things.",
            "What you tell us: that you joined the group, that you joined the test, and that you installed the app. Recorded as your word, and shown in your dashboard as your word.",
            "What a moderator reviewed: anything you send us — a screenshot of the Play page that says you are a tester, the build information from the app, an answer in a feedback thread. A person judging what you supplied, not a check against Google.",
            "What Eraya observes: the days the app was opened by your account, during your testing period only. This is evidence that you used Eraya. It is not evidence of anything about Google Play, and it does not tell us whether the app came from the Play Store or from Eraya's website — the two look identical to us.",
          ],
        },
        {
          kind: "paragraph",
          text: "Your dashboard keeps these four apart and never presents one as another. Because of this, Eraya asks you to stay in the test honestly, and will not claim to have verified something it has not.",
        },
      ],
    },
    {
      id: "the-reward",
      heading: "The reward",
      blocks: [
        {
          kind: "paragraph",
          text: "A complimentary period of Eraya Premium — twelve months at the time of writing — for every participant who completes the programme and whose completion is approved.",
        },
        {
          kind: "subheading",
          text: "Premium is not on sale yet",
        },
        {
          kind: "paragraph",
          text: "Eraya does not currently sell Premium. The complimentary period begins on the day Premium becomes available and your reward is switched on. It does not begin when you register, and none of it is spent waiting. If Eraya never opens Premium, nothing has been taken from you and nothing is owed: the reward has no cash value and cannot be exchanged for one.",
        },
        {
          kind: "subheading",
          text: "What Premium includes today",
        },
        {
          kind: "paragraph",
          text: "At the time of writing, Premium adds one thing to a free Eraya account: fifteen profile reverts in a browsing session instead of three. Eraya intends to add more, and the programme page says what the current list is rather than describing a membership that does not exist yet. If more has been added by the time your reward starts, you get whatever Premium includes then — the reward is a period of Premium, not a fixed list of features.",
        },
        {
          kind: "paragraph",
          text: "If you already pay for Premium, a reward is added to the end of the time you have paid for rather than overlapping it. You lose none of what you bought and you receive the full complimentary period on top of it.",
        },
        {
          kind: "paragraph",
          text: "The reward is attached to the Eraya account you registered with. It cannot be transferred to another person or another account. If you delete your Eraya account, the reward goes with it.",
        },
        {
          kind: "paragraph",
          text: "Approval is a decision made by a moderator against the criteria published on the programme page. A reward can be declined or withdrawn where somebody did not do what was asked, or where a registration was duplicated or dishonest. A reason is recorded in either case and shown to you.",
        },
      ],
    },
    {
      id: "changes",
      heading: "Changes to the programme",
      blocks: [
        {
          kind: "paragraph",
          text: "Dates and requirements may change. Eraya may also pause or close registration at any time.",
        },
        {
          kind: "paragraph",
          text: "A change can never make things harder for somebody who has already registered. If a requirement is relaxed, the easier one applies to everybody, including people who registered earlier. If a requirement is tightened, it applies only to people who register afterwards. If the reward is lengthened, the longer one applies to everybody; it is never shortened for a reward already approved. This is enforced by Eraya's systems and not only by this promise.",
        },
        {
          kind: "paragraph",
          text: "Pausing or closing registration stops new people joining and nothing else. If you are already registered, you keep the deadline you registered under and can finish everything you were asked to do.",
        },
        {
          kind: "paragraph",
          text: "If the app becomes generally available on Google Play before you have finished, Eraya will make sure you can still complete the programme through a supported way of getting the app, and will not withdraw a reward because the distribution changed.",
        },
      ],
    },
    {
      id: "your-information",
      heading: "What Eraya collects for this",
      blocks: [
        {
          kind: "list",
          items: [
            "The Google Play email address you give us. It is the address the test is matched against, and it is what Eraya shows you on your dashboard so that you can check you are using the same Google account for the group, the test and the app. On a campaign enrolled through a Google Group — which is how the current one works — Eraya does not send it to Google at all: you join the group yourself with it. It is never shown to another member and never appears on your profile.",
            "Your confirmations that you are 18 or over, have an Android phone, and can reach the Indian Play store.",
            "The feedback you send, and any screenshot you attach to it.",
            "Dates: when you registered, when you told us you joined and installed, and when you sent each piece of feedback.",
            "Which campaign link you arrived on, if you arrived on one — one word from a short list Eraya chose, such as Instagram or an invitation. Nothing is read from your browser and nothing is shared with anybody.",
            "Whether your Eraya account already existed when the campaign opened. This is worked out from the date your account was created, which Eraya already holds. It is used to understand how the campaign went and never to decide anything about you: existing members and new members complete the same programme for the same reward.",
          ],
        },
        {
          kind: "paragraph",
          text: "Nothing about taking part appears on your Eraya profile or is shown to any other member. Your feedback and screenshots are read by Eraya's moderators and by nobody else.",
        },
        {
          kind: "paragraph",
          text: "Please do not include another member's name, photograph, phone number or your conversations with them in a screenshot. Blur or crop anything of theirs before uploading. Eraya will remove a screenshot that discloses another member's information.",
        },
        {
          kind: "paragraph",
          text: "Deleting your Eraya account deletes your registration, your feedback, your screenshots and your reward along with it. That is the same deletion described in the Privacy Policy, and taking part in this programme does not create an exception to it.",
        },
      ],
    },
    {
      id: "leaving",
      heading: "Leaving",
      blocks: [
        {
          kind: "paragraph",
          text: "You can stop at any time. There is no penalty and nothing is owed by either side.",
        },
        {
          kind: "paragraph",
          text: "Your tester dashboard has a button for it. Leaving the programme does not delete your Eraya account, your profile or the feedback you have already sent, and Eraya will stop asking you for anything. If you had not finished the steps, the reward can no longer be earned; if your reward had already been approved, it stays yours — leaving is not a reason to take back something that was earned before you left.",
        },
        {
          kind: "paragraph",
          text: "Leaving the Google Play test is a separate thing and is done in the Play store. Eraya cannot remove you from Google's test and will not pretend to have done so.",
        },
        {
          kind: "paragraph",
          text: "If you leave by mistake, write to Eraya and a moderator can put you back. A registration cannot be made twice, so this is the only way back in.",
        },
        {
          kind: "paragraph",
          text: "Eraya's Terms of Service, Privacy Policy and Community and Safety guidelines apply throughout, and nothing in this document replaces them.",
        },
      ],
    },
  ],
};

/**
 * The version a participant is recorded as having accepted.
 *
 * A date, like `LEGAL_VERSION`, and separate from it because these words
 * change on a different schedule and for different reasons — a campaign can
 * amend its own terms without touching the Terms of Service.
 *
 * The campaign row carries its own `terms_version`, and `beta_register`
 * refuses a registration whose submitted version does not match it. So
 * changing this constant alone does not take effect: the campaign has to be
 * updated to the new version as well, deliberately, which is what stops a
 * deploy silently re-versioning an open campaign under the people in it.
 */
export const BETA_TERMS_VERSION = "2026-12-21";

/*
 * Still 2026-12-21 after the corrections of the same day — the sections on
 * what Eraya can check, on leaving, and on what Premium includes were all
 * rewritten, and the version did not move.
 *
 * That is correct here and would not be later: these words have never been
 * published. The campaign is in draft, `beta_public_campaign` returns no rows
 * for a draft, and nobody has accepted anything. Bumping the version would
 * have meant editing the seeded campaign's `terms_version` to match, for a
 * document no reader has seen. The first amendment after the campaign opens
 * is a different matter and needs both.
 *
 * ---------------------------------------------------------------------------
 * ❗ 2026-12-30: amended again, and still 2026-12-21. Read this before
 * assuming it was an oversight.
 * ---------------------------------------------------------------------------
 * `closed-beta-2` is now `open`, so the paragraph above says this amendment
 * needs both halves. It was weighed and the version was deliberately left
 * alone, on three findings measured against production on the day:
 *
 *   1. `beta_participants` holds ZERO rows. Not one person has accepted
 *      anything, so there is no acceptance pointing at wording nobody saw --
 *      which is the only harm the rule above exists to prevent. The reason
 *      survives the campaign opening; it is about acceptances, not status.
 *
 *   2. The amendment is a CORRECTION, not a change of terms. Three passages
 *      described an administrator pasting addresses into the Play Console,
 *      which stopped being how this campaign works when it moved to a Google
 *      Group. Nothing asked of a participant changed, nothing offered to one
 *      changed, and the new wording is strictly more accurate about what
 *      Eraya can and cannot see. Re-versioning would make a correction look
 *      like a renegotiation.
 *
 *   3. Bumping is not a one-line edit here. `beta_register` refuses a
 *      submitted version that differs from the CAMPAIGN's, and the campaign's
 *      lives in a row -- so the constant and `admin_beta_update_campaign`
 *      have to move together, on a live open campaign, with a window in
 *      between where the page shows one date beside another. That is a
 *      deliberate operational act for the owner to take, not a side effect of
 *      a copy fix.
 *
 * The moment a participant exists, this calculus inverts and the next
 * amendment needs both halves. `BETA_TERMS_EFFECTIVE_DATE` stays at 21
 * December for the same reason: it is the date these terms took effect, and
 * they did.
 */

/** Shown on the document, and the date this wording took effect. */
export const BETA_TERMS_EFFECTIVE_DATE = "21 December 2026";
