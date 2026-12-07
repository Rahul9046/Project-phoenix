import { useCallback, useEffect, useRef, useState } from "react";
import { View, type ScrollView } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { COMPLETENESS_KEYS } from "@eraya/completeness";
import { greetingKey, type TranslationKey } from "@eraya/i18n";

import { HomeMark } from "@/brand/HomeMark";
import { DigestOptInPrompt } from "@/features/account/DigestOptInPrompt";
import {
  dismissProfilePrompt,
  readProfileCompletion,
  type ProfileCompletion,
} from "@/features/account/profile-completion";
import { useSession } from "@/features/auth/SessionProvider";
import { LanguageSwitcher } from "@/features/i18n/LanguageSwitcher";
import { UpdateNotice } from "@/features/updates/UpdateNotice";
import { useT } from "@/features/i18n/LocaleProvider";
import { routes } from "@/features/auth/routing";
import {
  getConversations,
  getHomeSummary,
  type HomeSummary,
} from "@/features/members/data";
import type { Conversation } from "@/features/members/types";
import { colors, iconSize, radius, space } from "@/theme/tokens";
import { TextButton } from "@/ui/Button";
import { Avatar } from "@/ui/Person";
import { Screen } from "@/ui/Screen";
import { Card, Divider, SectionHeader } from "@/ui/Surface";
import { Skeleton } from "@/ui/States";
import { Text } from "@/ui/Text";

/**
 * My Eraya.
 *
 * The person's own space, and the answer to one question: what is worth my
 * attention today. Not a feed of faces -- that is what Discover is for -- and
 * not a dashboard of metrics, which would turn a slow, human thing into a
 * performance review.
 *
 * Every number on this screen is real, and most of them will be zero for a long
 * time. Eraya is new. A screen of honest zeroes with a sentence explaining what
 * will change is better than one padded with invented activity, and the moment
 * this product shows someone a face or a count that is not there, nothing else
 * it says can be believed.
 */
export default function Home() {
  const { profile } = useSession();
  const t = useT();

  const [summary, setSummary] = useState<HomeSummary | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  // Held so the mark can send this screen back to the top; see HomeMark.
  const scroller = useRef<ScrollView | null>(null);

  const load = useCallback(async () => {
    const [nextSummary, nextConversations] = await Promise.all([
      getHomeSummary(),
      getConversations(),
    ]);
    setSummary(nextSummary);
    // The home tab has no error state of its own: it is a summary, and a strip
    // of recent conversations that briefly does not appear is a smaller wrong
    // than an error card on the screen someone opens first.
    setConversations(nextConversations.conversations);
  }, []);

  // Refetched when the tab regains focus rather than on an interval: coming back
  // from a conversation should show it moved, and nothing else needs to be live.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      void load().then(() => {
        if (!active) return;
      });
      return () => {
        active = false;
      };
    }, [load]),
  );

  async function refresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  /*
   * No stand-in for a missing name.
   *
   * This used to fall back to "there", which was a sixth language appearing
   * under a Bengali greeting. The name is collected in onboarding and nobody
   * reaches this tab without it, so the fallback was for a case that does not
   * happen -- and the honest version of that case is the greeting alone rather
   * than a translated guess at what to call somebody.
   */
  const name = profile?.firstName ?? null;
  const recent = conversations
    .filter((conversation) => conversation.lastMessageAt)
    .slice(0, 3);
  const waiting = conversations.filter(
    (conversation) => !conversation.lastMessageAt && !conversation.endedAt,
  );

  /*
   * The headline and the line under it, worked out once so the card and its
   * accessibility label cannot drift apart -- they used to be two separate
   * ladders of conditionals saying the same thing in different words.
   */
  const introductions = summary?.introductions ?? 0;

  const introductionsHeadline =
    introductions === 0
      ? t("home.introductionsNone")
      : introductions === 1
        ? t("home.introductionsOne")
        : t("home.introductionsMany", { count: introductions });

  const introductionsBody =
    introductions === 0
      ? t("home.introductionsNoneBody")
      : t("home.introductionsSomeBody");

  return (
    <Screen
      topInset
      scrollRef={scroller}
      onRefresh={() => void refresh()}
      refreshing={refreshing}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <View style={{ flex: 1 }}>
          <Text variant="eyebrow" tone="accent">
            {t(greetingKey(new Date().getHours()))}
          </Text>
          {name ? (
            <Text variant="display" style={{ marginTop: space.sm }}>
              {name}.
            </Text>
          ) : null}
        </View>
        <View style={{ alignItems: "flex-end", gap: space.sm }}>
          <HomeMark
            size={40}
            /*
              The mark is a link to My Eraya, and this is My Eraya -- so there
              is nowhere for the tap to go, and it has to answer some other way.
              
              It scrolled to the top and refreshed, and all of that was
              invisible: a new member's home is shorter than the screen so there
              is nothing to scroll, and the refresh finishes faster than the
              spinner registers. A control that responds in ways nobody can see
              is a control that does not work, which is exactly how it was
              reported.
            */
            onAtHome={() => {
              scroller.current?.scrollTo({ y: 0, animated: true });
              void refresh();
            }}
          />
          <LanguageSwitcher />
        </View>
      </View>

      {/*
        A newer Android build, if there is one.

        Above the interest card because it is about whether this screen can be
        trusted to be complete -- an out-of-date build may be missing the thing
        the member is looking for -- and because it disappears for good once
        dismissed, while the cards below are permanent furniture.

        It renders nothing on iOS, nothing when the version file cannot be
        reached, and nothing once dismissed. See UpdateNotice.
      */}
      <UpdateNotice />

      {/*
        May we email you when something happens?

        Above the interest card deliberately, because it is the thing that would
        have told them about the interest card. 28 of the 29 members with
        somebody waiting for them cannot be emailed for one reason: nobody ever
        asked, and this client had nowhere to ask.

        It renders nothing at all unless this member has never answered and
        never dismissed it -- on either client -- and nothing when the schema
        cannot be reached. So for almost everybody, almost always, this line
        adds no view to the tree. See DigestOptInPrompt.

        A card in the scroll, never an overlay. Ignoring it is a supported
        outcome.
      */}
      <DigestOptInPrompt />

      {/*
        Interest received: a real number, and nothing to tap.

        Accent tone, which is `ember-tint` -- the same surface the website gives
        this card, so the two clients highlight it identically.

        No `onPress` and no chevron, both deliberately. There is no screen
        behind this card because the identities do not leave the database at
        any tier, and a card that looked tappable would send somebody hunting
        for a destination that does not exist. The explanation sits on the card
        for the same reason — "who?" is the next thought every reader has, and
        it should be answered here rather than at the end of a search.

        First on the screen, because it is the only thing here that is news --
        everything below is available whenever they look. Hidden entirely at
        zero, so nobody is told that nobody chose them.
      */}
      {summary && summary.interestsReceived > 0 ? (
        <Card
          tone="accent"
          accessibilityLabel={`${
            summary.interestsReceived === 1
              ? t("home.interestOne")
              : t("home.interestMany", { count: summary.interestsReceived })
          }. ${
            summary.interestsReceived === 1
              ? t("home.interestPrivateOne")
              : t("home.interestPrivateMany")
          }`}
          style={{ marginTop: space.section }}
        >
          <View style={{ flexDirection: "row", gap: space.lg }}>
            <Ionicons
              name="mail-unread-outline"
              size={iconSize.lg}
              color={colors.emberText}
            />
            <View style={{ flex: 1 }}>
              <Text variant="headline">
                {summary.interestsReceived === 1
                  ? t("home.interestOne")
                  : t("home.interestMany", {
                      count: summary.interestsReceived,
                    })}
              </Text>
              <Text variant="bodySm" tone="muted" style={{ marginTop: space.xs }}>
                {summary.interestsReceived === 1
                  ? t("home.interestPrivateOne")
                  : t("home.interestPrivateMany")}
              </Text>
            </View>
          </View>
        </Card>
      ) : null}

      {/* Today's introductions. */}
      <Card
        tone="sand"
        onPress={() => router.push(routes.discover)}
        accessibilityLabel={
          summary === null
            ? t("home.introductionsLoading")
            : `${introductionsHeadline}. ${introductionsBody}`
        }
        style={{ marginTop: space.section }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: space.lg,
          }}
        >
          <View style={{ flex: 1 }}>
            <Text variant="eyebrow" tone="accent">
              {t("home.today")}
            </Text>
            {summary === null ? (
              <Skeleton height={22} width="70%" style={{ marginTop: space.md }} />
            ) : (
              <Text variant="headline" style={{ marginTop: space.sm }}>
                {introductionsHeadline}
              </Text>
            )}
            <Text variant="bodySm" tone="muted" style={{ marginTop: space.xs }}>
              {introductionsBody}
            </Text>
          </View>
          <Ionicons
            name="chevron-forward"
            size={iconSize.lg}
            color={colors.inkSubtle}
          />
        </View>
      </Card>

      {/* Connections with nothing said yet -- the thing most worth doing. */}
      {waiting.length > 0 ? (
        <View style={{ marginTop: space.section }}>
          <SectionHeader
            title={t("home.waitingTitle")}
            lede={
              waiting.length === 1
                ? t("home.waitingLedeOne")
                : t("home.waitingLedeMany")
            }
          />
          <View style={{ marginTop: space.lg, gap: space.md }}>
            {waiting.slice(0, 3).map((conversation) => (
              <Card
                key={conversation.connectionId}
                onPress={() =>
                  router.push(`/messages/${conversation.connectionId}`)
                }
                accessibilityLabel={t("home.startConversation", {
                  name: conversation.member.firstName,
                })}
                padded={false}
                style={{ padding: space.lg }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: space.lg,
                  }}
                >
                  <Avatar name={conversation.member.firstName} size="md" />
                  <View style={{ flex: 1 }}>
                    <Text variant="headline">
                      {conversation.member.firstName}
                    </Text>
                    <Text variant="bodySm" tone="muted">
                      {t("home.sayHello")}
                    </Text>
                  </View>
                  <Ionicons
                    name="chevron-forward"
                    size={iconSize.md}
                    color={colors.inkSubtle}
                  />
                </View>
              </Card>
            ))}
          </View>
        </View>
      ) : null}

      {/* Recent conversations. */}
      {recent.length > 0 ? (
        <View style={{ marginTop: space.section }}>
          <SectionHeader
            title={t("home.recentTitle")}
            action={
              <TextButton
                label={t("home.allMessages")}
                onPress={() => router.push(routes.messages)}
              />
            }
          />
          <Card style={{ marginTop: space.lg }} padded={false}>
            {recent.map((conversation, index) => (
              <View key={conversation.connectionId}>
                {index > 0 ? <Divider inset={space.xl + 52 + space.lg} /> : null}
                <Card
                  padded={false}
                  onPress={() =>
                    router.push(`/messages/${conversation.connectionId}`)
                  }
                  accessibilityLabel={t("home.conversationWith", {
                    name: conversation.member.firstName,
                  })}
                  style={{
                    borderWidth: 0,
                    borderRadius: 0,
                    padding: space.xl,
                    backgroundColor: "transparent",
                  }}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: space.lg,
                    }}
                  >
                    <Avatar name={conversation.member.firstName} size="md" />
                    <View style={{ flex: 1 }}>
                      <Text variant="headline" numberOfLines={1}>
                        {conversation.member.firstName}
                      </Text>
                      <Text
                        variant="bodySm"
                        tone={conversation.unread ? "default" : "muted"}
                        numberOfLines={1}
                      >
                        {conversation.lastMessageFromMe
                          ? `${t("home.fromYou")} `
                          : ""}
                        {conversation.lastMessage}
                      </Text>
                    </View>
                    {conversation.unread ? (
                      <View
                        accessibilityLabel={t("home.unread")}
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: radius.pill,
                          backgroundColor: colors.ember,
                        }}
                      />
                    ) : null}
                  </View>
                </Card>
              </View>
            ))}
          </Card>
        </View>
      ) : null}

      <ProfilePrompt />
    </Screen>
  );
}

/**
 * A single nudge, shown only when there is something genuinely worth adding.
 *
 * ---------------------------------------------------------------------------
 * It used to be shown to everybody, always
 * ---------------------------------------------------------------------------
 * There was no completeness check at all: the card rendered for any member with
 * a profile, so somebody who had written about themselves, said what they were
 * hoping for and added a photograph was still asked to "say a little more about
 * yourself" -- and the only way to stop it was to tap Later again every time
 * the tab regained focus, because the dismissal lived in component state.
 *
 * Both halves are fixed here. What is outstanding comes from
 * `@eraya/completeness`, the same calculation the website's prompt uses, and
 * the dismissal is a column on the profile -- so closing it here closes it on
 * the website too.
 *
 * ---------------------------------------------------------------------------
 * Still not a completeness percentage
 * ---------------------------------------------------------------------------
 * No ring, no "2 of 3", no meter. A score on a person's profile turns "tell us
 * about yourself" into a chore with a mark out of ten, and the number is never
 * quite full because there is always one more field -- which is the point of
 * that pattern everywhere it is used, and the reason it is not used here. The
 * card names what is open, in a sentence, and says that none of it is required.
 *
 * ❗ It renders nothing when the only outstanding item is a photograph waiting
 * to be reviewed. 9 members in production have uploaded a photograph nobody can
 * see yet; asking them for a photograph would be the product losing track of
 * what it was given. They get the one reassurance line and no ask.
 */
function ProfilePrompt() {
  const t = useT();
  const [state, setState] = useState<ProfileCompletion | null>(null);
  const [dismissed, setDismissed] = useState(false);

  /*
   * Read once per mount rather than on every focus.
   *
   * The card is about words and a photograph, neither of which changes while
   * somebody is looking at this screen -- and re-reading on focus would make it
   * reappear for a moment after a member edited their profile and came back,
   * before the new read landed.
   */
  useEffect(() => {
    let alive = true;
    void readProfileCompletion().then((next) => {
      if (alive) setState(next);
    });
    return () => {
      alive = false;
    };
  }, []);

  async function putAway() {
    // Gone either way. A dismissal that failed to persist is simply asked again
    // next time, which is the harmless direction.
    setDismissed(true);
    await dismissProfilePrompt();
  }

  if (dismissed || state === null || state.promptDismissed) return null;

  const waitingOnPhoto = state.awaiting.includes("photo");
  if (state.missing.length === 0 && !waitingOnPhoto) return null;

  const labels = state.missing.map((item) =>
    t(COMPLETENESS_KEYS[item].label as TranslationKey),
  );

  return (
    <Card tone="sand" style={{ marginTop: space.section }}>
      <View style={{ flexDirection: "row", gap: space.lg }}>
        <Ionicons
          name="create-outline"
          size={iconSize.lg}
          color={colors.inkMuted}
        />
        <View style={{ flex: 1 }}>
          <Text variant="label">{t("home.completionTitle")}</Text>

          {labels.length > 0 ? (
            <Text variant="bodySm" tone="muted" style={{ marginTop: space.xs }}>
              {labels.length === 1
                ? t("completeness.oneLeft", { item: labels[0] as string })
                : /*
                   * The separator is punctuation, not a translated string: a key
                   * whose value is ", " reads as empty to every tool that trims
                   * before checking, `npm run i18n:check` included.
                   */
                  t("completeness.fewLeft", { items: labels.join(", ") })}
            </Text>
          ) : null}

          {waitingOnPhoto ? (
            <Text variant="bodySm" tone="subtle" style={{ marginTop: space.xs }}>
              {t("completeness.photoWaiting")}
            </Text>
          ) : null}

          <Text variant="caption" tone="subtle" style={{ marginTop: space.xs }}>
            {t("home.completionBody")}
          </Text>

          <View
            style={{
              flexDirection: "row",
              gap: space.lg,
              marginTop: space.md,
              alignItems: "center",
            }}
          >
            {labels.length > 0 ? (
              <TextButton
                label={t("home.promptCta")}
                onPress={() => router.push("/you/edit")}
              />
            ) : null}
            <TextButton
              label={t("home.promptLater")}
              tone="muted"
              onPress={() => void putAway()}
            />
          </View>
        </View>
      </View>
    </Card>
  );
}
