import { useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";

import {
  needsExpandedEligibilityAcknowledgement,
  neverMarriedIsOffered,
} from "@eraya/eligibility";

import { useSession } from "@/features/auth/SessionProvider";
import { useT } from "@/features/i18n/LocaleProvider";
import { nextRouteFor } from "@/features/auth/routing";
import {
  establishedRelationshipOptions,
  relationshipOptions,
  type RelationshipStatus,
} from "@/features/auth/types";
import { useExpandedEligibility } from "@/features/eligibility/data";
import { saveRelationship } from "@/features/onboarding/data";
import { Step } from "@/features/onboarding/Step";
import { space } from "@/theme/tokens";
import { SelectionCard } from "@/ui/Selection";
import { Text } from "@/ui/Text";

/**
 * The chapter someone is in.
 *
 * "Single" does not appear here, is not in the database enum, and adding it
 * would turn Eraya into a general dating app -- which is the one thing the
 * product cannot become.
 *
 * ❗ There is now a FOURTH option, and it is not that. `never_married` is an
 * adult who has never been married and who confirms, below, that they are here
 * to meet somebody whose marriage ended. Two of them are never introduced to
 * each other, and a member who has been married meets them only if they chose
 * to. So the proposition is unchanged: everybody here is interested in the same
 * population, and the confirmation is what makes that true rather than hoped.
 *
 * The wording is plain. "My marriage has legally ended" is a harder sentence to
 * read than a euphemism, and it is the right one: people in this position have
 * usually had enough of other people being delicate about it. The fourth option
 * is written to the same standard -- it says what the member is signing up to,
 * not what they might like to hear.
 */
export default function RelationshipStep() {
  const { profile, refresh } = useSession();
  const t = useT();
  const expansionActive = useExpandedEligibility();
  const [value, setValue] = useState<RelationshipStatus | null>(
    profile?.relationshipStatus ?? null,
  );
  const [acknowledged, setAcknowledged] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /*
   * ❗ `=== true`, not truthy. `useExpandedEligibility` answers null while the
   * question is still in flight, and null must mean "not yet" rather than
   * "yes": a fourth option that appears a moment after the first three, on the
   * one screen where the choice is consequential, is worse than one that
   * appears on the next render.
   */
  const options = neverMarriedIsOffered(expansionActive === true, {
    /*
     * Passed explicitly rather than assumed from the fact that this is an
     * onboarding screen. A member can reach it again through Edit profile's
     * sibling, and the one place that decides is the shared rule.
     */
    onboardingCompleted: profile?.stage === "onboarding_completed",
    alreadyChosen: profile?.relationshipStatus === "never_married",
  })
    ? relationshipOptions
    : establishedRelationshipOptions;

  const needsAcknowledgement = needsExpandedEligibilityAcknowledgement(
    value,
    acknowledged ? new Date().toISOString() : null,
  );

  async function submit() {
    if (!value) return;

    if (needsAcknowledgement) {
      setError(t("onboarding.relationship.acknowledgeError"));
      return;
    }

    setPending(true);
    setError(null);

    const result = await saveRelationship(value, acknowledged);

    if (!result.ok) {
      setError(t(result.messageKey));
      setPending(false);
      return;
    }

    const next = await refresh();
    setPending(false);
    router.push(nextRouteFor(next));
  }

  return (
    <Step
      step="relationship"
      title={t("onboarding.relationship.title")}
      lede={t("onboarding.relationship.lede")}
      onContinue={() => void submit()}
      canContinue={value !== null && !needsAcknowledgement}
      pending={pending}
      error={error}
    >
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t("onboarding.relationship.title")}
        style={{ gap: space.md }}
      >
        {options.map((option) => (
          <SelectionCard
            key={option.value}
            label={t(option.labelKey)}
            description={t(option.descriptionKey)}
            selected={value === option.value}
            onPress={() => {
              setValue(option.value);
              /*
               * Changing the chapter clears the acknowledgement. Somebody who
               * ticked it, moved to "divorced" and came back must tick it
               * again -- carrying it across would record a confirmation given
               * while looking at a different screen.
               */
              setAcknowledged(false);
              if (error) setError(null);
            }}
          />
        ))}
      </View>

      {/*
        Inline, below the options, rather than in a modal.

        A confirmation somebody has to dismiss before continuing is a
        confirmation they will dismiss without reading. This one sits where the
        consequence is, stays on screen while they think about it, and cannot be
        got past -- `canContinue` is false until it is ticked, and the database
        refuses the status without it regardless of what this screen does.
      */}
      {value === "never_married" ? (
        <View style={{ marginTop: space.lg, gap: space.sm }}>
          <Text variant="labelSm">
            {t("onboarding.relationship.acknowledgeTitle")}
          </Text>
          <Text variant="caption" tone="muted">
            {t("onboarding.relationship.acknowledgeLede")}
          </Text>
          <Text variant="caption" tone="subtle">
            {t("onboarding.relationship.acknowledgeDetail")}
          </Text>
          {/*
            Shown on this client too, even though a build new enough to offer
            this option can obviously render it. The member may have Eraya on a
            second phone, and the sentence is about their account rather than
            about the app they happen to be holding.
          */}
          <Text variant="caption" tone="subtle">
            {t("onboarding.relationship.acknowledgeAppNotice")}
          </Text>
          <View style={{ marginTop: space.xs }}>
            <SelectionCard
              label={t("onboarding.relationship.acknowledgeConfirm")}
              selected={acknowledged}
              onPress={() => {
                setAcknowledged((was) => !was);
                if (error) setError(null);
              }}
            />
          </View>
        </View>
      ) : null}

      <Text variant="caption" tone="subtle" style={{ marginTop: space.xl }}>
        {t("onboarding.relationship.trustNote")}
      </Text>
    </Step>
  );
}
