import { useEffect, useState } from "react";
import { View } from "react-native";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { useSession } from "@/features/auth/SessionProvider";
import { useT } from "@/features/i18n/LocaleProvider";
import { nextRouteFor, routes } from "@/features/auth/routing";
import { sendEmailSignIn, verifyEmailCode } from "@/features/auth/sign-in";
import { colors, radius, space } from "@/theme/tokens";
import { Button, TextButton } from "@/ui/Button";
import { CODE_LENGTH, CodeInput } from "@/ui/CodeInput";
import { Screen } from "@/ui/Screen";
import { Text } from "@/ui/Text";
import { useToast } from "@/ui/Toast";
import { LanguageSwitcher } from "@/features/i18n/LanguageSwitcher";

/**
 * Finishing an email sign-in.
 *
 * The code is the primary path, and the link is the fallback -- which is the
 * opposite of how this started, for a reason worth writing down.
 *
 * Tapping the link on a phone opens a browser, which then has to hand
 * `eraya://` back to the app. Chrome blocks launching an external app from a
 * server redirect without a user gesture, and is stricter still in incognito.
 * The result is a blank tab: no error, nothing to tap, no way to tell whether
 * anything happened. It works often enough to look fine in testing and fails
 * often enough to be unusable.
 *
 * Typing six digits works in every mail client on every platform, needs no
 * browser, and cannot be swallowed by another app claiming the scheme. It is
 * also the only version of this that works when mail is read on a different
 * device from the one holding the app.
 *
 * The screen stays mounted while someone leaves for their inbox, so if the link
 * does work the session provider notices and this redirects out on its own.
 */
/**
 * How long before another code may be asked for.
 *
 * ❗ The same minute the website enforces, and the reason is sharper than
 * politeness: the email rate limit is ACCOUNT-WIDE, not per member. Until this
 * existed the control here was disabled only while its request was in flight,
 * so one person waiting on a slow inbox could press it a dozen times and spend
 * a budget every other member shares -- and the people refused next are the new
 * ones, on their first contact with the product. The website has had this since
 * PR #95; this screen did not, and it is the one half of the flow that lives on
 * a phone with a flaky connection.
 *
 * A wait rather than a refusal. The control stays visible and says when it will
 * work, because a member who cannot see the code has a real problem and hiding
 * the way to fix it is not an answer.
 *
 * This is a courtesy, not a control. What actually protects the account is
 * Supabase's own limit, on the server; a cooldown in a component is worth
 * exactly as much as the app running it, which is why it is only the half that
 * stops honest impatience.
 */
const RESEND_AFTER_SECONDS = 60;

export default function CheckEmail() {
  const { loading, session, profile } = useSession();
  const params = useLocalSearchParams<{ email?: string }>();
  const t = useT();
  const toast = useToast();

  const [code, setCode] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * When the wait ends, not how much of it is left.
   *
   * A timestamp compared against the clock, which is what the website's form
   * does and for a reason worth repeating: a countdown made of ticks runs as
   * slowly as the timer is throttled, and a backgrounded app is throttled
   * hard -- so somebody who switched to their mail app and came back would be
   * told to wait far longer than a minute. Reading the clock is immune to that.
   */
  const [resendAt, setResendAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const resendIn =
    resendAt === null ? 0 : Math.max(0, Math.ceil((resendAt - now) / 1000));

  useEffect(() => {
    if (resendAt === null) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [resendAt]);

  const email = params.email ?? "";

  /*
   * Not until the profile has resolved, and the wait is the point.
   *
   * `Redirect` calls `router.replace` from a `useFocusEffect` whose callback is
   * a fresh closure on every render, so it fires again each time this screen
   * re-renders while focused. Redirecting on `session` alone meant it rendered
   * once the moment the session arrived -- profile still null, so the fallback
   * route -- and again a few hundred milliseconds later when the profile landed.
   * Two replaces, the second one while the first transition was still animating,
   * and Android tried to mount the same screen twice:
   *
   *   addViewAt: failed to insert view into parent
   *   Caused by: The specified child already has a parent
   *
   * That is a native crash. The error boundary in the root layout cannot catch
   * it, which is why the app simply closed after signing in.
   *
   * Waiting for `loading` makes this render once, with the destination already
   * known. Every other screen that redirects does the same; this one was the
   * exception, and it is the screen someone is on at the exact moment they
   * sign in.
   */
  if (!loading && session) return <Redirect href={nextRouteFor(profile)} />;

  async function submit() {
    if (!email) return;
    setVerifying(true);
    setError(null);

    const result = await verifyEmailCode(email, code);

    if (!result.ok) {
      setError(t(result.messageKey));
      setVerifying(false);
      return;
    }

    // The session provider is subscribed to auth state and will route from
    // here, so this screen does not navigate itself.
    setVerifying(false);
  }

  async function resend() {
    if (!email || resending || resendIn > 0) return;
    setResending(true);
    setError(null);

    const result = await sendEmailSignIn(email);

    /*
     * The wait starts only on a confirmed send.
     *
     * Starting it on every press would make a failed attempt cost the member a
     * minute for an email that was never sent -- and the account-wide budget
     * was not spent either, so there is nothing to protect.
     */
    if (result.ok) setResendAt(Date.now() + RESEND_AFTER_SECONDS * 1000);

    toast.show(
      result.ok ? t("auth.email.resent") : t(result.messageKey),
      result.ok ? "positive" : "danger",
    );
    setResending(false);
  }

  return (
    <Screen topInset>
      <View style={{ alignItems: "flex-end" }}>
        <LanguageSwitcher variant="bordered" />
      </View>

      <View style={{ alignItems: "center", marginTop: space.section }}>
        <View
          style={{
            width: 68,
            height: 68,
            borderRadius: radius.pill,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: colors.emberTint,
          }}
        >
          <Ionicons name="mail-outline" size={28} color={colors.emberText} />
        </View>

        <Text variant="title" center style={{ marginTop: space.xl }}>
          {t("auth.email.sentTitle")}
        </Text>
        <Text
          variant="body"
          tone="muted"
          center
          style={{ marginTop: space.md, maxWidth: 330 }}
        >
          {`${t("auth.email.sentBody")} ${email}`.trim()}
        </Text>
      </View>

      <View style={{ marginTop: space.section }}>
        <CodeInput
          value={code}
          onChange={(next) => {
            setCode(next);
            if (error) setError(null);
          }}
          disabled={verifying}
        />
      </View>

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

      <Button
        label={t("auth.email.codeCta")}
        loading={verifying}
        disabled={code.length !== CODE_LENGTH}
        onPress={() => void submit()}
        style={{ marginTop: space.xl }}
      />

      <View
        style={{
          marginTop: space.section,
          padding: space.lg,
          borderRadius: radius.lg,
          backgroundColor: colors.sand,
        }}
      >
        <Text variant="caption" tone="muted">
          {t("auth.email.linkNote")}
        </Text>
        {/*
          Where to look, and what to do if the address was wrong.

          Of the ten accounts in production that never confirmed, all ten were
          sent a code -- so for four of them it arrived somewhere they did not
          look, and for six it could not arrive at all. Naming Spam and
          Promotions costs a line; "use a different address" was already at the
          bottom of this screen and is now pointed at, because somebody who has
          mistyped their own email does not go looking for a link called "Use a
          different email address".
        */}
        <Text variant="caption" tone="muted" style={{ marginTop: space.sm }}>
          {t("auth.email.sentSpamHint")}
        </Text>
        <Text variant="caption" tone="muted" style={{ marginTop: space.sm }}>
          {t("auth.email.sentWrongAddress")}
        </Text>
      </View>

      <View style={{ marginTop: space.xxl, alignItems: "center", gap: space.sm }}>
        <TextButton
          label={
            resending
              ? t("common.sending")
              : resendIn > 0
                ? /* Already translated into all six for the phone flow, and the
                     same sentence for the same wait. */
                  t("auth.otp.resendIn", { seconds: resendIn })
                : t("auth.email.resend")
          }
          tone="muted"
          disabled={resending || resendIn > 0 || !email}
          onPress={() => void resend()}
        />
        <TextButton
          label={t("auth.email.sentRetry")}
          tone="muted"
          onPress={() => router.replace(routes.signIn)}
        />
      </View>
    </Screen>
  );
}
