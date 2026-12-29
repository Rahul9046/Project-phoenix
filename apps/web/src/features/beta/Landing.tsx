import Link from "next/link";

import { betaProgrammeTerms, BETA_TERMS_EFFECTIVE_DATE } from "@eraya/legal";

import { getT } from "@/features/i18n/server";
import { istDate } from "@/features/beta/format";
import type { RecruitmentSource } from "@/features/beta/source";
import type { PublicCampaign } from "@/features/beta/types";
import { Button } from "@/shared/ui/Button";
import { Container } from "@/shared/ui/Container";

/**
 * The recruiting page, in whichever of its five states applies.
 *
 * ---------------------------------------------------------------------------
 * Everything below the hero is rendered in every state, including closed
 * ---------------------------------------------------------------------------
 * The obvious design shows the dates and the requirements only while
 * registration is open. It is wrong in both directions: somebody arriving
 * before it opens is exactly the person who wants to read what will be asked
 * of them, and somebody arriving after it closes is often a participant
 * looking up a deadline. A page that empties itself when the button goes away
 * makes both of them ask a person instead, which is the thing this portal
 * exists to prevent.
 *
 * What changes with the state is the hero and the call to action. That is all.
 *
 * ---------------------------------------------------------------------------
 * The reward is stated with its condition attached, every time
 * ---------------------------------------------------------------------------
 * "Twelve months of Premium" is a complete sentence and an incomplete offer,
 * because Premium is not on sale. `rewardNotYet` is rendered immediately
 * after `rewardBody` and is not a footnote, a tooltip or small print -- it is
 * the second half of the claim, and separating them would make the first half
 * a promise Eraya cannot currently keep.
 */
export async function BetaLanding({
  campaign,
  signedIn,
  isParticipant,
  source = null,
}: {
  /** Null when no campaign is running, or the current one is still a draft. */
  campaign: PublicCampaign | null;
  signedIn: boolean;
  isParticipant: boolean;
  /**
   * A validated campaign channel, or null. Carried onto the registration
   * link so that somebody who goes straight there is labelled even if the
   * cookie write was refused; the cookie is still what survives a sign-up
   * detour, and `beta_register` narrows whichever arrives.
   */
  source?: RecruitmentSource | null;
}) {
  const t = await getT();

  const registerHref = source
    ? `/beta-testers/register?source=${source}`
    : "/beta-testers/register";

  /* The dashboard above owns the h1 when there is one. */
  const Heading = isParticipant ? "h2" : "h1";

  if (!campaign) {
    return (
      <Container>
        <div className="max-w-2xl py-20 sm:py-28">
          <p className="text-meta uppercase tracking-[0.22em] text-ink-subtle">
            {t("beta.eyebrow")}
          </p>
          <Heading className="mt-5 text-title text-ink">
            {t("beta.noneTitle")}
          </Heading>
          <p className="mt-5 text-lg leading-relaxed text-ink-muted">
            {t("beta.noneBody")}
          </p>
          <p className="mt-10 text-[0.95rem] text-ink-subtle">
            {t("beta.downloadNote")}{" "}
            <Link
              href="/download"
              className="text-ember-text underline underline-offset-4"
            >
              {t("beta.downloadLink")}
            </Link>
          </p>
        </div>
      </Container>
    );
  }

  const { phase } = campaign;

  const heading =
    phase === "upcoming"
      ? t("beta.upcomingTitle", { date: istDate(campaign.registrationOpensAt) })
      : phase === "paused"
        ? t("beta.pausedTitle")
        : phase === "closed"
          ? t("beta.closedTitle")
          : t("beta.openTitle");

  const lede =
    phase === "upcoming"
      ? t("beta.upcomingBody")
      : phase === "paused"
        ? t("beta.pausedBody")
        : phase === "closed"
          ? t("beta.closedBody")
          : t("beta.openLede");

  const dates: { label: string; value: string }[] = [
    { label: t("beta.dateOpens"), value: istDate(campaign.registrationOpensAt) },
    { label: t("beta.dateCloses"), value: istDate(campaign.registrationClosesAt) },
    { label: t("beta.dateTestingBy"), value: istDate(campaign.testingStartDeadline) },
    { label: t("beta.dateFinalBy"), value: istDate(campaign.finalFeedbackDeadline) },
  ];

  const eligibility = [
    t("beta.eligibilityAccount"),
    t("beta.eligibilityAndroid"),
    t("beta.eligibilityAdult"),
    t("beta.eligibilityIndia"),
  ];

  /*
   * What the programme asks of somebody, in order.
   *
   * ❗ The first item differs by enrolment mode and is listed BEFORE anybody
   * registers, not after. Joining a Google Group is a real condition — it
   * means handing Google an address and appearing on a membership list — and
   * somebody deciding whether to volunteer is entitled to know that before
   * they commit, not on the dashboard afterwards.
   */
  const requirements = [
    ...(campaign.enrolmentMode === "google_group"
      ? [t("beta.requirementGroup")]
      : []),
    t("beta.requirementEnrol"),
    t("beta.requirementStay", { days: campaign.minTestingDays }),
    t("beta.requirementInterim", { days: campaign.minInterimFeedbackDays }),
    ...(campaign.finalFeedbackRequired
      ? [t("beta.requirementFinal", { days: campaign.minTestingDays })]
      : []),
    t("beta.requirementGenuine"),
  ];

  /*
   * `full` beats `open`. A campaign with a limit that has been reached is
   * still `open` as far as the phase is concerned -- the window has not
   * closed and an administrator may raise the limit -- but offering a button
   * that `beta_register` will refuse is worse than saying so.
   */
  const full = campaign.spacesLeft !== null && campaign.spacesLeft <= 0;
  const canRegister = phase === "open" && !full && !isParticipant;

  return (
    <>
      <div className="border-b border-line bg-canvas py-20 sm:py-24">
        <Container>
          <div className="max-w-3xl">
            <p className="text-meta uppercase tracking-[0.22em] text-ink-subtle">
              {t("beta.eyebrow")}
            </p>
            {/*
              An h2 when the dashboard is above it, which renders the page's
              h1. Two h1s on one document is not a styling detail: a screen
              reader's heading list is how somebody navigates a long page, and
              two top-level headings make it read as two documents.
            */}
            <Heading className="mt-5 text-title text-ink">{heading}</Heading>
            <p className="mt-6 text-lg leading-relaxed text-ink-muted">{lede}</p>

            <div className="mt-10 rounded-3xl border border-line bg-sand px-6 py-7 sm:px-8">
              <h2 className="text-xs font-medium uppercase tracking-[0.22em] text-ink-subtle">
                {t("beta.rewardTitle")}
              </h2>
              <p className="mt-4 text-[1.1rem] leading-relaxed text-ink">
                {t("beta.rewardBody", { months: campaign.rewardMonths })}
              </p>
              <p className="mt-3 text-[1rem] leading-relaxed text-ink-muted">
                {t("beta.rewardWhenStarts", { months: campaign.rewardMonths })}
              </p>
              {/*
                The second half of the claim, never a footnote.

                ❗ And the third half, added after a review of what Premium
                actually is today. Two entitlement rows were withdrawn in
                September and October 2026 because nothing implemented them
                -- `canSeeInteresters`, incognito and priority visibility are
                all deleted -- which leaves exactly one capability that
                differs by tier: fifteen profile reverts a session instead of
                three. "A year of Premium" is true and, on its own, invites a
                reader to imagine a feature set that does not exist. So the
                page says what Premium is now and that it is expected to grow,
                rather than letting somebody find out in February.
              */}
              <p className="mt-4 border-t border-line pt-4 text-[0.95rem] leading-relaxed text-ink-subtle">
                {t("beta.rewardNotYet")}
              </p>
              <p className="mt-2 text-[0.95rem] leading-relaxed text-ink-subtle">
                {t("beta.rewardWhatPremiumIs")}
              </p>
            </div>

            <div className="mt-10 flex flex-wrap items-center gap-4">
              {isParticipant ? (
                <Button href="/beta-testers#dashboard" size="lg">
                  {t("beta.ctaDashboard")}
                </Button>
              ) : canRegister ? (
                <Button href={registerHref} size="lg">
                  {t("beta.ctaRegister")}
                </Button>
              ) : full ? (
                <p className="text-[1rem] text-ink-muted">{t("beta.full")}</p>
              ) : null}

              {!signedIn ? (
                <Link
                  href="/login"
                  className="text-[0.98rem] text-ember-text underline underline-offset-4"
                >
                  {t("beta.ctaSignIn")}
                </Link>
              ) : null}
            </div>

            {canRegister && campaign.spacesLeft !== null ? (
              <p className="mt-4 text-sm text-ink-subtle">
                {t("beta.spacesLeft", { count: campaign.spacesLeft })}
              </p>
            ) : null}

            {!signedIn && phase === "open" ? (
              <p className="mt-6 max-w-xl text-sm leading-relaxed text-ink-subtle">
                {t("beta.signedOutNote")}
              </p>
            ) : null}
          </div>
        </Container>
      </div>

      <div className="border-b border-line bg-surface py-16 sm:py-20">
        <Container>
          <div className="grid max-w-5xl gap-12 lg:grid-cols-2">
            <section>
              <h2 className="text-xl font-semibold text-ink">
                {t("beta.datesTitle")}
              </h2>
              <dl className="mt-5 space-y-3">
                {dates.map((row) => (
                  <div
                    key={row.label}
                    className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line pb-3"
                  >
                    <dt className="text-[0.98rem] text-ink-muted">{row.label}</dt>
                    <dd className="text-[0.98rem] font-medium text-ink">{row.value}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-4 text-sm text-ink-subtle">{t("beta.datesNote")}</p>
            </section>

            <section>
              <h2 className="text-xl font-semibold text-ink">
                {t("beta.eligibilityTitle")}
              </h2>
              <ul className="mt-5 grid gap-2 pl-5">
                {eligibility.map((item) => (
                  <li
                    key={item}
                    className="list-disc text-[1rem] leading-relaxed text-ink-muted"
                  >
                    {item}
                  </li>
                ))}
              </ul>
              {/*
                The sentence that stops this being a loyalty scheme. Existing
                members are welcome and are not thereby owed anything -- which
                is both fair and the only version Google Play could not read as
                paying members for a rating.
              */}
              <p className="mt-5 rounded-xl border border-line bg-sand px-4 py-3 text-[0.95rem] leading-relaxed text-ink-muted">
                {t("beta.eligibilityNotAutomatic")}
              </p>
            </section>
          </div>
        </Container>
      </div>

      <div className="border-b border-line bg-canvas py-16 sm:py-20">
        <Container>
          <div className="max-w-3xl">
            <h2 className="text-xl font-semibold text-ink">
              {t("beta.requirementsTitle")}
            </h2>
            <ol className="mt-6 space-y-5">
              {requirements.map((item, index) => (
                <li key={item} className="flex gap-4">
                  <span
                    aria-hidden="true"
                    className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line-strong text-sm font-medium text-ink-muted"
                  >
                    {index + 1}
                  </span>
                  <p className="text-[1rem] leading-relaxed text-ink-muted">{item}</p>
                </li>
              ))}
            </ol>

            <p className="mt-8 rounded-2xl border border-line bg-sand px-5 py-4 text-[0.98rem] leading-relaxed text-ink">
              {t("beta.noReview")}
            </p>
            <p className="mt-5 text-[0.95rem] leading-relaxed text-ink-subtle">
              {t("beta.privacyNote")}
            </p>
            <p className="mt-8 text-[0.95rem] text-ink-subtle">
              {t("beta.downloadNote")}{" "}
              <Link
                href="/download"
                className="text-ember-text underline underline-offset-4"
              >
                {t("beta.downloadLink")}
              </Link>
            </p>
          </div>
        </Container>
      </div>

      {/*
        The terms, in full, on the page rather than behind a link.
        Somebody is being asked to tick "I have read and accept" on the next
        screen, and a document they have to go and find is a document the tick
        is not honest about.
      */}
      <div id="terms" className="bg-surface py-16 scroll-mt-24 sm:py-20">
        <Container>
          <div className="max-w-3xl">
            <h2 className="text-xl font-semibold text-ink">
              {betaProgrammeTerms.title}
            </h2>
            <p className="mt-3 text-[1rem] leading-relaxed text-ink-muted">
              {betaProgrammeTerms.lede}
            </p>
            <p className="mt-4 text-sm text-ink-subtle">
              {t("common.legalEffectiveFrom", { date: BETA_TERMS_EFFECTIVE_DATE })}
              {" · "}
              {t("beta.termsVersion", { version: campaign.termsVersion })}
            </p>
            <p className="mt-5 rounded-xl border border-line bg-sand/60 px-5 py-4 text-sm leading-relaxed text-ink-muted">
              {t("common.legalEnglishOnly")}
            </p>

            <div className="mt-10 space-y-10">
              {betaProgrammeTerms.sections.map((section) => (
                <section key={section.id} id={`beta-${section.id}`} className="scroll-mt-24">
                  <h3 className="text-base font-semibold text-ink">
                    {section.heading}
                  </h3>
                  <div className="mt-3 space-y-3">
                    {section.blocks.map((block, index) => {
                      if (block.kind === "subheading") {
                        return (
                          <h4 key={index} className="pt-1 text-[0.98rem] font-semibold text-ink">
                            {block.text}
                          </h4>
                        );
                      }
                      if (block.kind === "list") {
                        return (
                          <ul key={index} className="grid gap-2 pl-5">
                            {block.items.map((item) => (
                              <li
                                key={item}
                                className="list-disc text-[0.98rem] leading-relaxed text-ink-muted"
                              >
                                {item}
                              </li>
                            ))}
                          </ul>
                        );
                      }
                      return (
                        <p
                          key={index}
                          className="text-[0.98rem] leading-relaxed text-ink-muted"
                        >
                          {block.text}
                        </p>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          </div>
        </Container>
      </div>
    </>
  );
}
