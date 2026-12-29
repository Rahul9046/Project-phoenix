/**
 * Eraya's legal documents.
 *
 * English only, deliberately.
 *
 * The rest of the product speaks six languages and should. These three
 * documents do not, yet, and pretending otherwise would be worse than the gap:
 * a machine translation of a privacy policy reads exactly like a reviewed one,
 * and the person relying on it cannot tell which they have. Until a translation
 * has been read by somebody qualified in that language, English is the version
 * that governs, and every screen that shows these documents says so in the
 * reader's own language.
 *
 * That is why the words here are not in `@eraya/i18n`. Putting them there would
 * require six copies to satisfy key parity, and five of them would be invented.
 *
 * Everything these documents claim is a claim about the product as it is built
 * today. Where a capability exists but is not switched on -- phone verification,
 * live payments -- they say so rather than describing the finished thing.
 */
import { privacyPolicy } from "./privacy";
import { termsOfService } from "./terms";
import { communityGuidelines } from "./safety";
import {
  betaProgrammeTerms,
  BETA_TERMS_EFFECTIVE_DATE,
  BETA_TERMS_VERSION,
} from "./beta";
import type { LegalDocument } from "./types";

export type { LegalBlock, LegalDocument, LegalSection } from "./types";
export { privacyPolicy, termsOfService, communityGuidelines };

/**
 * The beta testers programme terms.
 *
 * Deliberately NOT in `legalDocuments` and NOT in `legalRoutes`. Those two are
 * "the documents the site publishes at a fixed address", which the sitemap,
 * the footer and the mobile app's legal screen all walk; this one belongs to a
 * campaign, is rendered inside `/beta-testers`, and would otherwise turn up in
 * a footer long after the campaign it describes had finished.
 *
 * ❗ Not `/beta`. That address is the old Android download page and still 308s
 * to `/download`; the programme — and therefore these terms — is at
 * `/beta-testers`. See `app/beta/page.tsx` for why the redirect is kept.
 */
export { betaProgrammeTerms, BETA_TERMS_EFFECTIVE_DATE, BETA_TERMS_VERSION };

/**
 * The version a member is recorded as having accepted.
 *
 * A date, because these documents change together and the question anybody ever
 * asks is "which wording was in front of them at the time". Bump it when the
 * substance changes -- not for a typo.
 */
export const LEGAL_VERSION = "2026-12-21";

/** Shown on each document, and the date the current wording took effect. */
export const LEGAL_EFFECTIVE_DATE = "21 December 2026";

/*
 * ❗ BUMPING THIS ASKS NOBODY TO ACCEPT AGAIN, and it is worth being plain
 * about that here rather than in a memo.
 *
 * `profiles.legal_version_accepted` is written once, at signup. There is no
 * re-acceptance prompt anywhere in either client, so every member who joined
 * before today keeps the version they accepted for ever, and the number above
 * describes what a NEW member sees.
 *
 * That is the right answer for this particular amendment and would not be for
 * every one. What changed on 2026-12-06 is who Eraya admits and one new
 * preference a member may set; what changed on 2026-12-21 is a paragraph in
 * the Privacy Policy describing what the beta testers programme collects. No
 * existing member's obligations changed, nothing they agreed to was withdrawn,
 * the eligibility expansion cannot reach them unless they choose it, and the
 * beta programme collects nothing at all from somebody who does not join it --
 * and anybody who does accepts `betaProgrammeTerms` separately, which says the
 * same things at length. So there is nothing here a member needs to agree to
 * in order for their account to carry on exactly as it did.
 *
 * If a later amendment DOES change what members are agreeing to, bumping this
 * is not enough and nobody should assume it is: a notice to members is a
 * separate, manual act, and re-acceptance would have to be built.
 */

/**
 * Who operates Eraya.
 *
 * A sole proprietor trading under a product name. The postal address that
 * consumer and payment rules will eventually require is a business decision
 * that has not been made -- a home address is not going on a public page -- so
 * nothing here invents one.
 */
export const operator = {
  name: "Rahul Das",
  tradingAs: "Eraya",
  country: "India",
  /** Privacy, grievances and support are one address, and it is a real one. */
  contactEmail: "support@eraya.app",
} as const;

export const legalDocuments: readonly LegalDocument[] = [
  privacyPolicy,
  termsOfService,
  communityGuidelines,
];

/** The canonical path for each document on the website. */
export const legalRoutes = {
  privacy: "/privacy",
  terms: "/terms",
  safety: "/safety",
} as const;
