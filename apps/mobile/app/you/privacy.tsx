import { useCallback, useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { colors, hit, iconSize, radius, space } from "@/theme/tokens";
import { Screen } from "@/ui/Screen";
import { Card } from "@/ui/Surface";
import { Text } from "@/ui/Text";
import { useToast } from "@/ui/Toast";
import { useT } from "@/features/i18n/LocaleProvider";
import {
  type PhotoVisibility,
  readPhotoVisibility,
  savePhotoVisibility,
} from "@/features/account/photo-privacy";
import type { TranslationKey } from "@eraya/i18n";

/**
 * What other members can see, and the one part of it the member decides.
 *
 * The list below is every line a fact about the system as it stands, not an
 * intention. Each one is enforced by a policy or by the shape of `member_card`
 * -- there is no cross-member read on `profiles`, no directory, and no way to
 * message someone who has not agreed -- which is why they can be stated this
 * plainly. When something here stops being true, this screen changes on the
 * same day.
 *
 * The photograph control sits ABOVE them, because it is the only thing on this
 * screen somebody can act on and the rest is policy. A setting buried under
 * eight paragraphs is a setting nobody finds.
 */
const POINTS = [
  "account.privacyPoint1",
  "mobileAccount.privacyPointProfileFields",
  "account.privacyPoint3",
  "mobileAccount.privacyPointContact",
  "mobileAccount.privacyPointPassing",
  "account.privacyPoint6",
  "mobileAccount.privacyPointReceipts",
  "mobileAccount.privacyPointBlocking",
] as const satisfies readonly TranslationKey[];

const OPTIONS = [
  {
    value: "eligible_members",
    label: "photos.visibility.eligibleMembers",
    hint: "photos.visibility.eligibleMembersHint",
  },
  {
    value: "connections_only",
    label: "photos.visibility.connectionsOnly",
    hint: "photos.visibility.connectionsOnlyHint",
  },
] as const satisfies readonly {
  value: PhotoVisibility;
  label: TranslationKey;
  hint: TranslationKey;
}[];

export default function Privacy() {
  const t = useT();
  const toast = useToast();

  /**
   * `null` while the current value is being read, and after a read that failed.
   *
   * Both render nothing, deliberately. A control that has not yet learned which
   * option is selected would have to guess, and the only guess available --
   * "visible to everyone" -- is the one that could tell somebody their
   * photographs are public when they are not. One quiet render is the cheap
   * failure; see `features/account/photo-privacy.ts`.
   */
  const [choice, setChoice] = useState<PhotoVisibility | null>(null);
  const [pending, setPending] = useState<PhotoVisibility | null>(null);

  useEffect(() => {
    let alive = true;
    void readPhotoVisibility().then((settings) => {
      if (alive && settings.available) setChoice(settings.visibility);
    });
    return () => {
      alive = false;
    };
  }, []);

  const choose = useCallback(
    async (wanted: PhotoVisibility) => {
      if (pending || wanted === choice) return;

      setPending(wanted);
      const result = await savePhotoVisibility(wanted);
      setPending(null);

      if (!result.ok) {
        // The old value stays selected. Moving the tick and then failing would
        // leave somebody believing they had restricted their photographs while
        // every eligible member could still open them.
        toast.show(t("photos.visibility.failed"), "danger");
        return;
      }

      setChoice(wanted);
      toast.show(t("photos.visibility.saved"), "positive");
    },
    [choice, pending, t, toast],
  );

  return (
    <Screen>
      <Text variant="body" tone="muted">
        What follows is what Eraya does today, not what it intends to do.
      </Text>

      {choice !== null ? (
        <View style={{ marginTop: space.xl }}>
          <Text variant="label">{t("photos.visibility.title")}</Text>
          <Text variant="bodySm" tone="muted" style={{ marginTop: space.sm }}>
            {t("photos.visibility.lede")}
          </Text>

          {/*
            The group role goes on a View inside the Card, not on the Card.
            `Card` deliberately exposes only `accessibilityLabel` -- it is a
            surface, and letting a caller give it an arbitrary role is how a
            decorative container ends up announcing itself as a control.
          */}
          <Card style={{ marginTop: space.lg }}>
            <View
              accessibilityRole="radiogroup"
              accessibilityLabel={t("photos.visibility.groupLabel")}
            >
              {OPTIONS.map((option, index) => {
                const selected = choice === option.value;

                return (
                  <Pressable
                    key={option.value}
                    accessibilityRole="radio"
                    accessibilityState={{
                      selected,
                      disabled: pending !== null,
                    }}
                    accessibilityLabel={`${t(option.label)}. ${t(option.hint)}`}
                    disabled={pending !== null}
                    onPress={() => void choose(option.value)}
                    style={({ pressed }) => ({
                      minHeight: hit.control,
                      flexDirection: "row",
                      alignItems: "flex-start",
                      gap: space.md,
                      paddingVertical: space.md,
                      paddingHorizontal: space.sm,
                      marginTop: index > 0 ? space.xs : 0,
                      borderRadius: radius.md,
                      backgroundColor: pressed ? colors.sand : "transparent",
                      opacity:
                        pending !== null && pending !== option.value ? 0.5 : 1,
                    })}
                  >
                    <View style={{ flex: 1 }}>
                      <Text variant="body">{t(option.label)}</Text>
                      <Text
                        variant="bodySm"
                        tone="muted"
                        style={{ marginTop: space.xxs }}
                      >
                        {t(option.hint)}
                      </Text>
                    </View>

                    {selected ? (
                      <Ionicons
                        name="checkmark"
                        size={iconSize.md}
                        color={colors.ember}
                        style={{ marginTop: 2 }}
                      />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </Card>

          {/*
            Shown before the choice is made, not as an apology afterwards. A
            photograph already on somebody's screen cannot be recalled, and the
            member deciding to restrict theirs is the one person who needs to
            know that.
          */}
          <Text variant="bodySm" tone="subtle" style={{ marginTop: space.md }}>
            {t("photos.visibility.delay")}
          </Text>
        </View>
      ) : null}

      <Card style={{ marginTop: space.xl }}>
        <View style={{ gap: space.lg }}>
          {POINTS.map((point) => (
            <View
              key={point}
              style={{ flexDirection: "row", gap: space.md, alignItems: "flex-start" }}
            >
              <Ionicons
                name="checkmark-circle-outline"
                size={iconSize.md}
                color={colors.positive}
                style={{ marginTop: 1 }}
              />
              <Text variant="bodySm" tone="muted" style={{ flex: 1 }}>
                {t(point)}
              </Text>
            </View>
          ))}
        </View>
      </Card>

      <Card tone="sand" style={{ marginTop: space.xl }}>
        <Text variant="label">{t("mobileAccount.stillBuildingTitle")}</Text>
        <Text variant="bodySm" tone="muted" style={{ marginTop: space.sm }}>
          {t("mobileAccount.stillBuildingBody")}
        </Text>
      </Card>
    </Screen>
  );
}
