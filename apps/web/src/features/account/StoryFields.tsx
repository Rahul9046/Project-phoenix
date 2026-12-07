"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";

import { ErrorMessage } from "@/features/auth/components/ErrorMessage";
import { FormField } from "@/features/auth/components/FormField";
import { saveStory } from "@/features/auth/actions";
import { useT } from "@/features/i18n/LocaleProvider";
import { PrimaryButton } from "@/shared/ui/PrimaryButton";
import { secondaryButtonClasses } from "@/shared/ui/SecondaryButton";

/**
 * Changing what you have said about yourself, from the account screen.
 *
 * ---------------------------------------------------------------------------
 * The website could not write these at all
 * ---------------------------------------------------------------------------
 * `about` and `looking_for` have existed since the first migration. The
 * account area is read-only apart from religion, and onboarding never asked, so
 * every one of the 8 members with anything written did it in the Android app.
 * Somebody who signed up on a laptop had no way to write a word about
 * themselves -- which is most of why 94 of 102 profiles have none.
 *
 * Like `ReligionField`, this is deliberately not the beginning of a general
 * edit-profile flow on the web. It is the two fields the product now asks for
 * during onboarding, put where somebody can change their mind, using the same
 * controls and the same copy as the question that first asked them.
 *
 * ---------------------------------------------------------------------------
 * Read until pressed, like the religion field
 * ---------------------------------------------------------------------------
 * The account page is a page of facts, so the default state is the words
 * themselves rather than two textareas. Opening the editor is an explicit act,
 * which also means a member scrolling past cannot accidentally clear a
 * paragraph.
 *
 * Both fields are sent together, so emptying one and saving clears that column
 * -- `saveStory` turns blank into NULL rather than into "", which is the
 * difference between "said nothing" and "said something empty" to
 * `profileCompleteness` and to every count in the analysis.
 */
export function StoryFields({
  about,
  lookingFor,
}: {
  about: string | null;
  lookingFor: string | null;
}) {
  const t = useT();
  const router = useRouter();
  const aboutId = useId();
  const lookingForId = useId();

  const [editing, setEditing] = useState(false);
  const [aboutDraft, setAboutDraft] = useState(about ?? "");
  const [lookingForDraft, setLookingForDraft] = useState(lookingFor ?? "");
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (pending) return;

    setPending(true);
    setError(null);
    setSaved(false);

    const result = await saveStory({
      about: aboutDraft,
      lookingFor: lookingForDraft,
    });

    setPending(false);

    if (!result.ok) {
      // The editor stays open with the member's text in it. Closing it on a
      // failure would look like a save and lose what they wrote.
      setError(t("account.storyFailed"));
      return;
    }

    setEditing(false);
    setSaved(true);
    // The page is a server component reading the profile, so the new words
    // arrive the way the old ones did rather than being mirrored here.
    router.refresh();
  }

  if (!editing) {
    return (
      <div>
        <p className="mt-1.5 text-[0.95rem] text-ink-muted">
          {t("account.storyLede")}
        </p>

        <dl className="mt-4 grid gap-4">
          <Written
            label={t("onboarding.story.aboutLabel")}
            value={about}
            absent={t("common.notAnswered")}
          />
          <Written
            label={t("onboarding.story.lookingForLabel")}
            value={lookingFor}
            absent={t("common.notAnswered")}
          />
        </dl>

        {saved ? (
          <p role="status" className="mt-3 text-[0.9rem] text-ink-muted">
            {t("account.storySaved")}
          </p>
        ) : null}

        <button
          type="button"
          onClick={() => {
            setSaved(false);
            setEditing(true);
          }}
          className={`${secondaryButtonClasses} mt-4 w-auto`}
        >
          {about || lookingFor ? t("common.edit") : t("home.promptCta")}
        </button>
      </div>
    );
  }

  return (
    <div>
      <FormField
        id={aboutId}
        label={t("onboarding.story.aboutLabel")}
        hint={t("onboarding.story.aboutHint")}
        className="mt-4"
      >
        {(props) => (
          <textarea
            {...props}
            value={aboutDraft}
            onChange={(event) => {
              setAboutDraft(event.target.value);
              if (error) setError(null);
            }}
            placeholder={t("onboarding.story.aboutPlaceholder")}
            rows={5}
            disabled={pending}
            className={textareaClasses}
          />
        )}
      </FormField>

      <FormField
        id={lookingForId}
        label={t("onboarding.story.lookingForLabel")}
        hint={t("onboarding.story.lookingForHint")}
        className="mt-6"
      >
        {(props) => (
          <textarea
            {...props}
            value={lookingForDraft}
            onChange={(event) => {
              setLookingForDraft(event.target.value);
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

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <PrimaryButton
          type="button"
          loading={pending}
          loadingLabel={t("common.saving")}
          onClick={() => void save()}
          className="w-auto"
        >
          {t("common.save")}
        </PrimaryButton>
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            // Back to what is stored, not to what was typed. Cancel means
            // cancel.
            setAboutDraft(about ?? "");
            setLookingForDraft(lookingFor ?? "");
            setError(null);
            setEditing(false);
          }}
          className="rounded-full px-3 py-2 text-[0.95rem] font-medium text-ink-subtle underline underline-offset-4 transition-colors hover:text-ink disabled:opacity-60"
        >
          {t("common.cancel")}
        </button>
      </div>
    </div>
  );
}

function Written({
  label,
  value,
  absent,
}: {
  label: string;
  value: string | null;
  absent: string;
}) {
  return (
    <div>
      <dt className="text-[0.9rem] font-medium text-ink-muted">{label}</dt>
      <dd className="mt-1 leading-relaxed text-ink">
        {value ? (
          /*
            `whitespace-pre-line`, so the paragraph breaks a member typed are
            the paragraph breaks they see. Collapsing them would turn a
            considered answer into a wall.
          */
          <span className="whitespace-pre-line">{value}</span>
        ) : (
          <span className="text-ink-subtle">{absent}</span>
        )}
      </dd>
    </div>
  );
}

/** The same skin `StoryScreen` uses, so the two places match. */
const textareaClasses =
  "w-full rounded-xl border border-line-strong bg-surface px-4 py-3 text-base " +
  "leading-relaxed text-ink placeholder:text-ink-subtle/70 transition-colors " +
  "focus:border-ember focus:outline-none aria-[invalid=true]:border-ember-text";
