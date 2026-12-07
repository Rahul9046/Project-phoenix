import { useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";

import { useT } from "@/features/i18n/LocaleProvider";
import { routes } from "@/features/auth/routing";
import { saveStory } from "@/features/onboarding/data";
import { Step } from "@/features/onboarding/Step";
import { useMyDetails } from "@/features/members/me";
import { colors, radius, space } from "@/theme/tokens";
import { TextButton } from "@/ui/Button";
import { Field } from "@/ui/Input";
import { Text } from "@/ui/Text";

/**
 * The two optional questions, asked in the sequence for the first time.
 *
 * ---------------------------------------------------------------------------
 * Why this screen exists
 * ---------------------------------------------------------------------------
 * 8 of the 102 onboarded members have written anything about themselves and 7
 * have said what they are hoping for, while religion, languages and city sit at
 * or near 100% because onboarding insists on them. The difference is not that
 * members refuse to write -- `saveStory` has existed in this app since the
 * first release -- it is that the only way to reach it was Edit profile, a
 * screen somebody had to go looking for.
 *
 * Meanwhile the median member passes on 66.7% of the profiles they are shown
 * and the p90 passes on 100%. A deck of near-empty cards is a plausible driver
 * of that, and it is worth naming as what it is: an inference, with no A/B
 * evidence behind it. What is not an inference is that 90% of profiles have
 * nothing in them, and that nothing ever asked.
 *
 * ---------------------------------------------------------------------------
 * A prompt rather than a blank box
 * ---------------------------------------------------------------------------
 * "Tell us about yourself" in an empty field is the hardest question in
 * software. So the hints are concrete, the placeholders are a real answer
 * somebody might give, and the three suggestions underneath each take one
 * sentence to answer -- questions, not polished sample profiles, because a
 * finished-looking example is intimidating in its own way.
 *
 * ---------------------------------------------------------------------------
 * ❗ Optional means optional
 * ---------------------------------------------------------------------------
 * `canContinue` is unconditionally true and the primary button changes its own
 * label rather than refusing, exactly as the photograph step does: skipping
 * here is just continuing. No validation, no minimum length, no nag.
 *
 * And it must never become a gate. `nextRouteFor` deliberately does not know
 * about this screen, for the same reason it does not know about the photograph
 * step -- "has written nothing" can never mean "unfinished", or the 94 members
 * who already have nothing written would be pulled back into onboarding on
 * their next sign-in. It is reached by the languages step navigating here,
 * once, and it hands on to the photograph step.
 */
export default function StoryStep() {
  const t = useT();

  /*
   * Seeded from what is stored, so the step can be revisited without wiping a
   * paragraph. `useMyDetails` already reads both columns for the account
   * screens; the session snapshot does not carry them.
   */
  const { details, loading } = useMyDetails();

  const [about, setAbout] = useState<string | null>(null);
  const [lookingFor, setLookingFor] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /*
   * `null` means "not edited on this screen", so the stored value shows
   * through until the member touches the field. Two separate pieces of state
   * rather than seeding in an effect: an effect would overwrite what somebody
   * had already started typing when the read finally landed.
   */
  const aboutValue = about ?? details.about ?? "";
  const lookingForValue = lookingFor ?? details.lookingFor ?? "";

  const wrote =
    aboutValue.trim().length > 0 || lookingForValue.trim().length > 0;

  async function submit() {
    if (pending) return;

    setPending(true);
    setError(null);

    /*
     * Both fields always, so clearing one on a return visit clears the column.
     * `saveStory` turns blank into NULL rather than into "", which is the
     * difference between "said nothing" and "said something empty" to
     * `profileCompleteness` and to every count in the analysis.
     */
    const result = await saveStory({
      about: aboutValue,
      lookingFor: lookingForValue,
    });

    setPending(false);

    if (!result.ok) {
      setError(t("onboarding.story.saveFailed"));
      return;
    }

    router.push(routes.photo);
  }

  /*
   * Skipping does not write.
   *
   * Sending two empty strings would be simpler and would also delete the
   * paragraph of somebody who typed one, changed their mind about this screen
   * and pressed Skip. Skip means "leave it as it is", which for almost
   * everybody is "leave it empty".
   */
  function skip() {
    if (pending) return;
    router.push(routes.photo);
  }

  return (
    <Step
      step="story"
      title={t("onboarding.story.title")}
      lede={t("onboarding.story.lede")}
      continueLabel={wrote ? t("common.continue") : t("onboarding.story.skipCta")}
      onContinue={() => void submit()}
      canContinue
      pending={pending}
      error={error}
      secondary={
        wrote ? (
          <TextButton
            label={t("onboarding.story.skipCta")}
            tone="muted"
            disabled={pending}
            onPress={skip}
          />
        ) : undefined
      }
    >
      <Field
        label={t("onboarding.story.aboutLabel")}
        hint={t("onboarding.story.aboutHint")}
        value={aboutValue}
        onChangeText={(next) => {
          setAbout(next);
          if (error) setError(null);
        }}
        placeholder={t("onboarding.story.aboutPlaceholder")}
        editable={!loading && !pending}
        multiline
        maxLength={1200}
        style={{ minHeight: 130, textAlignVertical: "top" }}
      />

      {/*
        Three suggestions, each answerable in a sentence. Sand rather than a
        bordered card: it is help with the question above it, not a second
        thing to read.
      */}
      <View
        style={{
          marginTop: space.lg,
          padding: space.lg,
          borderRadius: radius.lg,
          backgroundColor: colors.sand,
        }}
      >
        <Text variant="labelSm" tone="muted">
          {t("onboarding.story.ideasTitle")}
        </Text>
        <View style={{ marginTop: space.sm, gap: space.xs }}>
          <Text variant="bodySm" tone="subtle">
            {t("onboarding.story.idea1")}
          </Text>
          <Text variant="bodySm" tone="subtle">
            {t("onboarding.story.idea2")}
          </Text>
          <Text variant="bodySm" tone="subtle">
            {t("onboarding.story.idea3")}
          </Text>
        </View>
      </View>

      <Field
        label={t("onboarding.story.lookingForLabel")}
        hint={t("onboarding.story.lookingForHint")}
        value={lookingForValue}
        onChangeText={(next) => {
          setLookingFor(next);
          if (error) setError(null);
        }}
        placeholder={t("onboarding.story.lookingForPlaceholder")}
        editable={!loading && !pending}
        multiline
        maxLength={600}
        containerStyle={{ marginTop: space.xl }}
        style={{ minHeight: 90, textAlignVertical: "top" }}
      />
    </Step>
  );
}
