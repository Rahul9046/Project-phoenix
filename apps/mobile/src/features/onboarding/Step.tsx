import type { ReactNode } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LanguageSwitcher } from "@/features/i18n/LanguageSwitcher";
import { useT } from "@/features/i18n/LocaleProvider";
import { colors, iconSize, radius, space } from "@/theme/tokens";
import { Button, IconButton } from "@/ui/Button";
import { Screen } from "@/ui/Screen";
import { Text } from "@/ui/Text";

/**
 * One question, and the frame around it.
 *
 * Onboarding is a sequence of screens that differ only in the question and the
 * control that answers it, so everything else -- the back affordance, the
 * progress, the heading, the button pinned to the bottom -- is decided once
 * here. That is what keeps it feeling like one conversation rather than seven
 * forms, and it makes adding or reordering a step a change in one place.
 *
 * The continue button sits at the bottom above the safe area, not at the end of
 * the content. On a phone the thumb is at the bottom, and a button that moves
 * with the content is a button that has to be hunted for.
 */

/*
 * The phone step is deliberately absent for the private Android beta.
 *
 * The app cannot send an SMS: Eraya holds no DLT registration, so the OTP API
 * has no template to send through, and asking for a number in order to fail is
 * worse than not asking. The screen, the provider calls and every server-side
 * limit are untouched and still used by the website, which verifies through
 * MSG91's widget and works today -- this is only the sequence a person walks on
 * a phone. Putting "phone" back at the head of this list, restoring the two
 * navigations in `features/auth/routing.ts` and the action in
 * `app/you/verification.tsx` is the whole of the way back.
 */
export const onboardingSteps = [
  "name",
  "birthday",
  "gender",
  "seeking",
  "city",
  "relationship",
  "religion",
  "languages",
  /*
   * The two optional questions, counted in the progress bar.
   *
   * Leaving an optional step out of the count would be tempting and wrong: the
   * bar tells somebody how far through they are, and a step that appears
   * without having been counted makes it go backwards. "photo" has always been
   * in this list for the same reason, and has never been required either.
   */
  "story",
  "photo",
] as const;

export type OnboardingStepName = (typeof onboardingSteps)[number];

export function Step({
  step,
  title,
  lede,
  children,
  continueLabel,
  onContinue,
  canContinue,
  pending = false,
  error,
  secondary,
  canGoBack = true,
  progress = true,
}: {
  /**
   * Which question this is, for the progress bar.
   *
   * Optional, because this frame is also used by a screen that is not one of
   * the questions -- the phone step, which the beta does not ask and which the
   * account area used to open on its own. Without a step there is no position
   * to report, so the bar is left out rather than guessed at.
   */
  step?: OnboardingStepName;
  title: string;
  /** One line under the heading. Two at most -- this is not a page of copy. */
  lede?: string;
  children: ReactNode;
  /** Defaults to the ordinary "Continue", translated. */
  continueLabel?: string;
  onContinue: () => void;
  canContinue: boolean;
  pending?: boolean;
  error?: string | null;
  /** A quiet alternative under the primary button, e.g. "I'd rather not say". */
  secondary?: ReactNode;
  canGoBack?: boolean;
  /**
   * Set false when the screen is being shown outside onboarding.
   *
   * The phone step is reachable from the account area now that verification can
   * be done late, and "step 1 of 9" is a lie told to somebody who finished all
   * nine months ago -- it says there are eight questions left when there are
   * none. The frame is still the right one; only the progress is wrong.
   */
  progress?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const t = useT();
  const index = step ? onboardingSteps.indexOf(step) : -1;

  return (
    <View style={{ flex: 1, backgroundColor: colors.canvas }}>
      <View
        style={{
          paddingTop: insets.top + space.sm,
          paddingHorizontal: space.md,
          flexDirection: "row",
          alignItems: "center",
          gap: space.sm,
        }}
      >
        {/*
          Always a box of the same size, sometimes with a control in it.

          This used to render the button or a spacer, which meant the first child
          of this row changed type whenever `router.canGoBack()` changed -- and
          that is read during render, so it changes underneath a screen while the
          stack is being rewritten. Swapping an element's type makes React unmount
          one view and mount another, which is the last thing wanted mid
          transition on a renderer that has just been asked to move the siblings
          beside it.

          The slot is now constant and only its contents come and go.
        */}
        <View style={{ width: 44 }}>
          {canGoBack && router.canGoBack() ? (
            <IconButton
              accessibilityLabel={t("common.back")}
              onPress={() => router.back()}
              icon={
                <Ionicons
                  name="chevron-back"
                  size={iconSize.lg}
                  color={colors.ink}
                />
              }
            />
          ) : null}
        </View>

        {progress && index >= 0 ? (
          <Progress index={index} total={onboardingSteps.length} />
        ) : (
          // The bar's slot, kept so the language control stays where it is and
          // the row does not reflow between the two uses of this screen.
          <View style={{ flex: 1 }} />
        )}

        {/*
          The slot on the right was an empty 44pt spacer, kept so the progress
          bar stayed centred against the back button. It now holds the language
          control.

          Reachable from every step, not only the first screen: somebody three
          questions in who realises they would rather read this in Tamil should
          not have to finish the form in a language they are struggling with, and
          the alternative -- abandoning onboarding and finding the setting
          afterwards -- means answering these questions twice.
        */}
        <LanguageSwitcher />
      </View>

      <Screen bottomSpace={0} contentStyle={{ flexGrow: 1 }}>
        <Text variant="display" style={{ marginTop: space.xl }}>
          {title}
        </Text>

        {lede ? (
          <Text variant="body" tone="muted" style={{ marginTop: space.md }}>
            {lede}
          </Text>
        ) : null}

        <View style={{ marginTop: space.section, flex: 1 }}>{children}</View>

        {error ? (
          <Text
            variant="bodySm"
            tone="danger"
            accessibilityLiveRegion="polite"
            style={{ marginTop: space.lg }}
          >
            {error}
          </Text>
        ) : null}
      </Screen>

      <View
        style={{
          paddingHorizontal: space.gutter,
          paddingTop: space.lg,
          paddingBottom: insets.bottom + space.lg,
          borderTopWidth: 1,
          borderTopColor: colors.line,
          backgroundColor: colors.canvas,
          gap: space.sm,
        }}
      >
        <Button
          label={continueLabel ?? t("common.continue")}
          onPress={onContinue}
          disabled={!canContinue}
          loading={pending}
        />
        {secondary ? (
          <View style={{ alignItems: "center" }}>{secondary}</View>
        ) : null}
      </View>
    </View>
  );
}

/**
 * How far along, as segments rather than a percentage.
 *
 * Seven short bars say "seven questions, you are on the third". A single filling
 * bar says "43%", which is a number nobody wanted and which makes the remaining
 * work feel unbounded.
 */
function Progress({ index, total }: { index: number; total: number }) {
  const t = useT();

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={t("onboarding.stepOf", {
        current: index + 1,
        total,
      })}
      style={{
        flex: 1,
        flexDirection: "row",
        gap: space.xs,
        alignItems: "center",
      }}
    >
      {Array.from({ length: total }).map((_, i) => (
        <View
          key={i}
          style={{
            flex: 1,
            height: 3,
            borderRadius: radius.pill,
            backgroundColor: i <= index ? colors.ember : colors.line,
          }}
        />
      ))}
    </View>
  );
}
