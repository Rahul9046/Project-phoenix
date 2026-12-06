import { useCallback, useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { useT } from "@/features/i18n/LocaleProvider";
import {
  readOpenness,
  saveOpenness,
  type OpennessState,
} from "@/features/eligibility/data";
import { colors, hit, iconSize, radius, space } from "@/theme/tokens";
import { Card } from "@/ui/Surface";
import { Text } from "@/ui/Text";
import { useToast } from "@/ui/Toast";
import type { TranslationKey } from "@eraya/i18n";

/**
 * Whether this member is open to being introduced to never-married members.
 *
 * ---------------------------------------------------------------------------
 * Neither option is selected until they answer
 * ---------------------------------------------------------------------------
 * `open_to_never_married` is three-state: null means nobody has asked, which is
 * where every member who existed before this question still is. Null renders
 * with no tick at all, and that is the point rather than an oversight --
 * preselecting "no" would be the product answering on the member's behalf,
 * which is exactly what "do not opt existing members in" forbids. It would also
 * destroy the only record of the difference between a member who declined and
 * one who has never seen this screen.
 *
 * The photograph control two screens away renders the opposite way, and the
 * difference is worth knowing: that setting DESCRIBES what is already true of
 * somebody's pictures, so showing the current state as selected is honest.
 * This one is a decision nobody has taken.
 *
 * ---------------------------------------------------------------------------
 * Absent entirely in four situations
 * ---------------------------------------------------------------------------
 * `readOpenness` returns `available: false` for all of them, because the right
 * answer to each is the same: the migration is not applied yet, the expansion
 * is switched off, this member is themselves never-married (so their answer
 * could not matter), or the read failed. A control somebody can press that
 * changes nothing is worse than no control.
 */

const OPTIONS = [
  {
    value: false,
    label: "eligibility.opennessClosed",
    hint: "eligibility.opennessClosedHint",
  },
  {
    value: true,
    label: "eligibility.opennessOpen",
    hint: "eligibility.opennessOpenHint",
  },
] as const satisfies readonly {
  value: boolean;
  label: TranslationKey;
  hint: TranslationKey;
}[];

export function OpennessControl() {
  const t = useT();
  const toast = useToast();

  const [state, setState] = useState<OpennessState>({ available: false });
  const [pending, setPending] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    void readOpenness().then((next) => {
      if (alive) setState(next);
    });
    return () => {
      alive = false;
    };
  }, []);

  const choice = state.available ? state.open : null;

  const choose = useCallback(
    async (wanted: boolean) => {
      if (pending !== null || wanted === choice) return;

      setPending(wanted);
      const saved = await saveOpenness(wanted);
      setPending(null);

      if (!saved) {
        /*
         * The previous selection stays. Moving the tick and then failing would
         * leave somebody believing they had opened up -- or closed down -- when
         * the database still holds the other answer.
         */
        toast.show(t("eligibility.opennessFailed"), "danger");
        return;
      }

      setState({ available: true, open: wanted });
      toast.show(t("eligibility.opennessSaved"), "positive");
    },
    [choice, pending, t, toast],
  );

  if (!state.available) return null;

  return (
    <View style={{ marginTop: space.section }}>
      <Text variant="eyebrow" tone="subtle">
        {t("eligibility.opennessTitle")}
      </Text>
      <Text variant="bodySm" tone="muted" style={{ marginTop: space.md }}>
        {t("eligibility.opennessLede")}
      </Text>

      {/*
        The group role goes on a View inside the Card, not on the Card itself.
        `Card` exposes only `accessibilityLabel` on purpose -- it is a surface,
        and letting a caller give it an arbitrary role is how a decorative
        container ends up announcing itself as a control. The photograph screen
        says the same thing where it does the same thing.
      */}
      <Card style={{ marginTop: space.lg }}>
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={t("eligibility.opennessGroupLabel")}
        >
          {OPTIONS.map((option, index) => {
            const selected = choice === option.value;

            return (
              <Pressable
                key={String(option.value)}
                accessibilityRole="radio"
                accessibilityState={{ selected, disabled: pending !== null }}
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
                  opacity: pending !== null && pending !== option.value ? 0.5 : 1,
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
                  />
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </Card>

      {/*
        Always shown, not only after a change. Somebody weighing "yes" needs to
        know that changing their mind later will not take away a conversation
        they are already in -- it will not; the rule has an explicit exception
        for a connection that already exists -- and reading that only after it
        has happened is being treated badly either way.
      */}
      <Text variant="caption" tone="subtle" style={{ marginTop: space.md }}>
        {t("eligibility.opennessKept")}
      </Text>
    </View>
  );
}
