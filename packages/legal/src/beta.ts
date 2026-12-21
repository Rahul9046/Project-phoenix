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
            "Register during the campaign's registration period.",
            "Join the closed test on Google Play using the Google account you gave us, and install the app from there.",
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
          kind: "list",
          items: [
            "What you tell us: that you joined the test, and that you installed the app. Recorded as your word, and shown in your dashboard as your word.",
            "What a moderator confirms: that your address was added to the tester list, and that the Console showed you opted in on a particular day. A person looking at a page, not an automatic check.",
            "What Eraya observes: the days the app was opened by your account. This is evidence that you used Eraya, and it is not evidence of anything about Google Play.",
          ],
        },
        {
          kind: "paragraph",
          text: "Your dashboard keeps these three apart and never presents one as another. Because of this, Eraya asks you to stay in the test honestly, and will not claim to have verified something it has not.",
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
            "The Google Play email address you give us, so that you can be added to the tester list. It is never shown to another member and never appears on your profile.",
            "Your confirmations that you are 18 or over, have an Android phone, and can reach the Indian Play store.",
            "The feedback you send, and any screenshot you attach to it.",
            "Dates: when you registered, when you told us you joined and installed, and when you sent each piece of feedback.",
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
          text: "You can stop at any time. There is no penalty and nothing is owed by either side. Leaving the Google Play test is done in the Play store and not here.",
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

/** Shown on the document, and the date this wording took effect. */
export const BETA_TERMS_EFFECTIVE_DATE = "21 December 2026";
