import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import { Redirect, router } from "expo-router";

import { suggestEmailCorrection } from "@eraya/email-hints";
import type { TranslationKey } from "@eraya/i18n";

import { ErayaMark } from "@/brand/ErayaMark";
import { useSession } from "@/features/auth/SessionProvider";
import { LanguageSwitcher } from "@/features/i18n/LanguageSwitcher";
import { useT } from "@/features/i18n/LocaleProvider";
import { nextRouteFor, routes } from "@/features/auth/routing";
import { ProviderIcon } from "@/features/auth/ProviderIcon";
import {
  fetchAvailableProviders,
  sendEmailSignIn,
  signInWithProvider,
  type ProviderAvailability,
  type SignInProvider,
} from "@/features/auth/sign-in";
import { colors, iconSize, radius, space } from "@/theme/tokens";
import { Button } from "@/ui/Button";
import { Field } from "@/ui/Input";
import { Screen } from "@/ui/Screen";
import { Card } from "@/ui/Surface";
import { Text } from "@/ui/Text";

/**
 * Signing in, or creating an account -- the same screen for both.
 *
 * Eraya has no separate sign-up. A provider or an email address either matches
 * an account or creates one, and asking someone to remember which they did last
 * time is a question with no useful answer. It also removes the commonest
 * dead end in a new product: signing up again and being told the account exists.
 *
 * There is no password field anywhere in this app, deliberately. Nothing here
 * ever holds a credential.
 */

const providerLabelKey: Record<SignInProvider, TranslationKey> = {
  google: "auth.providers.google",
  facebook: "auth.providers.facebook",
  apple: "auth.providers.apple",
};

export default function SignIn() {
  const { loading, session, profile } = useSession();
  const t = useT();
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState<SignInProvider | "email" | null>(null);
  const [error, setError] = useState<string | null>(null);
  /**
   * A spelling we think is a slip, and nothing has been sent about it.
   *
   * ❗ Noticed, never acted on. Six of the ten never-confirmed addresses in
   * production hard-bounced -- the mailbox does not exist -- and nothing in the
   * product noticed, because the only check was for an `@` and a dot. This is
   * the noticing; the deciding stays with the member, because somebody really
   * does own `rahul@gmil.com` and quietly sending their code to Gmail would
   * lock them out of their own account without a word.
   */
  const [suggestion, setSuggestion] = useState<string | null>(null);

  /*
   * Which providers to show is read from the project, not hardcoded -- see
   * `fetchAvailableProviders`, and `features/auth/providers.ts` for the
   * per-platform allow list applied to its answer.
   *
   * Three states, not two. `null` is "we have not finished asking", which is
   * why the list starts empty rather than with a guess: a button that appears
   * and then vanishes is worse than one that arrives a moment late, because
   * the vanishing one can be pressed first. `degraded` is "we could not ask",
   * which the screen says out loud -- on iOS the fallback is deliberately no
   * third-party provider at all, and without a word of explanation that is
   * indistinguishable from email being the only way in.
   */
  const [availability, setAvailability] = useState<ProviderAvailability | null>(
    null,
  );
  const [retrying, setRetrying] = useState(false);

  const askForProviders = useCallback(() => {
    let current = true;
    void fetchAvailableProviders().then((available) => {
      if (current) {
        setAvailability(available);
        setRetrying(false);
      }
    });
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => askForProviders(), [askForProviders]);

  const providers = availability?.providers ?? [];

  // Someone who is already signed in should never see this screen -- reaching
  // it via back navigation after signing in included.
  if (!loading && session) return <Redirect href={nextRouteFor(profile)} />;

  async function withProvider(provider: SignInProvider) {
    setPending(provider);
    setError(null);

    const result = await signInWithProvider(provider);

    // A cancelled sign-in is a decision, not a failure. Showing an error for it
    // tells someone off for changing their mind.
    if (!result.ok && !result.cancelled) setError(t(result.messageKey));
    setPending(null);
  }

  async function withEmail() {
    setError(null);

    /*
     * Asked once, and only when the member has not already answered it.
     *
     * `suggestion` is cleared whenever the field changes, so editing the
     * address asks again about the new spelling -- and "use what I typed" sends
     * on the next press rather than putting the same question up twice.
     */
    const hint = suggestEmailCorrection(email);
    if (hint && suggestion === null) {
      setSuggestion(hint.suggestion);
      return;
    }

    setPending("email");

    const result = await sendEmailSignIn(email);

    if (!result.ok) {
      setError(t(result.messageKey));
      setPending(null);
      return;
    }

    setPending(null);
    router.push({
      pathname: routes.checkEmail,
      params: { email: email.trim().toLowerCase() },
    });
  }

  return (
    <Screen topInset contentStyle={{ flexGrow: 1, justifyContent: "center" }}>
      {/*
        Above everything, including the mark.

        This is the first screen of the product and for some members it is the
        first screen they cannot read. Putting the language control at the top
        means the fix is visible before the thing it fixes -- not below a fold,
        and not behind a tap on a screen whose labels are the problem.
      */}
      <View style={{ alignItems: "flex-end" }}>
        <LanguageSwitcher variant="bordered" />
      </View>

      <View style={{ alignItems: "center", marginBottom: space.region }}>
        <ErayaMark size={68} />
        <Text variant="display" center style={{ marginTop: space.xxl }}>
          {t("auth.signIn.title")}
        </Text>
        <Text
          variant="body"
          tone="muted"
          center
          style={{ marginTop: space.md, maxWidth: 320 }}
        >
          {t("auth.signIn.lede")}
        </Text>
      </View>

      <View style={{ gap: space.md }}>
        {/*
          The first provider wears the primary skin, and the line under the set
          says why.

          Measured on 2026-12-06 over 128 members: 89.1% of Google signups
          finish onboarding against 55.6% of email ones -- 34 points -- and 19
          of the 26 accounts that never finished came in by email. Six of the
          ten never-confirmed addresses do not exist at all.

          ❗ Emphasis only. The email field below is unchanged, in the same
          place, and still one tap. A product that hid the way in that needs no
          Google account would have decided who is allowed to join.
        */}
        {providers.map((provider, index) => (
          <Button
            key={provider}
            label={t(providerLabelKey[provider])}
            variant={index === 0 ? "primary" : "secondary"}
            loading={pending === provider}
            disabled={pending !== null && pending !== provider}
            onPress={() => void withProvider(provider)}
            icon={<ProviderIcon provider={provider} size={iconSize.md} />}
          />
        ))}

        {providers.length > 0 ? (
          <Text variant="caption" tone="subtle" center>
            {t("auth.providers.googleHint")}
          </Text>
        ) : null}

        {/*
          * Only when the project could not be asked. A quiet line and a retry,
          * not an error state: email sign-in is a complete path on its own, so
          * nothing here is broken from the member's point of view -- they are
          * simply not being shown options we cannot vouch for.
          */}
        {availability?.degraded ? (
          <View style={{ gap: space.sm }}>
            <Text variant="caption" tone="subtle">
              {t("auth.signIn.providersOffline")}
            </Text>
            <Button
              label={t("auth.signIn.providersRetry")}
              variant="secondary"
              loading={retrying}
              disabled={retrying || pending !== null}
              onPress={() => {
                setRetrying(true);
                askForProviders();
              }}
            />
          </View>
        ) : null}
      </View>

      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: space.lg,
          marginVertical: space.section,
        }}
      >
        <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
        <Text variant="caption" tone="subtle">
          {t("auth.signIn.emailDivider")}
        </Text>
        <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
      </View>

      <Field
        label={t("auth.email.label")}
        value={email}
        onChangeText={(next) => {
          setEmail(next);
          if (error) setError(null);
          // A new spelling is a new question. Keeping the old answer would mean
          // an edited address was never checked at all.
          if (suggestion) setSuggestion(null);
        }}
        placeholder={t("auth.email.placeholder")}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        autoCorrect={false}
        textContentType="emailAddress"
        returnKeyType="go"
        onSubmitEditing={() => void withEmail()}
        error={error}
        hint={t("auth.signIn.emailHint")}
      />

      {/*
        "Did you mean ...?" -- a question with two real answers.

        It appears INSTEAD of sending, once, and the button below answers it
        either way: "use what I typed" clears it and the next press sends to the
        address as typed. So nobody is stuck behind this, and no code is ever
        sent to an address the member did not choose.

        Deliberately not an error tone. The address may well be right -- this is
        a guess from the spelling, and the copy says so.
      */}
      {suggestion ? (
        <Card tone="sand" style={{ marginTop: space.xl }}>
          <Text variant="label">
            {t("auth.email.typoTitle", { suggestion })}
          </Text>
          <Text variant="bodySm" tone="muted" style={{ marginTop: space.xs }}>
            {t("auth.email.typoBody")}
          </Text>
          <View style={{ marginTop: space.lg, gap: space.sm }}>
            <Button
              label={t("auth.email.typoAccept", { suggestion })}
              onPress={() => {
                /*
                 * Accepting puts the corrected address in the field rather than
                 * sending straight away: the member sees exactly what is about
                 * to be used, and the ordinary Continue does the sending -- so
                 * there is one code path that sends, not two.
                 */
                setEmail(suggestion);
                setSuggestion(null);
              }}
            />
            <Button
              label={t("auth.email.typoKeep")}
              variant="secondary"
              onPress={() => setSuggestion(null)}
            />
          </View>
        </Card>
      ) : null}

      {/*
        Secondary, now that a provider carries the primary skin. Two primary
        buttons on one screen is no emphasis at all -- and this is still a
        complete way in, in the same place, at the same size.
      */}
      <Button
        label={t("common.continue")}
        variant="secondary"
        loading={pending === "email"}
        disabled={email.trim().length === 0 || pending !== null}
        onPress={() => void withEmail()}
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
        <Text variant="caption" tone="muted" center>
          {t("auth.signIn.reassurance")}
        </Text>
      </View>

      {/*
        The same sentence the website shows below its sign-in form, which the
        app did not have. Continuing is the act of agreement -- there is no
        checkbox, because a checkbox on the screen that also creates the account
        is a second thing to tap for no additional consent.

        What matters is that both documents are readable first, without an
        account, which is why `legal/` sits at the root and not inside `you/`.
      */}
      <Text
        variant="caption"
        tone="subtle"
        center
        style={{ marginTop: space.xl }}
      >
        {t("auth.legal.prefix")}{" "}
        <Text
          variant="caption"
          tone="accent"
          onPress={() => router.push("/legal/terms")}
        >
          {t("auth.legal.terms")}
        </Text>{" "}
        {t("auth.legal.and")}{" "}
        <Text
          variant="caption"
          tone="accent"
          onPress={() => router.push("/legal/privacy")}
        >
          {t("auth.legal.privacy")}
        </Text>
        .
      </Text>
    </Screen>
  );
}
