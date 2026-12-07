import { useCallback, useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { useT } from "@/features/i18n/LocaleProvider";
import {
  type DigestPreference,
  readDigestSettings,
  saveDigestPreference,
} from "@/features/account/notifications";
import { colors, hit, iconSize, radius, space } from "@/theme/tokens";
import { Screen } from "@/ui/Screen";
import { Card } from "@/ui/Surface";
import { Text } from "@/ui/Text";
import { useToast } from "@/ui/Toast";

/**
 * Turning the activity email on, or off again, from the app.
 *
 * ---------------------------------------------------------------------------
 * Three states on screen, not two
 * ---------------------------------------------------------------------------
 * `activity_digest` is nullable and null means "never asked", which is true of
 * 86 of the 102 onboarded members. So this renders as two unchosen options
 * until somebody chooses one, and the panel reads as an offer rather than as a
 * setting that is already doing something.
 *
 * ❗ Two explicit choices rather than a `Switch`, and the reason is that a
 * switch has no way to look un-answered. An off switch says "off", which is a
 * claim about a decision the member has not made -- and it would be the app
 * answering a consent question on their behalf. The same reasoning shapes the
 * religion field, the openness control and the website's own panel.
 *
 * ---------------------------------------------------------------------------
 * `loaded` is separate from the value, and that is load-bearing
 * ---------------------------------------------------------------------------
 * `null` is a real preference here, so it cannot double as "still loading" the
 * way it does on the privacy screen. A member who has declined and a member
 * whose state could not be read must look different: the first sees "Off"
 * ticked, the second sees nothing at all.
 *
 * Nothing at all is also what an unreachable schema renders -- an older build
 * against a database without the table, or no network. Showing a control whose
 * current value could not be read risks showing "off" to somebody who is on,
 * and a member who believes they have unsubscribed when they have not is the
 * worst thing this screen could say.
 */

export default function Notifications() {
  const t = useT();
  const toast = useToast();

  const [loaded, setLoaded] = useState(false);
  const [choice, setChoice] = useState<DigestPreference>(null);
  const [pending, setPending] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    void readDigestSettings().then((settings) => {
      if (!alive || !settings.available) return;
      setChoice(settings.preference);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const choose = useCallback(
    async (wanted: boolean) => {
      if (pending !== null || wanted === choice) return;

      setPending(wanted);
      const result = await saveDigestPreference(wanted);
      setPending(null);

      if (!result.ok) {
        /*
         * The old value stays ticked. Moving the tick and then failing would
         * leave somebody believing they had unsubscribed, which is the one
         * mistake this screen must not make -- they would stop looking at the
         * inbox and the emails would keep arriving.
         */
        toast.show(t("account.notifications.failed"), "danger");
        return;
      }

      setChoice(wanted);
      toast.show(t("account.notifications.saved"), "positive");
    },
    [choice, pending, t, toast],
  );

  return (
    <Screen>
      <Text variant="body" tone="muted">
        {t("account.notifications.lede")}
      </Text>

      {/*
        The sentence that actually decides it, above the control rather than
        under it.

        Somebody weighing whether to let a product like this into their inbox is
        really asking what a person looking over their shoulder would see. The
        answer -- no names, no photographs, and never anything anybody wrote --
        is a promise the digest worker keeps and `digest-copy.test.ts` enforces,
        so it can be stated this plainly.
      */}
      <Card tone="sand" style={{ marginTop: space.lg }}>
        <View style={{ flexDirection: "row", gap: space.md }}>
          <Ionicons
            name="eye-off-outline"
            size={iconSize.md}
            color={colors.inkMuted}
          />
          <Text variant="bodySm" tone="muted" style={{ flex: 1 }}>
            {t("account.notifications.note")}
          </Text>
        </View>
      </Card>

      {loaded ? (
        <Card style={{ marginTop: space.xl }}>
          {/*
            The group role goes on a View inside the Card, not on the Card
            itself -- `Card` is a surface and exposes only a label, so a
            decorative container can never announce itself as a control. The
            privacy screen does the same.
          */}
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={t("account.notifications.toggleLabel")}
          >
            {([true, false] as const).map((value, index) => {
              const selected = choice === value;
              const label = value
                ? t("account.notifications.on")
                : t("account.notifications.off");

              return (
                <Pressable
                  key={String(value)}
                  accessibilityRole="radio"
                  accessibilityState={{
                    selected,
                    disabled: pending !== null,
                  }}
                  accessibilityLabel={label}
                  disabled={pending !== null}
                  onPress={() => void choose(value)}
                  style={({ pressed }) => ({
                    minHeight: hit.control,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: space.md,
                    paddingVertical: space.md,
                    paddingHorizontal: space.sm,
                    marginTop: index > 0 ? space.xs : 0,
                    borderRadius: radius.md,
                    backgroundColor: pressed ? colors.sand : "transparent",
                    opacity:
                      pending !== null && pending !== value ? 0.5 : 1,
                  })}
                >
                  <Text variant="body" style={{ flex: 1 }}>
                    {label}
                  </Text>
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
      ) : null}
    </Screen>
  );
}
