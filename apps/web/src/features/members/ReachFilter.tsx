"use client";

import { useState, useTransition } from "react";

import { DISCOVERY_REACHES, type DiscoveryReach } from "@eraya/discovery";

import { useT } from "@/features/i18n/LocaleProvider";

import { applyDiscoveryReach } from "./actions";

/**
 * How far to look, offered widest first.
 *
 * ---------------------------------------------------------------------------
 * Why the order is country, state, city and not the reverse
 * ---------------------------------------------------------------------------
 * The widest option is the one in force for everybody, so it is the one that
 * reads as selected on arrival, and a row of controls whose selected item is
 * last looks like a decision somebody already made for you. Widest first also
 * puts narrowing in the direction of travel the member is choosing: left is
 * everybody, right is fewer.
 *
 * ---------------------------------------------------------------------------
 * This never widens anything on its own
 * ---------------------------------------------------------------------------
 * Every call here is a press. Nothing in this component, and nothing on the
 * page that renders it, calls `applyDiscoveryReach` from an effect, a
 * fallback, or an empty-deck branch -- the empty state OFFERS the wider reach
 * as a button and the member presses it or does not. That is the whole of the
 * "never silently relax a preference" requirement on this side; the database
 * holds the other half by never widening either.
 *
 * ---------------------------------------------------------------------------
 * When a city filter is on, this control stands down and says so
 * ---------------------------------------------------------------------------
 * `discover_members` lets an explicit `city_ids` selection override the reach,
 * because cities picked by hand are a more precise statement of the same
 * preference. A control that silently stopped working would be the worst of
 * both, so it is disabled with the reason written next to it.
 */
export function ReachFilter({
  reach,
  overriddenByCityFilter = false,
}: {
  reach: DiscoveryReach;
  overriddenByCityFilter?: boolean;
}) {
  const t = useT();
  const [pending, startTransition] = useTransition();
  /*
   * Shown immediately and reconciled by the server's revalidate. Without it the
   * pressed option stays visually unselected for the whole round trip, which
   * reads as a control that did not work.
   */
  const [shown, setShown] = useState<DiscoveryReach>(reach);

  function choose(next: DiscoveryReach) {
    if (next === shown || overriddenByCityFilter) return;
    setShown(next);
    startTransition(async () => {
      const saved = await applyDiscoveryReach(next);
      if (!saved) setShown(reach);
    });
  }

  const labelFor: Record<DiscoveryReach, string> = {
    country: t("discovery.reachCountry"),
    state: t("discovery.reachState"),
    city: t("discovery.reachCity"),
  };

  return (
    <div className="mt-8">
      <p
        id="reach-filter-label"
        className="text-xs font-medium uppercase tracking-[0.2em] text-ink-subtle"
      >
        {t("discovery.reachLabel")}
      </p>

      <div
        role="group"
        aria-labelledby="reach-filter-label"
        aria-busy={pending}
        className="mt-3 flex flex-wrap gap-2"
      >
        {DISCOVERY_REACHES.map((option) => {
          const on = option === shown;

          return (
            <button
              key={option}
              type="button"
              aria-pressed={on}
              disabled={overriddenByCityFilter}
              onClick={() => choose(option)}
              className={`inline-flex min-h-10 items-center rounded-full border px-4 text-[0.9rem] transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                on
                  ? "border-ember bg-ember text-canvas"
                  : "border-line-strong bg-surface text-ink-muted hover:border-ink hover:text-ink"
              }`}
            >
              {labelFor[option]}
            </button>
          );
        })}
      </div>

      <p className="mt-3 text-[0.9rem] leading-relaxed text-ink-subtle">
        {overriddenByCityFilter
          ? t("discovery.reachPinnedByFilter")
          : t("discovery.reachHelp")}
      </p>
    </div>
  );
}
