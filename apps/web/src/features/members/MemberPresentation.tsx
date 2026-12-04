"use client";

import type { ReactNode } from "react";

import type { TFunction } from "@eraya/i18n";

import { relationshipOptions, religionOptions } from "@/features/auth/content";
import { useT } from "@/features/i18n/LocaleProvider";
import type { MemberCard } from "@/features/members/data";

/**
 * How a person is shown to another person.
 *
 * This file carries most of the difference between Eraya and a dating app, so
 * the choices are worth stating.
 *
 * A member's photograph is drawn by `MemberAvatar`, which falls back to the
 * monogram below. Every surface that shows another person goes through it, so
 * the choice between a face and an initial is made once.
 *
 * The monogram is not a placeholder. A silhouette would imply a photo is
 * missing, turning every profile without one into an incomplete-looking listing
 * — and photos are optional here on purpose, because some of Eraya's members
 * will not want a face on a screen for a long time. A person's initial on a warm
 * ground is a real piece of them rather than an absence.
 *
 * One photograph, not a gallery. A card shows one picture and `member_card`
 * carries one path for exactly that reason; `member_photos` exists for a screen
 * that wants all of them, and the web does not have one.
 *
 * There is no heart, no swipe, no card stack. The actions are sentences, sized
 * equally: "I'd like to know more" does not shout louder than "Not for me",
 * because a considered decision needs both options to look like decisions.
 *
 * Name and age sit together in prose rather than as a headline and a number
 * beside it. "Ananya, 42" reads as a person; "ANANYA" over "42" reads as a
 * listing with attributes.
 */

/** A member's initial on a warm tile. Same treatment as the account menu. */
export function MemberMonogram({
  name,
  size = "md",
  label,
}: {
  name: string;
  size?: "md" | "lg";
  /**
   * An accessible name for the tile, when there is something to say about why
   * there is no picture in it.
   *
   * Omitted in the ordinary case, which keeps the tile `aria-hidden` — the
   * member's name is always rendered beside it, and announcing their initial
   * first is repetition. Supplied when a photograph is being withheld until a
   * mutual connection, because then the absence carries information a
   * screen-reader user would otherwise never receive.
   */
  label?: string;
}) {
  const initial = (name.trim()[0] ?? "E").toUpperCase();

  const dimensions =
    size === "lg"
      ? "h-24 w-24 text-3xl sm:h-28 sm:w-28 sm:text-4xl"
      : "h-16 w-16 text-xl";

  return (
    <span
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      className={`inline-flex ${dimensions} shrink-0 items-center justify-center rounded-2xl bg-ember-tint font-semibold text-ember-text`}
    >
      {initial}
    </span>
  );
}

/**
 * Why there is no photograph here, when the reason is a choice rather than an
 * absence.
 *
 * Rendered only where somebody is deciding about a person — the introduction
 * card, which is both the discovery card and the profile. A dense row does not
 * get this: there the second line is the last message, and displacing it to
 * explain a photograph would cost more than it tells.
 *
 * Worded as a fact about the other member rather than as a restriction on the
 * reader. "{name} shares photographs once you have both chosen each other" says
 * what will happen; "you cannot see this" would make a boundary somebody else
 * set feel like a door shut in this reader's face, and the reader has done
 * nothing.
 *
 * No padlock, no blur, no "unlock" verb. There is nothing to buy here and
 * nothing to spend — the only thing that opens it is the other person choosing
 * back, and the sentence has to leave that where it belongs.
 */
export function PhotosRestrictedNote({ member }: { member: MemberCard }) {
  const t = useT();

  if (!member.photosRestricted) return null;

  return (
    <p className="text-[0.9rem] leading-relaxed text-ink-subtle">
      {t("common.photosAfterConnectingBody", { name: member.firstName })}
    </p>
  );
}

/**
 * A verification Eraya can actually stand behind.
 *
 * Only states the system genuinely holds are ever rendered. There is no
 * "identity verified" here because identity verification does not exist, and a
 * tick that means nothing is worse than no tick — it is the one element of a
 * profile people are asked to trust.
 */
export function TrustMark({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[0.85rem] text-ink-muted">
      <svg
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="h-3.5 w-3.5 text-ember-text"
      >
        <path d="M3.5 8.5l3 3 6-6.5" />
      </svg>
      {children}
    </span>
  );
}

/**
 * What Eraya can actually vouch for about a stranger.
 *
 * "Phone verified" was removed from here when the mock was still in place: any
 * six digits were accepted and no SMS was ever sent, so the strongest safety
 * signal on the card was also the only untrue one. In a product for people
 * deliberately meeting strangers, that is the claim that must never run ahead
 * of the system.
 *
 * It is back, and it is back on a narrower footing than the one it left on.
 * `member_card.phone_verified` now answers `phone_is_verified()` in the
 * database, which requires `phone_verified_via = 'msg91'` -- so the accounts the
 * stand-in marked, the demo members among them, do not qualify and cannot start
 * qualifying by somebody widening a query.
 *
 * Absence is silent on purpose. Verification is optional and a member may
 * decline it for perfectly good reasons, so there is no "phone unverified" and
 * no missing-mark placeholder: what is shown is what has been checked, and
 * nothing is inferred from the rest. Neither mark says "verified profile" or
 * "verified member" either. Eraya has checked a mailbox and sometimes a
 * handset. It has not checked a person.
 */
export function TrustMarks({ member }: { member: MemberCard }) {
  const t = useT();
  const marks: string[] = [];
  if (member.emailVerified) marks.push(t("common.emailVerified"));
  if (member.phoneVerified) marks.push(t("common.phoneVerified"));

  if (!marks.length) return null;

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
      {marks.map((mark) => (
        <TrustMark key={mark}>{mark}</TrustMark>
      ))}
    </div>
  );
}

export function chapterLabel(
  member: MemberCard,
  t: TFunction,
): string | null {
  const key = relationshipOptions.find(
    (o) => o.value === member.relationshipStatus,
  )?.labelKey;

  return key ? t(key) : null;
}

/**
 * Their religion, when they disclosed one.
 *
 * Null covers both "never answered" and "would rather not say": the database
 * collapses them before the card is built, so there is nothing here to
 * distinguish and nothing to leak. The two mean the same thing to a reader --
 * you do not get to know -- and printing "Prefer not to say" would announce
 * that the question was asked and point at the one person who declined.
 *
 * The label comes from the same option table the onboarding screen uses, so the
 * words a member chose and the words another member reads are the same words,
 * in whichever of the six languages each of them is using.
 */
export function religionLabel(
  member: MemberCard,
  t: TFunction,
): string | null {
  if (!member.religion) return null;

  const key = religionOptions.find((o) => o.value === member.religion)?.labelKey;
  return key ? t(key) : null;
}

export function placeLabel(member: MemberCard): string | null {
  if (!member.city) return null;
  return member.state ? `${member.city}, ${member.state}` : member.city;
}

/**
 * The line that introduces someone.
 *
 * Deliberately a sentence and not a spec sheet. Age, place and chapter separated
 * by middots reads as a description; the same three in a bordered table reads as
 * a product listing.
 */
export function MemberSummary({ member }: { member: MemberCard }) {
  const t = useT();

  /*
   * Religion sits in the same line as age, place and chapter, separated by the
   * same dot. That placement is the decision: it is profile context and it gets
   * exactly the weight the other context has -- no heading of its own, no chip,
   * no icon, nothing that would read as a credential or a badge.
   *
   * Last, because it is the one a member may not have disclosed, and a list
   * that sometimes ends early reads better than one with a gap in the middle.
   */
  const parts = [
    member.age ? `${member.age}` : null,
    placeLabel(member),
    chapterLabel(member, t),
    religionLabel(member, t),
  ].filter(Boolean);

  return (
    <p className="text-[0.95rem] leading-relaxed text-ink-muted">
      {parts.join(" · ")}
    </p>
  );
}

export function MemberLanguages({ member }: { member: MemberCard }) {
  if (!member.languages.length) return null;

  return (
    <p className="text-[0.95rem] leading-relaxed text-ink-muted">
      Speaks {member.languages.join(", ")}
    </p>
  );
}
