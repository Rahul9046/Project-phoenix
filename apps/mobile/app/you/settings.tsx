import { useEffect, useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { useSession } from "@/features/auth/SessionProvider";
import { routes } from "@/features/auth/routing";
import { deleteAccount } from "@/features/account/delete";
import { readDigestSettings } from "@/features/account/notifications";
import { OpennessControl } from "@/features/eligibility/OpennessControl";
import { colors, iconSize, space } from "@/theme/tokens";
import { Button } from "@/ui/Button";
import { Screen } from "@/ui/Screen";
import { ConfirmSheet } from "@/ui/Sheet";
import { Card, Divider } from "@/ui/Surface";
import { Text } from "@/ui/Text";
import { useToast } from "@/ui/Toast";
import { useT } from "@/features/i18n/LocaleProvider";
import type { TFunction } from "@eraya/i18n";

/**
 * Settings, and the way out of Eraya altogether.
 *
 * Account details are read-only here: the email address is the thing someone
 * signs in with, and changing it is an authentication operation rather than a
 * preference. It is shown because people forget which address they used.
 *
 * Notifications used to appear as an honest "not built yet" card, because a
 * toggle that does nothing is worse than no toggle: somebody will turn it on
 * and then trust it. That is no longer the honest answer -- the digest exists,
 * is deployed and runs daily -- so the card is now a row into the real
 * preference, shown only once the schema has confirmed the writes can land.
 */
export default function Settings() {
  const t = useT();
  const { session, signOut } = useSession();
  const toast = useToast();

  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);

  /*
   * Whether the notification row can be shown at all.
   *
   * Starts false and only ever becomes true, so the row arrives a moment late
   * rather than appearing and then vanishing -- a control that disappears is
   * worse than one that is slightly slow, because the vanishing one can be
   * pressed first. The same three-state reasoning as the sign-in screen's
   * provider list.
   */
  const [digestAvailable, setDigestAvailable] = useState(false);

  useEffect(() => {
    let alive = true;
    void readDigestSettings().then((settings) => {
      if (alive && settings.available) setDigestAvailable(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  async function remove() {
    setPending(true);

    const result = await deleteAccount();

    if (!result.ok) {
      setPending(false);
      setConfirming(false);
      toast.show(result.message, "danger");
      return;
    }

    await signOut();
    router.replace(routes.signIn);
  }

  return (
    <Screen>
      <Text variant="eyebrow" tone="subtle">
        Account
      </Text>
      <Card style={{ marginTop: space.md }}>
        <Detail label={t("account.labelEmail")} value={session?.user.email ?? t("common.notProvided")} />
        <Divider style={{ marginVertical: space.lg }} />
        <Detail
          label={t("mobileAccount.signedInWith")}
          value={describeProvider(session?.user.app_metadata?.provider, t)}
        />
        <Divider style={{ marginVertical: space.lg }} />
        <Detail
          label={t("account.labelMemberSince")}
          value={
            session?.user.created_at
              ? new Date(session.user.created_at).toLocaleDateString("en-IN", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })
              : "—"
          }
        />
      </Card>

      {/*
        Who this member is introduced to, which is a preference and so belongs
        here rather than on the privacy screen.

        The distinction is the same one the website draws: privacy is about what
        Eraya shows of YOU, and this is about who Eraya shows TO you. The
        photograph control lives on `you/privacy` for the other half of it.

        Renders nothing at all unless the expansion is switched on and the
        question applies to this member -- `OpennessControl` decides, and lists
        the four reasons it can decide no.
      */}
      <OpennessControl />

      {/*
        Notifications, which used to be an honest "not built yet" card.

        It was honest and it was also the single most expensive missing screen
        in the product: 28 of the 29 members with somebody waiting for them
        could not be emailed, solely because this client had nowhere to ask. The
        website had the question in two places and this app had it in none.

        A row rather than the control itself, for the same reason every other
        preference here is a row: the choice needs the sentence about what the
        email does and does not contain next to it, and that sentence does not
        fit on a settings list.

        ❗ Rendered only once the schema has answered. A row leading to a screen
        whose writes cannot land is the failure `readDigestSettings` exists to
        avoid, and it is worse here than a missing row -- somebody would press
        "On", see nothing happen, and have no way to guess why.
      */}
      {digestAvailable ? (
        <>
          <Text
            variant="eyebrow"
            tone="subtle"
            style={{ marginTop: space.section }}
          >
            Notifications
          </Text>
          <Card
            onPress={() => router.push("/you/notifications")}
            accessibilityLabel={`${t("account.navNotifications")}. ${t(
              "account.notifications.rowHint",
            )}`}
            style={{ marginTop: space.md }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: space.lg,
              }}
            >
              <Ionicons
                name="mail-outline"
                size={iconSize.lg}
                color={colors.ink}
              />
              <View style={{ flex: 1 }}>
                <Text variant="label">{t("account.navNotifications")}</Text>
                <Text
                  variant="bodySm"
                  tone="muted"
                  style={{ marginTop: space.xxs }}
                >
                  {t("account.notifications.rowHint")}
                </Text>
              </View>
              <Ionicons
                name="chevron-forward"
                size={iconSize.md}
                color={colors.inkSubtle}
              />
            </View>
          </Card>
        </>
      ) : null}

      <Text variant="eyebrow" tone="subtle" style={{ marginTop: space.section }}>
        Leaving Eraya
      </Text>
      <Text variant="body" tone="muted" style={{ marginTop: space.md }}>
        You can delete your account at any time. It is yours, and you should not
        have to ask us for it back.
      </Text>

      <Button
        label={t("account.dangerCta")}
        variant="danger"
        onPress={() => setConfirming(true)}
        style={{ marginTop: space.lg }}
      />

      <ConfirmSheet
        visible={confirming}
        onClose={() => setConfirming(false)}
        title={t("account.confirmTitle")}
        body={t("account.confirmBody")}
        points={[
          t("account.confirmItem1"),
          t("account.confirmItem2"),
          t("account.confirmItem3"),
        ]}
        cancelLabel={t("account.confirmCancel")}
        confirmLabel={t("account.confirmCta")}
        destructive
        pending={pending}
        onConfirm={() => void remove()}
      />
    </Screen>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View>
      <Text variant="labelSm" tone="subtle">
        {label}
      </Text>
      <Text variant="body" style={{ marginTop: space.xxs }}>
        {value}
      </Text>
    </View>
  );
}

function describeProvider(provider: string | undefined, t: TFunction): string {
  switch (provider) {
    /* Brand names, and they stay themselves in every language. */
    case "google":
      return "Google";
    case "facebook":
      return "Facebook";
    case "apple":
      return "Apple";
    default:
      return t("mobileAccount.emailedCode");
  }
}

