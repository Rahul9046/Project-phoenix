import { Pressable, View } from "react-native";

import { DISCOVERY_REACHES, type DiscoveryReach } from "@eraya/discovery";

import { useT } from "@/features/i18n/LocaleProvider";
import { colors, hit, radius, space } from "@/theme/tokens";
import { Text } from "@/ui/Text";

/**
 * How far to look, offered widest first.
 *
 * Three pills rather than the filter sheet, and that separation is deliberate.
 * The sheet holds FILTERS -- things a member sets for this search and clears
 * again, counted by `countActiveFilters` and cleared by "clear filters". A
 * reach is a stored preference that outlives the session and follows them to
 * the website, so putting it behind "clear filters" would let a tap meant to
 * widen one search quietly reset something they chose weeks ago.
 *
 * ❗ Nothing here widens on its own. Every call is a press; the empty state
 * OFFERS a wider reach as a button and the member answers it or does not.
 *
 * Widest first because `country` is what everybody has until they change it,
 * and a row whose selected item is last reads as a decision somebody already
 * made for you.
 *
 * Rendered only when the column exists -- the parent decides that. Until the
 * migration is applied there is no preference to show and no write that could
 * land, and the deck behaves exactly as it does today: nationwide, nearest
 * first.
 */
export function ReachRow({
  reach,
  pending,
  overriddenByCityFilter,
  onChoose,
}: {
  reach: DiscoveryReach;
  pending: boolean;
  /**
   * A city picked by hand in the filter sheet beats the reach, because it is a
   * more precise statement of the same preference. Said out loud rather than
   * left as a control that mysteriously stops mattering.
   */
  overriddenByCityFilter: boolean;
  onChoose: (next: DiscoveryReach) => void;
}) {
  const t = useT();

  const labelFor: Record<DiscoveryReach, string> = {
    country: t("discovery.reachCountry"),
    state: t("discovery.reachState"),
    city: t("discovery.reachCity"),
  };

  return (
    <View style={{ gap: space.xs }}>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t("discovery.reachLabel")}
        style={{ flexDirection: "row", flexWrap: "wrap", gap: space.xs }}
      >
        {DISCOVERY_REACHES.map((option) => {
          const on = option === reach;

          return (
            <Pressable
              key={option}
              accessibilityRole="radio"
              accessibilityState={{
                selected: on,
                disabled: overriddenByCityFilter || pending,
              }}
              accessibilityLabel={labelFor[option]}
              disabled={overriddenByCityFilter || pending}
              onPress={() => onChoose(option)}
              style={{
                minHeight: hit.min,
                justifyContent: "center",
                paddingHorizontal: space.md,
                borderRadius: radius.pill,
                borderWidth: 1,
                opacity: overriddenByCityFilter ? 0.5 : 1,
                borderColor: on ? colors.ember : colors.lineStrong,
                backgroundColor: on ? colors.ember : colors.surface,
              }}
            >
              <Text
                variant="label"
                style={{ color: on ? colors.canvas : colors.inkMuted }}
              >
                {labelFor[option]}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {overriddenByCityFilter ? (
        <Text variant="caption" style={{ color: colors.inkSubtle }}>
          {t("discovery.reachPinnedByFilter")}
        </Text>
      ) : null}
    </View>
  );
}
