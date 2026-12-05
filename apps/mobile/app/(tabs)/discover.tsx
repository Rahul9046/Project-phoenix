import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";

import {
  DEFAULT_DISCOVERY_REACH,
  beyondReach,
  localityTier,
  widerReach,
  type DiscoveryReach,
} from "@eraya/discovery";

import { ConnectionMoment } from "@/features/connections/ConnectionMoment";
import { DeckCard } from "@/features/discovery/DeckCard";
import { contextFor } from "@/features/discovery/MemberCard";
import { useMyDetails } from "@/features/members/me";
import { FilterSheet } from "@/features/discovery/FilterSheet";
import { ReachRow } from "@/features/discovery/ReachRow";
import {
  DISCOVERY_PAGE_SIZE,
  expressInterest,
  getDiscoveryAvailability,
  getDiscoveryReach,
  getIntroductions,
  revertLastPass,
  revertsRemaining,
  setDiscoveryReach,
  withPhotoUrls,
  type AvailabilityResult,
  type ReachSettings,
} from "@/features/members/data";
import {
  countActiveFilters,
  emptyFilters,
  type DiscoveryFilters,
  type Member,
} from "@/features/members/types";
import { colors, hit, iconSize, layout, radius, space } from "@/theme/tokens";
import { TextButton } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { EmptyState, ErrorState, SkeletonRow } from "@/ui/States";
import { useToast } from "@/ui/Toast";
import { ScreenTitle } from "@/ui/ScreenTitle";
import { useT } from "@/features/i18n/LocaleProvider";

/**
 * Discover, one person at a time.
 *
 * This was a scrolling list, and it is a deck now because a list invites
 * comparison: two faces on a screen are two faces being weighed against each
 * other, which is the quickest way to turn people into options. One person
 * filling the screen asks one question, and the only way to the next person is
 * to answer it.
 *
 * What is deliberately kept from the list version, because it is the difference
 * between this and the products it now resembles:
 *
 * Their own words are on the card. Three lines of `about`, not a face and a
 * name, and the whole profile is one tap away. Deciding from a photograph alone
 * remains the thing Eraya exists to avoid; the deck changes the pacing, not the
 * grounds for the decision.
 *
 * Nothing is endless. The deck runs out, a new set is chosen each morning, and
 * the ordering is a per-viewer daily hash -- so refreshing is not a slot machine
 * and the same people stay in the same order all day.
 *
 * A pass can be taken back. One mis-tap otherwise removes somebody permanently,
 * and on a deck the taps come faster than they did on a list, which makes the
 * allowance matter more here than it did there. It is counted in the database.
 */

type Loaded = Member & { photoUrl: string | null };

export default function Discover() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { details } = useMyDetails();
  const toast = useToast();

  const [filters, setFilters] = useState<DiscoveryFilters>(emptyFilters);
  const [members, setMembers] = useState<Loaded[]>([]);
  const [cursor, setCursor] = useState(0);
  const [page, setPage] = useState(0);
  const [exhausted, setExhausted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [deciding, setDeciding] = useState<"interested" | "passed" | null>(null);
  const [reverts, setReverts] = useState(0);
  const [connectedWith, setConnectedWith] = useState<Member | null>(null);
  /*
   * The stored reach, and how many people lie beyond it.
   *
   * `{ available: false }` until the migration is applied, which is the state
   * every installed build is in on the day it ships. The control is simply not
   * drawn then, and the deck behaves exactly as it always has.
   */
  const [reachSettings, setReachSettings] = useState<ReachSettings>({
    available: false,
  });
  const [reachPending, setReachPending] = useState(false);
  const [availability, setAvailability] = useState<AvailabilityResult>({
    available: false,
  });
  const fetchingMore = useRef(false);

  const load = useCallback(
    async (nextFilters: DiscoveryFilters, nextPage: number) => {
      const { members: found, failed: fetchFailed } = await getIntroductions(
        nextFilters,
        nextPage,
      );

      /*
       * A failed prefetch is not worth a screen. There are still cards in hand
       * -- that is the point of fetching early -- so it stays quiet and the next
       * prefetch tries again. Only a first page that fails leaves nothing to
       * show, and only then is there anything to tell the member about.
       */
      if (fetchFailed) {
        if (nextPage === 0) setFailed(true);
        return;
      }

      setFailed(false);
      const withPhotos = await withPhotoUrls(found);

      setExhausted(found.length < DISCOVERY_PAGE_SIZE);
      setMembers((current) =>
        nextPage === 0 ? withPhotos : [...current, ...withPhotos],
      );
      setPage(nextPage);
    },
    [],
  );

  /*
   * Read, never written. This is the only place the reach is fetched on mount,
   * and it stores what the database says rather than deciding anything -- the
   * requirement is that nothing widens a member's reach without them pressing
   * for it, and an effect that wrote here would be exactly that.
   */
  const loadReachContext = useCallback(async (nextFilters: DiscoveryFilters) => {
    const [reach, counts] = await Promise.all([
      getDiscoveryReach(),
      getDiscoveryAvailability(nextFilters),
    ]);
    setReachSettings(reach);
    setAvailability(counts);
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      await Promise.all([load(filters, 0), loadReachContext(filters)]);
      if (active) setLoading(false);
    })();
    return () => {
      active = false;
    };
    // Deliberately only on mount and on an explicit filter change, via `apply`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useFocusEffect(
    useCallback(() => {
      void revertsRemaining().then(setReverts);
    }, []),
  );

  const current = members[cursor] ?? null;
  const remaining = members.length - cursor;

  /*
   * Fetch the next page while there are still a few cards in hand.
   *
   * A list could wait until somebody scrolled to the bottom. A deck cannot: the
   * card after this one is the whole screen, so arriving at it and finding a
   * spinner is the entire interface stopping. Two cards of headroom is enough
   * for a page to arrive over a slow connection.
   */
  useEffect(() => {
    if (loading || exhausted || fetchingMore.current) return;
    if (remaining > 2) return;

    // A ref rather than state: this only guards against two fetches for the
    // same page, and nothing on screen changes while one is in flight -- there
    // are still cards in hand, which is the whole point of fetching early.
    fetchingMore.current = true;
    void (async () => {
      try {
        await load(filters, page + 1);
      } finally {
        fetchingMore.current = false;
      }
    })();
  }, [remaining, loading, exhausted, filters, page, load]);

  async function apply(next: DiscoveryFilters) {
    setFiltering(false);
    setFilters(next);
    setLoading(true);
    setMembers([]);
    setCursor(0);
    await Promise.all([load(next, 0), loadReachContext(next)]);
    setLoading(false);
  }

  /**
   * Save a reach the member pressed for, then deal a fresh deck.
   *
   * The reload is not optional: the deck in hand was selected under the old
   * reach, so leaving it would show cards the member has just asked not to see
   * -- or, widening, withhold the ones they asked for.
   */
  async function chooseReach(next: DiscoveryReach) {
    if (!reachSettings.available || next === reachSettings.reach) return;

    setReachPending(true);
    const saved = await setDiscoveryReach(next);
    setReachPending(false);

    if (!saved) {
      toast.show(t("failures.saveFailed"), "danger");
      return;
    }

    setReachSettings({ available: true, reach: next });
    setLoading(true);
    setMembers([]);
    setCursor(0);
    setExhausted(false);
    setPage(0);
    await Promise.all([load(filters, 0), loadReachContext(filters)]);
    setLoading(false);
  }

  async function decide(decision: "interested" | "passed") {
    if (!current || deciding) return;

    setDeciding(decision);
    void Haptics.impactAsync(
      decision === "interested"
        ? Haptics.ImpactFeedbackStyle.Medium
        : Haptics.ImpactFeedbackStyle.Light,
    );

    const result = await expressInterest(current.id, decision);

    if (!result.ok) {
      toast.show(t(result.messageKey), "danger");
      setDeciding(null);
      return;
    }

    /*
     * Both people said yes. Shown here rather than left for the connections tab,
     * because the moment belongs to the decision that caused it -- and because
     * the deck would otherwise move straight on as though nothing had happened.
     */
    if (decision === "interested" && result.connectionId) {
      setConnectedWith(current);
    } else if (decision === "passed") {
      void revertsRemaining().then(setReverts);
    }

    setCursor((index) => index + 1);
    setDeciding(null);
  }

  async function retry() {
    setLoading(true);
    setFailed(false);
    setCursor(0);
    await load(filters, 0);
    setLoading(false);
  }

  async function undo() {
    const restored = await revertLastPass();

    if (!restored) {
      toast.show(
        reverts > 0
          ? t("mobileDiscovery.nothingToBringBack")
          : t("mobileDiscovery.secondChancesUsed"),
      );
      return;
    }

    toast.show(t("mobileDiscovery.broughtBack"), "positive");
    setLoading(true);
    setMembers([]);
    setCursor(0);
    await load(filters, 0);
    void revertsRemaining().then(setReverts);
    setLoading(false);
  }

  const activeCount = countActiveFilters(filters);

  /*
   * The viewer's own city and languages, for the "also in Kolkata" line. Read
   * from their own profile rather than from a card -- there is no member_card
   * for yourself, and there should not be.
   */
  const me = {
    city: details.cityName,
    languages: details.languageNames,
  };

  /*
   * Where the card in hand is, relative to the reader.
   *
   * Computed from the city and state the card already carries, so this half of
   * the feature works whether or not the migration has been applied. The rule
   * lives in `@eraya/discovery` because the website answers the same question
   * and the two must not disagree about where somebody lives.
   */
  const whereIsCurrent = current
    ? localityTier(
        { city: details.cityName, state: details.stateName },
        { city: current.city, state: current.state },
      )
    : null;

  const localityLabel =
    whereIsCurrent === "city"
      ? t("discovery.groupInCity", { city: details.cityName ?? "" })
      : whereIsCurrent === "state"
        ? t("discovery.groupInState", { state: details.stateName ?? "" })
        : whereIsCurrent === "elsewhere"
          ? t("discovery.groupElsewhere")
          : null;

  const reach = reachSettings.available
    ? reachSettings.reach
    : DEFAULT_DISCOVERY_REACH;
  const wider = widerReach(reach);
  const beyond =
    availability.available && reachSettings.available
      ? beyondReach(reach, availability.counts)
      : 0;
  /** The place they narrowed to, named in the empty state. */
  const narrowedTo =
    reach === "city"
      ? details.cityName
      : reach === "state"
        ? details.stateName
        : null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.canvas }}>
      <View
        style={{
          paddingTop: insets.top + space.md,
          paddingHorizontal: space.gutter,
          paddingBottom: space.md,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: space.md,
        }}
      >
        <ScreenTitle
          title={t("shell.navDiscovery")}
          action={
            <>
              {reverts > 0 && cursor > 0 ? (
                <TextButton
                  label={t("discovery.undoPass")}
                  onPress={() => void undo()}
                />
              ) : null}

              <FilterButton
                activeCount={activeCount}
                onPress={() => setFiltering(true)}
              />
            </>
          }
          style={{ marginTop: 0 }}
        />
      </View>

      {/*
        Drawn only when the column exists. A control that cannot save would have
        the member press it, see nothing change, and conclude the app is broken
        -- the lesson `photo-privacy.ts` wrote down, and the reason the deck is
        left alone in that window rather than half-wired.
      */}
      {reachSettings.available ? (
        <View
          style={{
            width: "100%",
            maxWidth: layout.maxContentWidth,
            alignSelf: "center",
            paddingHorizontal: space.gutter,
            paddingBottom: space.md,
          }}
        >
          <ReachRow
            reach={reach}
            pending={reachPending}
            overriddenByCityFilter={filters.cityIds.length > 0}
            onChoose={(next) => void chooseReach(next)}
          />
        </View>
      ) : null}

      <View
        style={{
          flex: 1,
          width: "100%",
          maxWidth: layout.maxContentWidth,
          alignSelf: "center",
          paddingHorizontal: space.gutter,
          paddingBottom: insets.bottom + space.md,
        }}
      >
        {loading ? (
          <View style={{ flex: 1, gap: space.lg }}>
            <SkeletonRow />
            <SkeletonRow />
            <SkeletonRow />
          </View>
        ) : failed ? (
          /*
           * Checked before the empty state, and that order is the whole fix.
           * Both cases end with no cards; only one of them is true about the
           * product. Telling somebody Eraya has nobody for them today, when in
           * fact the request never arrived, is a discouraging thing to say and
           * it is not so.
           */
          <ErrorState onRetry={() => void retry()} />
        ) : current ? (
          <>
            {/*
              Said above the card rather than inside it. A card is a person, and
              the heading is about the set this person came from -- the same
              arrangement the website uses, where it is a section heading over a
              group.
            */}
            {localityLabel ? (
              <Text
                variant="eyebrow"
                style={{ color: colors.inkSubtle, paddingBottom: space.sm }}
              >
                {localityLabel}
              </Text>
            ) : null}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${current.firstName}, ${
                current.age ?? "age unknown"
              }. Opens their profile.`}
              onPress={() => router.push(`/member/${current.id}`)}
              style={{ flex: 1 }}
            >
              <DeckCard
                member={current}
                photoUrl={current.photoUrl}
                context={contextFor(current, me)}
              />
            </Pressable>

            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: space.xl,
                paddingTop: space.lg,
              }}
            >
              <DeckAction
                icon="close"
                label={`Not for me, pass on ${current.firstName}`}
                tone="quiet"
                disabled={deciding !== null}
                onPress={() => void decide("passed")}
              />

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Read more about ${current.firstName}`}
                onPress={() => router.push(`/member/${current.id}`)}
                style={{
                  minHeight: hit.min,
                  paddingHorizontal: space.lg,
                  justifyContent: "center",
                }}
              >
                <Text variant="label" style={{ color: colors.emberText }}>
                  Read more
                </Text>
              </Pressable>

              <DeckAction
                icon="heart"
                label={`Interested in ${current.firstName}`}
                tone="ember"
                disabled={deciding !== null}
                onPress={() => void decide("interested")}
              />
            </View>
          </>
        ) : activeCount > 0 ? (
          <EmptyState
            icon="options-outline"
            title={t("mobileDiscovery.noMatchesTitle")}
            body={t("mobileDiscovery.noMatchesBody")}
            actionLabel={t("mobileDiscovery.clearFilters")}
            onAction={() => void apply(emptyFilters)}
          />
        ) : narrowedTo && wider && beyond > 0 ? (
          /*
           * Narrowed, empty, and there really are people further away.
           *
           * The count comes from `discovery_availability`, which shares its
           * eligibility clause with the deck -- one SQL function, two callers --
           * so this number cannot turn out to be nobody once the button is
           * pressed. The button is the only thing that widens: arriving here
           * changes nothing.
           */
          <EmptyState
            icon="compass-outline"
            title={t("discovery.emptyNarrowTitle", { place: narrowedTo })}
            body={
              beyond === 1
                ? t("discovery.emptyNarrowBodyOne")
                : t("discovery.emptyNarrowBodyMany", { count: beyond })
            }
            actionLabel={
              wider === "state"
                ? t("discovery.widenToState", { state: details.stateName ?? "" })
                : t("discovery.widenToCountry")
            }
            onAction={() => void chooseReach(wider)}
          />
        ) : narrowedTo ? (
          /*
           * Narrowed and empty, with nothing beyond either. No offer, because
           * widening would produce the same empty screen and an invitation that
           * leads nowhere is worse than a full stop.
           */
          <EmptyState
            icon="leaf-outline"
            title={t("discovery.emptyNarrowTitle", { place: narrowedTo })}
            body={t("discovery.emptyNarrowBodyNone")}
          />
        ) : (
          <EmptyState
            icon="leaf-outline"
            title={t("mobileDiscovery.everyoneTitle")}
            body={t("mobileDiscovery.everyoneBody")}
          />
        )}
      </View>

      {/*
        Keyed on the open state so the sheet is a fresh component each time. Its
        draft then starts from the filters actually in force, and abandoning an
        edit needs no cleanup -- the component simply goes away.
      */}
      <FilterSheet
        key={filtering ? "open" : "closed"}
        visible={filtering}
        filters={filters}
        onClose={() => setFiltering(false)}
        onApply={(next) => void apply(next)}
      />

      <ConnectionMoment
        visible={connectedWith !== null}
        name={connectedWith?.firstName ?? ""}
        onStart={() => {
          const id = connectedWith?.id;
          setConnectedWith(null);
          if (id) router.push(`/member/${id}`);
        }}
        onLater={() => setConnectedWith(null)}
      />
    </View>
  );
}

/**
 * One of the two decisions.
 *
 * Round, large, and far enough apart that a thumb cannot hit both. The two are
 * the same size on purpose: a pass drawn smaller or greyer than the like is a
 * thumb on the scale, and somebody who is not interested should not have to aim.
 */
function DeckAction({
  icon,
  label,
  tone,
  disabled,
  onPress,
}: {
  icon: "close" | "heart";
  label: string;
  tone: "quiet" | "ember";
  disabled: boolean;
  onPress: () => void;
}) {
  const size = 64;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: size,
        height: size,
        borderRadius: radius.pill,
        alignItems: "center",
        justifyContent: "center",
        borderWidth: 1,
        borderColor: tone === "ember" ? colors.ember : colors.lineStrong,
        backgroundColor:
          tone === "ember"
            ? pressed
              ? colors.emberText
              : colors.ember
            : pressed
              ? colors.sand
              : colors.surface,
        opacity: disabled ? 0.5 : 1,
      })}
    >
      <Ionicons
        name={icon}
        size={iconSize.lg}
        color={tone === "ember" ? colors.inkInverse : colors.inkMuted}
      />
    </Pressable>
  );
}

function FilterButton({
  activeCount,
  onPress,
}: {
  activeCount: number;
  onPress: () => void;
}) {
  return (
    <TextButton
      label={activeCount > 0 ? `Filters (${activeCount})` : "Filters"}
      onPress={onPress}
      accessibilityLabel={
        activeCount > 0 ? `Filters, ${activeCount} applied` : "Filters"
      }
      style={{
        minHeight: hit.min,
        paddingHorizontal: space.lg,
        borderRadius: radius.pill,
        borderWidth: 1,
        borderColor: activeCount > 0 ? colors.ember : colors.lineStrong,
        backgroundColor: activeCount > 0 ? colors.emberTint : colors.surface,
        justifyContent: "center",
      }}
    />
  );
}
