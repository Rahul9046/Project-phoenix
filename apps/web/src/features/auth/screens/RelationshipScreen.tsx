"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  needsExpandedEligibilityAcknowledgement,
  neverMarriedIsOffered,
} from "@eraya/eligibility";

import { AuthHeader } from "@/features/auth/components/AuthHeader";
import { AuthLayout } from "@/features/auth/components/AuthLayout";
import { AuthLoading } from "@/features/auth/components/AuthLoading";
import { ErrorMessage } from "@/features/auth/components/ErrorMessage";
import { ProgressIndicator } from "@/features/auth/components/ProgressIndicator";
import { SelectableOption } from "@/features/auth/components/SelectableOption";
import { PrimaryButton } from "@/shared/ui/PrimaryButton";
import { saveRelationshipStatus } from "@/features/auth/actions";
import {
  establishedRelationshipOptions,
  relationshipOptions,
} from "@/features/auth/content";
import { authRoutes, onboardingStepIndex } from "@/features/auth/flow";
import { useAuthGuard } from "@/features/auth/useAuthGuard";
import type { RelationshipStatus } from "@/features/auth/types";
import { useT } from "@/features/i18n/LocaleProvider";

export function RelationshipScreen({
  expansionActive,
}: {
  expansionActive: boolean;
}) {
  const { session, allowed } = useAuthGuard(authRoutes.relationship);
  if (!allowed) return <AuthLoading />;
  return (
    <RelationshipForm
      stored={session.profile.relationshipStatus}
      expansionActive={expansionActive}
      /*
       * ❗ This screen is reachable AFTER onboarding. `redirectFor` returns
       * null for it as soon as basics, seeking and city are present, and does
       * not consider the stage -- so a finished member can open
       * /onboarding/relationship and change their chapter, which is precisely
       * the route the backward-compatibility review found. The fourth option
       * is withheld from them here, and Postgres refuses the write regardless.
       */
      onboardingCompleted={session.stage === "onboardingCompleted"}
    />
  );
}

function RelationshipForm({
  stored,
  expansionActive,
  onboardingCompleted,
}: {
  stored: RelationshipStatus | null;
  expansionActive: boolean;
  onboardingCompleted: boolean;
}) {
  const t = useT();
  const router = useRouter();

  const [status, setStatus] = useState<RelationshipStatus | null>(stored);
  /*
   * The acknowledgement is held in component state and sent with the save, not
   * written the moment the box is ticked.
   *
   * Two reasons. A member who ticks it and then changes their chapter has
   * acknowledged nothing, and a timestamp written before the status would be a
   * record of a confirmation nobody gave. And the database refuses the status
   * without the timestamp, so sending them together is the only way the write
   * can succeed at all -- `profiles_never_married_acknowledged` is a check
   * constraint, which is evaluated on the finished row.
   */
  const [acknowledged, setAcknowledged] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  /*
   * ❗ The picker's options and the label lookup are different lists.
   *
   * While the expansion is off the fourth option is not offered, because the
   * database would refuse the write -- `profiles_guard_expanded_eligibility`
   * raises, and the member would be told their chapter did not save for a
   * reason that is nothing to do with them. `relationshipOptions` still carries
   * it, so a stored value always has a label.
   */
  const options = neverMarriedIsOffered(expansionActive, {
    onboardingCompleted,
    // A member already in this chapter must still see it selected and be able
    // to change away from it.
    alreadyChosen: stored === "never_married",
  })
    ? relationshipOptions
    : establishedRelationshipOptions;

  const needsAcknowledgement = needsExpandedEligibilityAcknowledgement(
    status,
    acknowledged ? new Date().toISOString() : null,
  );

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    if (!status) {
      setError(t("onboarding.relationship.error"));
      return;
    }

    if (needsAcknowledgement) {
      setError(t("onboarding.relationship.acknowledgeError"));
      return;
    }

    setError(null);
    setPending(true);

    const result = await saveRelationshipStatus(status, acknowledged);
    if (!result.ok) {
      setError(result.message);
      setPending(false);
      return;
    }

    router.push(authRoutes.languages);
  }

  return (
    <AuthLayout
      backHref={authRoutes.city}
      progress={
        <ProgressIndicator
          currentIndex={onboardingStepIndex(authRoutes.relationship)}
        />
      }
    >
      <AuthHeader
        title={t("onboarding.relationship.title")}
        lede={t("onboarding.relationship.lede")}
        showLogo={false}
      />

      <form onSubmit={handleSubmit} noValidate className="mt-9">
        <div
          className="grid gap-2.5"
          role="radiogroup"
          aria-label={t("onboarding.relationship.title")}
        >
          {options.map((option) => (
            <SelectableOption
              key={option.value}
              type="radio"
              name="relationship"
              value={option.value}
              label={t(option.labelKey)}
              description={t(option.descriptionKey)}
              checked={status === option.value}
              onChange={(value) => {
                setStatus(value as RelationshipStatus);
                /*
                 * Changing the chapter clears the acknowledgement. Somebody who
                 * ticked the box, moved to "divorced" and then came back must
                 * tick it again -- carrying it across would mean the record
                 * said they confirmed something while looking at a different
                 * screen.
                 */
                setAcknowledged(false);
                if (error) setError(null);
              }}
            />
          ))}
        </div>

        {/*
          Below the options rather than in a dialog. A confirmation somebody has
          to dismiss to continue is a confirmation they will dismiss without
          reading; this one sits where the consequence is, says what it is, and
          cannot be got past.
        */}
        {status === "never_married" ? (
          <div className="mt-5 rounded-xl border border-line-strong bg-sand/50 p-4">
            <p className="text-base text-ink">
              {t("onboarding.relationship.acknowledgeTitle")}
            </p>
            <p className="mt-2 text-sm leading-relaxed text-ink-muted">
              {t("onboarding.relationship.acknowledgeLede")}
            </p>
            <p className="mt-2 text-sm leading-relaxed text-ink-subtle">
              {t("onboarding.relationship.acknowledgeDetail")}
            </p>
            {/*
              ❗ The only containment available for the one window the server
              cannot close. Somebody who signed up on a pre-0.1.8 Android build,
              stopped before finishing, and completes onboarding here would meet
              a crash on that old app's own-profile screen -- because an
              installed bundle cannot be taught a chapter it has never heard of.
              Said before they choose rather than discovered afterwards.
            */}
            <p className="mt-2 text-sm leading-relaxed text-ink-subtle">
              {t("onboarding.relationship.acknowledgeAppNotice")}
            </p>
            <div className="mt-4">
              <SelectableOption
                type="checkbox"
                name="acknowledge"
                value="acknowledged"
                label={t("onboarding.relationship.acknowledgeConfirm")}
                checked={acknowledged}
                onChange={(_value, checked) => {
                  setAcknowledged(checked);
                  if (error) setError(null);
                }}
              />
            </div>
          </div>
        ) : null}

        {error ? <ErrorMessage className="mt-4">{error}</ErrorMessage> : null}

        <PrimaryButton
          type="submit"
          loading={pending}
          loadingLabel="Saving…"
          className="mt-8"
        >
          {t("common.continue")}
        </PrimaryButton>
      </form>
    </AuthLayout>
  );
}
