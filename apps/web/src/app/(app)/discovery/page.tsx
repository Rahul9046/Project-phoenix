import {
  DEFAULT_DISCOVERY_REACH,
  beyondReach,
  groupByLocality,
  widerReach,
  type LocalityTier,
} from "@eraya/discovery";

import { getT } from "@/features/i18n/server";
import { IntroductionCard } from "@/features/members/IntroductionCard";
import { ReachFilter } from "@/features/members/ReachFilter";
import { ReligionFilter } from "@/features/members/ReligionFilter";
import { WidenReach } from "@/features/members/WidenReach";
import { getIntroductions, type Religion } from "@/features/members/data";
import {
  readDiscoveryAvailability,
  readDiscoveryReach,
  readMyLocality,
} from "@/features/members/reach";
import { religionFilterOptions } from "@/features/auth/content";

export const metadata = { title: "Discover" };

/**
 * A considered few, and where they are.
 *
 * Three people, chosen by the database and stable for the whole day — refreshing
 * deals the same hand. There is no infinite scroll, no "load more", and no count
 * of how many people exist: knowing the size of the pool is what turns choosing
 * into shopping.
 *
 * ---------------------------------------------------------------------------
 * Why this page now says which city somebody is in
 * ---------------------------------------------------------------------------
 * Measured against production on 2026-12-05, over 95 onboarded members: 77%
 * have nobody eligible in their own city and 59% have nobody in their own
 * state. Discovery has been nationwide since `20260902100100`, nearest first,
 * so those members were already being shown people hundreds of kilometres away
 * — with nothing on the page saying so.
 *
 * ❗ So the fix is not to widen anything. It is to stop being quiet about a
 * widening that already happened. The headings below are the whole feature:
 * every card sits under the place it is in, and when the member's own city
 * contributes nobody that is stated in a sentence rather than left to be
 * inferred from a surname.
 *
 * The counts come from `discovery_availability`, which applies the same
 * eligibility clause as the deck — one SQL function feeds both, so the number
 * in "3 more people beyond this" cannot disagree with what pressing it
 * produces.
 *
 * `beyondReach` is zero at reach `country`, so a member looking nationwide is
 * never shown an offer to look wider than everywhere.
 */
export default async function DiscoveryPage({
  searchParams,
}: PageProps<"/discovery">) {
  const params = await searchParams;

  /*
   * Read from the URL, and checked against the option table on the way in.
   *
   * A query string is somebody else's input: `?religion=whatever` would reach
   * the RPC as an invalid enum value and fail the request, and
   * `?religion=prefer_not_to_say` would be an attempt to use the filter to find
   * the people who declined. Both are refused here by keeping only values that
   * are actually offered -- and the database refuses the second independently,
   * matching on the disclosed value.
   */
  const allowed = new Set<string>(religionFilterOptions.map((o) => o.value));
  const raw = params.religion;
  const religions = (Array.isArray(raw) ? raw : raw ? [raw] : []).filter(
    (value): value is Religion => allowed.has(value),
  );

  const [introductions, t, reachSettings, availability, me] = await Promise.all([
    getIntroductions(3, religions),
    getT(),
    readDiscoveryReach(),
    readDiscoveryAvailability(religions),
    readMyLocality(),
  ]);

  const reach = reachSettings.available
    ? reachSettings.reach
    : DEFAULT_DISCOVERY_REACH;

  const groups = groupByLocality(me, introductions);
  const wider = widerReach(reach);
  const beyond =
    availability.available && reachSettings.available
      ? beyondReach(reach, availability.counts)
      : 0;

  /*
   * The disclosure. Shown when the member's own city contributed nobody but the
   * page is not empty -- which is the ordinary case for three members in four,
   * and the exact situation that used to pass without comment.
   */
  const showWiderNotice =
    introductions.length > 0 &&
    !groups.some((group) => group.tier === "city") &&
    Boolean(me.city);

  /** The place the member has narrowed to, named for the empty state. */
  const narrowedTo =
    reach === "city" ? me.city : reach === "state" ? me.state : null;

  function headingFor(tier: LocalityTier): string {
    if (tier === "city") return t("discovery.groupInCity", { city: me.city ?? "" });
    if (tier === "state") return t("discovery.groupInState", { state: me.state ?? "" });
    return t("discovery.groupElsewhere");
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-5 py-10 sm:px-8 sm:py-14 lg:px-12">
      <h1 className="text-heading text-ink">{t("discovery.title")}</h1>
      <p className="mt-3 max-w-xl text-lg leading-relaxed text-ink-muted">
        {t("discovery.lede")}
      </p>

      <ReligionFilter selected={religions} />

      {/*
        Rendered only when the column exists. Until the migration is applied
        there is no preference to show and no write that could land, and a
        control that cannot save is worse than none -- the member presses it,
        nothing happens, and the product looks broken for a reason they could
        not guess. The deck meanwhile behaves exactly as it always has.
      */}
      {reachSettings.available ? <ReachFilter reach={reach} /> : null}

      {introductions.length > 0 ? (
        <div className="mt-10">
          {showWiderNotice ? (
            <p className="rounded-2xl border border-line bg-surface px-5 py-4 text-[0.95rem] leading-relaxed text-ink-muted">
              {t("discovery.widerThanCityNotice", { city: me.city ?? "" })}
            </p>
          ) : null}

          {groups.map((group) => (
            <section key={group.tier} className="mt-8 first:mt-6">
              {/*
                A heading per tier rather than a line on each card. The database
                already returns nearest first, so these are in distance order
                and the grouping is a partition -- re-sorting here would throw
                away the stable per-viewer daily ordering.
              */}
              <h2 className="text-xs font-medium uppercase tracking-[0.2em] text-ink-subtle">
                {headingFor(group.tier)}
              </h2>
              <div className="mt-4 grid gap-5">
                {group.cards.map((member) => (
                  <IntroductionCard key={member.id} member={member} />
                ))}
              </div>
            </section>
          ))}

          {/*
            The end of the day's set, stated as a full stop rather than a
            prompt. No "check back in an hour", which is the same sentence as
            "come back and refresh".
          */}
          <p className="mt-8 text-center text-[0.95rem] leading-relaxed text-ink-subtle">
            {t("discovery.seenAllBody")}
          </p>

          {wider && beyond > 0 ? (
            <WidenReach to={wider} count={beyond} place={me.state ?? null} />
          ) : null}
        </div>
      ) : (
        <div className="mt-10 rounded-2xl border border-line bg-surface p-8 text-center">
          {/*
            Two different empty states, because they are two different facts.
            "Nobody in Pune, and there are nine people further away" is an
            invitation; "nobody anywhere" is a full stop. Collapsing them would
            tell a member the product is empty when what is actually true is
            that they narrowed it.
          */}
          {narrowedTo && beyond > 0 ? (
            <>
              <p className="text-name text-ink">
                {t("discovery.emptyNarrowTitle", { place: narrowedTo })}
              </p>
              <p className="mx-auto mt-3 max-w-md leading-relaxed text-ink-muted">
                {beyond === 1
                  ? t("discovery.emptyNarrowBodyOne")
                  : t("discovery.emptyNarrowBodyMany", { count: beyond })}
              </p>
              {wider ? (
                <WidenReach to={wider} count={beyond} place={me.state ?? null} />
              ) : null}
            </>
          ) : narrowedTo ? (
            <>
              <p className="text-name text-ink">
                {t("discovery.emptyNarrowTitle", { place: narrowedTo })}
              </p>
              <p className="mx-auto mt-3 max-w-md leading-relaxed text-ink-muted">
                {t("discovery.emptyNarrowBodyNone")}
              </p>
            </>
          ) : (
            <>
              <p className="text-name text-ink">{t("discovery.emptyTitle")}</p>
              <p className="mx-auto mt-3 max-w-md leading-relaxed text-ink-muted">
                {t("discovery.emptyBody")}
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
