import { useEffect, useState } from "react";
import { Pressable, View, type ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { useT } from "@/features/i18n/LocaleProvider";
import {
  dismissDigestPrompt,
  readDigestSettings,
  saveDigestPreference,
} from "@/features/account/notifications";
import { colors, hit, iconSize, space } from "@/theme/tokens";
import { Button } from "@/ui/Button";
import { Card } from "@/ui/Surface";
import { Text } from "@/ui/Text";

/**
 * Asking once, on a phone, whether Eraya may email somebody.
 *
 * The app's half of the website's `DigestOptInPrompt`, rendered in the two
 * equivalent places: the end of onboarding, and the signed-in home.
 *
 * ---------------------------------------------------------------------------
 * Why a prompt rather than a setting
 * ---------------------------------------------------------------------------
 * `activity_digest_default_optin` is false and stays false, so a member who is
 * never asked is never emailed. That is the right default and it is also the
 * reason the feature would otherwise do nothing: a preference buried in You →
 * Settings is a preference nobody finds. 183 unanswered interests are not
 * answered by a toggle on a screen the member has no reason to open.
 *
 * So the question is put in front of them, in the two moments where it is about
 * to be relevant.
 *
 * ---------------------------------------------------------------------------
 * The rules it has to keep, identical to the website's
 * ---------------------------------------------------------------------------
 * **Nothing preselected.** Two buttons, neither chosen. A default here would be
 * a suggestion the member has to notice in order to disagree with, and the
 * suggestion would be "yes, email me" -- which is the consent nobody gave.
 *
 * **Declining and dismissing are different, and both are honoured.** "No
 * thanks" writes `activity_digest = false`, an explicit decline that nothing
 * overrides. The close control writes `digest_prompt_dismissed_at` and leaves
 * the preference null: they have told us about the prompt, not about the email.
 *
 * **Asked once, then never again, on either client.** Both answers suppress it
 * permanently and so does any existing preference, including an unsubscribe
 * made from an email footer. The gate is `preference === null &&
 * !promptDismissed` -- so a member who unsubscribed is never asked again, which
 * would be the most irritating possible way to lose somebody's trust. And
 * because the state is one row in Postgres rather than anything local, an
 * answer given on the website silences this card too.
 *
 * **Never blocks anything.** A card in the scroll, with no modal, no overlay
 * and nothing to get past. Ignoring it entirely is a supported outcome, and on
 * a phone that matters more than on a page: a dialog on the home screen of this
 * product would be the first thing a member saw after finishing onboarding.
 *
 * ❗ `available: false` -- the schema not reachable from this build -- renders
 * nothing. A prompt whose buttons cannot write is worse than no prompt.
 */
export function DigestOptInPrompt({ style }: { style?: ViewStyle }) {
  const t = useT();
  const [show, setShow] = useState(false);
  const [pending, setPending] = useState(false);
  const [answered, setAnswered] = useState<"yes" | "no" | null>(null);

  /*
   * It asks for its own state rather than being handed it.
   *
   * It renders on two screens that load completely different things, and
   * threading this through both would mean the gate existing in two places --
   * and the gate is the part that must not be got wrong. One read on mount, and
   * nothing rendered until the answer is known, so there is no flash of a
   * prompt at somebody who already answered.
   */
  useEffect(() => {
    let live = true;
    void readDigestSettings().then((settings) => {
      if (!live) return;
      setShow(
        settings.available &&
          settings.preference === null &&
          !settings.promptDismissed,
      );
    });
    return () => {
      live = false;
    };
  }, []);

  if (!show) return null;

  async function choose(wanted: boolean) {
    if (pending) return;
    setPending(true);
    const result = await saveDigestPreference(wanted);
    setPending(false);
    // A failure leaves the card up rather than claiming an answer was recorded.
    if (result.ok) setAnswered(wanted ? "yes" : "no");
  }

  async function dismiss() {
    if (pending) return;
    setPending(true);
    await dismissDigestPrompt();
    setPending(false);
    // Gone either way: a dismissal that failed to persist is simply asked again
    // next time, which is the harmless direction.
    setShow(false);
  }

  if (answered) {
    return (
      <Card tone="sand" style={{ marginTop: space.section, ...style }}>
        <Text
          variant="bodySm"
          tone="muted"
          accessibilityLiveRegion="polite"
        >
          {answered === "yes"
            ? t("account.notifications.promptThanks")
            : t("account.notifications.promptDeclined")}
        </Text>
      </Card>
    );
  }

  return (
    <Card tone="accent" style={{ marginTop: space.section, ...style }}>
      <View style={{ flexDirection: "row", gap: space.lg }}>
        <Ionicons
          name="mail-outline"
          size={iconSize.lg}
          color={colors.emberText}
        />
        <View style={{ flex: 1 }}>
          <Text variant="headline" style={{ paddingRight: space.xl }}>
            {t("account.notifications.promptTitle")}
          </Text>
          <Text variant="bodySm" tone="muted" style={{ marginTop: space.xs }}>
            {t("account.notifications.promptBody")}
          </Text>
          {/*
            The sentence that actually decides it.

            Somebody weighing whether to let a product like this into their
            inbox is really asking what a person looking over their shoulder
            would see. So the card says, before they choose, that the email
            names nobody, carries no photograph and never quotes anything
            anybody wrote. `digest-copy.test.ts` enforces that promise against
            the worker that composes the email.
          */}
          <Text variant="caption" tone="subtle" style={{ marginTop: space.xs }}>
            {t("account.notifications.note")}
          </Text>

          <View style={{ marginTop: space.lg, gap: space.sm }}>
            <Button
              label={t("account.notifications.promptAccept")}
              loading={pending}
              disabled={pending}
              onPress={() => void choose(true)}
            />
            <Button
              label={t("account.notifications.promptDecline")}
              variant="secondary"
              disabled={pending}
              onPress={() => void choose(false)}
            />
          </View>
        </View>
      </View>

      {/*
        The close control, which is not the same as declining.

        A tap target of its own rather than a third button in the stack: it has
        to be available without being one of the two answers, because "do not
        ask me this" and "do not email me" are different things and the card
        must not make the quieter one look like the louder one.
      */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("account.notifications.promptDismiss")}
        accessibilityState={{ disabled: pending }}
        disabled={pending}
        onPress={() => void dismiss()}
        hitSlop={space.md}
        style={{
          position: "absolute",
          top: space.sm,
          right: space.sm,
          width: hit.min,
          height: hit.min,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Ionicons name="close" size={iconSize.md} color={colors.inkSubtle} />
      </Pressable>
    </Card>
  );
}
