"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { AuthHeader } from "@/features/auth/components/AuthHeader";
import { AuthLayout } from "@/features/auth/components/AuthLayout";
import { AuthLoading } from "@/features/auth/components/AuthLoading";
import { ErrorMessage } from "@/features/auth/components/ErrorMessage";
import { FormField } from "@/features/auth/components/FormField";
import { ProgressIndicator } from "@/features/auth/components/ProgressIndicator";
import { PrimaryButton } from "@/shared/ui/PrimaryButton";
import { saveStory } from "@/features/auth/actions";
import { authRoutes, onboardingStepIndex } from "@/features/auth/flow";
import { useAuthGuard } from "@/features/auth/useAuthGuard";
import { useT } from "@/features/i18n/LocaleProvider";

/**
 * The two optional questions, asked in the sequence for the first time.
 *
 * ---------------------------------------------------------------------------
 * Why this screen exists
 * ---------------------------------------------------------------------------
 * 8 of the 102 onboarded members have written anything about themselves and 7
 * have said what they are hoping for. Religion, languages and city are at or
 * near 100%, because onboarding insists on them. The difference is not that
 * members refuse to write -- it is that nothing ever asked: the website had no
 * path to either column at all, and the app's was an edit screen somebody had
 * to go looking for.
 *
 * Meanwhile the median member passes on 66.7% of the profiles they are shown
 * and the p90 passes on 100% of them. A deck of near-empty cards is a plausible
 * driver of that, and it is stated here as what it is -- an inference. No A/B
 * evidence exists and the correlation was not isolated. What is NOT an
 * inference is that 90% of profiles have nothing in them and that the product
 * never asked.
 *
 * ---------------------------------------------------------------------------
 * A prompt rather than a blank box
 * ---------------------------------------------------------------------------
 * "Tell us about yourself" in an empty textarea is the hardest question in
 * software. So the hints are concrete, the placeholders are a real answer
 * somebody might give, and there are three suggestions underneath that each
 * take one sentence to answer. Any one of them is enough and the copy says so.
 *
 * ---------------------------------------------------------------------------
 * ❗ Optional means optional
 * ---------------------------------------------------------------------------
 * Both fields can be left empty and the primary button still moves on -- it
 * changes its own label rather than refusing, exactly as the photograph step
 * does, because skipping here is just continuing. There is no validation, no
 * minimum length and no nag.
 *
 * It must also never become a gate. `nextRoute` deliberately does not know
 * about this screen, for the same reason it does not know about the photograph
 * step: "has written nothing" can never mean "unfinished", or a member who
 * declines could not leave onboarding. It is reached by the languages step
 * navigating here, once, and it hands on to the photograph step afterwards.
 */
export function StoryScreen() {
  const { session, allowed } = useAuthGuard(authRoutes.story);
  if (!allowed) return <AuthLoading />;
  return (
    <StoryForm
      storedAbout={session.profile.about}
      storedLookingFor={session.profile.lookingFor}
    />
  );
}

function StoryForm({
  storedAbout,
  storedLookingFor,
}: {
  storedAbout: string | null;
  storedLookingFor: string | null;
}) {
  const t = useT();
  const router = useRouter();
  const aboutId = useId();
  const lookingForId = useId();

  const [about, setAbout] = useState(storedAbout ?? "");
  const [lookingFor, setLookingFor] = useState(storedLookingFor ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const wrote = about.trim().length > 0 || lookingFor.trim().length > 0;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    setPending(true);
    setError(null);

    /*
     * Both fields are always sent, so clearing one on a return visit clears
     * the column. `saveStory` turns blank into NULL rather than into "", which
     * is the difference between "said nothing" and "said something empty" to
     * every count and to `profileCompleteness`.
     */
    const result = await saveStory({ about, lookingFor });

    if (!result.ok) {
      setPending(false);
      setError(t("onboarding.story.saveFailed"));
      return;
    }

    router.push(authRoutes.photo);
  }

  /*
   * Skipping does not write.
   *
   * It would be simpler to send two empty strings, and it would also mean
   * somebody who typed a paragraph, changed their mind about this screen and
   * pressed Skip had their paragraph deleted. Skip means "leave it as it is",
   * which for almost everybody is "leave it empty".
   */
  function skip() {
    if (pending) return;
    router.push(authRoutes.photo);
  }

  return (
    <AuthLayout
      backHref={authRoutes.languages}
      progress={
        <ProgressIndicator
          currentIndex={onboardingStepIndex(authRoutes.story)}
        />
      }
    >
      <AuthHeader
        title={t("onboarding.story.title")}
        lede={t("onboarding.story.lede")}
        showLogo={false}
      />

      <form onSubmit={handleSubmit} noValidate className="mt-9">
        <FormField
          id={aboutId}
          label={t("onboarding.story.aboutLabel")}
          hint={t("onboarding.story.aboutHint")}
        >
          {(props) => (
            <textarea
              {...props}
              value={about}
              onChange={(event) => {
                setAbout(event.target.value);
                if (error) setError(null);
              }}
              placeholder={t("onboarding.story.aboutPlaceholder")}
              rows={5}
              disabled={pending}
              className={textareaClasses}
            />
          )}
        </FormField>

        {/*
          Three suggestions, each answerable in a sentence.

          Not examples of a finished profile -- a polished sample answer is
          intimidating in a different way from a blank box. These are questions
          somebody can answer without deciding how to present themselves.
        */}
        <div className="mt-3 rounded-xl bg-sand px-4 py-3.5">
          <p className="text-[0.9rem] font-medium text-ink-muted">
            {t("onboarding.story.ideasTitle")}
          </p>
          <ul className="mt-2 grid gap-1.5 text-[0.9rem] leading-relaxed text-ink-subtle">
            <li>{t("onboarding.story.idea1")}</li>
            <li>{t("onboarding.story.idea2")}</li>
            <li>{t("onboarding.story.idea3")}</li>
          </ul>
        </div>

        <FormField
          id={lookingForId}
          label={t("onboarding.story.lookingForLabel")}
          hint={t("onboarding.story.lookingForHint")}
          className="mt-8"
        >
          {(props) => (
            <textarea
              {...props}
              value={lookingFor}
              onChange={(event) => {
                setLookingFor(event.target.value);
                if (error) setError(null);
              }}
              placeholder={t("onboarding.story.lookingForPlaceholder")}
              rows={3}
              disabled={pending}
              className={textareaClasses}
            />
          )}
        </FormField>

        {error ? <ErrorMessage className="mt-4">{error}</ErrorMessage> : null}

        {/*
          One primary button whose label changes, and a quiet skip under it.

          The button is never disabled: with nothing typed it reads as the skip
          and moves on, which is what the photograph step does -- there, as
          here, skipping is just continuing. The separate link exists for
          somebody who HAS typed something and wants to leave it unsaved.
        */}
        <PrimaryButton
          type="submit"
          loading={pending}
          loadingLabel={t("common.saving")}
          className="mt-8"
        >
          {wrote ? t("common.continue") : t("onboarding.story.skipCta")}
        </PrimaryButton>

        {wrote ? (
          <button
            type="button"
            onClick={skip}
            disabled={pending}
            className="mt-4 w-full rounded-full px-3 py-2 text-[0.95rem] font-medium text-ink-subtle underline underline-offset-4 transition-colors hover:text-ink disabled:opacity-60"
          >
            {t("onboarding.story.skipCta")}
          </button>
        ) : null}
      </form>
    </AuthLayout>
  );
}

/**
 * The input skin, adapted for several lines.
 *
 * `inputClasses` centres a single line with `min-h-14`, which puts the first
 * line of a textarea in the middle of the box and the rest below it. Everything
 * else -- the border, the focus ring, the placeholder tone -- is deliberately
 * identical, so the two kinds of field do not look like two design systems.
 */
const textareaClasses =
  "w-full rounded-xl border border-line-strong bg-surface px-4 py-3 text-base " +
  "leading-relaxed text-ink placeholder:text-ink-subtle/70 transition-colors " +
  "focus:border-ember focus:outline-none aria-[invalid=true]:border-ember-text";
