"use client";

import { useTransition } from "react";

import type { DiscoveryReach } from "@eraya/discovery";

import { useT } from "@/features/i18n/LocaleProvider";

import { applyDiscoveryReach } from "./actions";

/**
 * The offer to look further, and the only thing that ever widens a reach.
 *
 * ❗ It is a button. There is no effect, no timer and no fallback anywhere that
 * calls this -- a member who narrowed to their own city and found nobody is
 * shown a count and asked, and stays narrowed until they answer. That is the
 * difference between disclosing a widening and performing one, and it is the
 * requirement this component exists to keep.
 *
 * The count is real. It comes from `discovery_availability`, which shares its
 * eligibility clause with `discover_members` -- one SQL function, two callers
 * -- so "3 more people" cannot turn out to be nobody once pressed. It is also
 * only ever rendered when it is greater than zero; an offer to widen into an
 * empty tier is worse than silence.
 */
export function WidenReach({
  to,
  count,
  place,
}: {
  to: DiscoveryReach;
  count: number;
  /** The state's name, for the "across Maharashtra" wording. */
  place: string | null;
}) {
  const t = useT();
  const [pending, startTransition] = useTransition();

  const label =
    to === "state"
      ? t("discovery.widenToState", { state: place ?? "" })
      : t("discovery.widenToCountry");

  return (
    <div className="mt-6 text-center">
      <p className="text-[0.95rem] leading-relaxed text-ink-subtle">
        {count === 1
          ? t("discovery.beyondOne")
          : t("discovery.beyondMany", { count })}
      </p>
      <button
        type="button"
        disabled={pending}
        onClick={() => startTransition(() => void applyDiscoveryReach(to))}
        className="mt-3 inline-flex min-h-11 items-center rounded-full border border-line-strong bg-surface px-5 text-[0.95rem] text-ink transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-60"
      >
        {label}
      </button>
    </div>
  );
}
