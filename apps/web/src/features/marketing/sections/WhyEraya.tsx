import { Container } from "@/shared/ui/Container";
import { FeatureCard } from "@/features/marketing/components/FeatureCard";
import { Section } from "@/shared/ui/Section";
import { SectionHeading } from "@/shared/ui/SectionHeading";
import { getT } from "@/features/i18n/server";
import { expandedEligibilityIsPublic } from "@/lib/flags";

const ITEMS = ["paywall", "curiosity", "collecting", "trust"] as const;

export async function WhyEraya() {
  const t = await getT();

  return (
    <Section id="about">
      <Container>
        <SectionHeading
          eyebrow={t("marketing.why.eyebrow")}
          title={t("marketing.why.title")}
          lede={t("marketing.why.lede")}
        />

        <div className="mt-14 grid gap-x-12 gap-y-10 sm:grid-cols-2 lg:mt-16">
          {ITEMS.map((key) => (
            <FeatureCard
              key={key}
              title={t(`marketing.why.${key}Title`)}
              description={t(`marketing.why.${key}Body`)}
            />
          ))}
        </div>

        {/*
          Who can join, stated in public -- and only once it is true.

          ❗ A FIFTH FEATURE CARD WOULD HAVE BEEN WRONG. The four above are
          promises about how Eraya behaves; this is a fact about who it admits,
          and sitting it among them would read as a selling point. It is not one.
          It is the thing somebody has to know before they decide whether this
          product is for them, which is why it is a plain paragraph under the
          four rather than one of them.

          Behind `expandedEligibilityIsPublic` because this paragraph is an
          invitation. The database switch is what actually admits anybody, and
          while that is off a never-married applicant who read this would get as
          far as the chapter screen and find the option absent. See
          `lib/flags.ts` for why the two switches are separate and which order
          they are turned on in.

          Nothing else on this page changes. "For divorced, separated and
          widowed people" stays exactly as it is in the hero, the tagline and
          the metadata -- that is still who Eraya is for, and rewriting it to
          sound broader would be the dilution this change is supposed to avoid.
        */}
        {expandedEligibilityIsPublic() ? (
          <div className="mt-14 border-t border-line pt-10 lg:mt-16">
            <h3 className="text-lg text-ink">{t("eligibility.aboutTitle")}</h3>
            <p className="mt-3 max-w-2xl text-[0.95rem] leading-relaxed text-ink-muted">
              {t("eligibility.aboutBody")}
            </p>
          </div>
        ) : null}
      </Container>
    </Section>
  );
}
