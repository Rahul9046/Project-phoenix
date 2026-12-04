"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useT } from "@/features/i18n/LocaleProvider";
import { expressInterest, passOnMember } from "@/features/members/actions";
import { MemberAvatar } from "@/features/members/MemberAvatar";
import {
  MemberLanguages,
  MemberSummary,
  PhotosRestrictedNote,
  TrustMarks,
} from "@/features/members/MemberPresentation";
import type { MemberCard } from "@/features/members/data";
import { ErrorMessage } from "@/features/auth/components/ErrorMessage";
import { Spinner } from "@/shared/ui/Spinner";

/**
 * One introduction, and the two things you can do about it.
 *
 * The interaction is the argument. There is no swipe, no card stack, no heart:
 * both actions are full sentences on equally weighted buttons, because a
 * decision about a person should cost a moment's thought and look like it does.
 *
 * After acting, the card resolves in place with a quiet line rather than
 * snapping to the next person. A queue that advances the instant you choose is
 * what turns deciding into scrolling.
 */
export function IntroductionCard({ member }: { member: MemberCard }) {
  const t = useT();
  const router = useRouter();
  const [state, setState] = useState<
    "idle" | "working" | "interested" | "connected" | "passed"
  >("idle");
  const [error, setError] = useState<string | null>(null);
  /* Which of the two was pressed, so only that button shows the spinner. */
  const [pressed, setPressed] = useState<"interested" | "passed" | null>(null);

  async function decide(interested: boolean) {
    if (state === "working") return;
    setPressed(interested ? "interested" : "passed");
    setState("working");
    setError(null);

    const result = interested
      ? await expressInterest(member.id)
      : await passOnMember(member.id);

    if (!result.ok) {
      setError(result.message);
      setState("idle");
      setPressed(null);
      return;
    }

    if (!interested) {
      setState("passed");
      // Let the resolved state be seen before the card leaves.
      setTimeout(() => router.refresh(), 900);
      return;
    }

    setState(result.connected ? "connected" : "interested");
    setTimeout(() => router.refresh(), 1600);
  }

  if (state === "passed") {
    return (
      <div className="rounded-2xl border border-line bg-surface/60 p-6 text-center">
        <p className="text-[0.95rem] text-ink-subtle">
          {member.firstName} will not be shown again.
        </p>
      </div>
    );
  }

  if (state === "interested" || state === "connected") {
    const connected = state === "connected";
    return (
      <div className="rounded-2xl border border-ember/30 bg-surface p-6 sm:p-8">
        <p className="text-name text-ink">
          {connected ? t("discovery.connected") : t("discovery.interestSent")}
        </p>
        <p className="mt-2.5 leading-relaxed text-ink-muted">
          {connected ? t("discovery.connectedBody") : t("discovery.interestSentBody")}
        </p>
      </div>
    );
  }

  return (
    <article className="rounded-2xl border border-line bg-surface p-6 sm:p-8">
      <div className="flex items-start gap-5">
        <MemberAvatar
          name={member.firstName}
          photoUrl={member.photoUrl}
          size="lg"
          photosRestricted={member.photosRestricted}
        />
        <div className="min-w-0 pt-1">
          <h3 className="text-subhead text-ink">
            {member.firstName}
          </h3>
          <div className="mt-1.5">
            <MemberSummary member={member} />
          </div>
          {/*
            Beneath the summary rather than over the tile. It belongs with the
            other facts about this person, and it renders nothing at all when
            there is no photograph being withheld.
          */}
          <div className="mt-2 empty:mt-0">
            <PhotosRestrictedNote member={member} />
          </div>
        </div>
      </div>

      <div className="mt-6 grid gap-2.5">
        <MemberLanguages member={member} />
        <TrustMarks member={member} />
      </div>

      {error ? <ErrorMessage className="mt-5">{error}</ErrorMessage> : null}

      {/*
        Equal weight, deliberately. Making "interested" the loud primary and
        "not for me" a grey whisper is how an interface leans on someone.
      */}
      <div className="mt-7 grid gap-3 sm:grid-cols-2">
        {/*
          Both buttons show which one was pressed. Disabling them without saying
          why leaves someone unsure whether the tap registered -- and the write
          involves a database round trip, so the pause is real.
        */}
        <button
          type="button"
          onClick={() => decide(true)}
          disabled={state === "working"}
          aria-busy={pressed === "interested" || undefined}
          className="inline-flex min-h-13 items-center justify-center gap-2.5 rounded-full border border-ember bg-ember px-5 py-3.5 text-[0.95rem] font-medium text-canvas transition-colors hover:bg-ember-strong disabled:opacity-60"
        >
          {pressed === "interested" ? <Spinner className="h-4 w-4" /> : null}
          {t("discovery.interested")}
        </button>
        <button
          type="button"
          onClick={() => decide(false)}
          disabled={state === "working"}
          aria-busy={pressed === "passed" || undefined}
          className="inline-flex min-h-13 items-center justify-center gap-2.5 rounded-full border border-line-strong bg-surface px-5 py-3.5 text-[0.95rem] font-medium text-ink transition-colors hover:border-ink hover:bg-sand disabled:opacity-60"
        >
          {pressed === "passed" ? <Spinner className="h-4 w-4" /> : null}
          {t("discovery.pass")}
        </button>
      </div>
    </article>
  );
}
