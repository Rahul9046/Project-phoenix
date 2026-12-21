import type { Metadata } from "next";
import Link from "next/link";

import { requireModerator } from "@/features/admin/access";
import { BetaAnnouncements } from "@/features/admin/BetaAnnouncements";
import { BetaCampaignPanel } from "@/features/admin/BetaCampaignPanel";
import { BetaParticipantList } from "@/features/admin/BetaParticipantList";
import {
  PAGE_SIZE,
  PARTICIPANT_FILTERS,
  listBetaAnnouncements,
  listBetaParticipants,
  loadBetaOverview,
  type ParticipantFilter,
} from "@/features/admin/beta-data";

/**
 * The beta programme, for whoever is running it.
 *
 * Not part of the signed-in shell and not linked from anywhere, like the rest
 * of `/admin`. Reached by typing the address, guarded server-side, and
 * answering 404 rather than 403 to anybody else — `requireModerator()` does
 * not confirm the page exists to someone probing for it.
 *
 * English only. The participant side speaks six languages because its readers
 * are members; this side has one reader and translating it would be work that
 * helps nobody.
 *
 * ---------------------------------------------------------------------------
 * What this screen is for, in order
 * ---------------------------------------------------------------------------
 * 1. Export the addresses of people not yet invited, and paste them into the
 *    Play Console by hand. There is no Console API here and there is not going
 *    to be one.
 * 2. Come back and mark those people invited.
 * 3. Later, read the Console's tester list and confirm who actually opted in.
 * 4. Read the feedback and answer it.
 * 5. Approve the rewards of people who finished.
 *
 * Everything else on the page is there to support one of those five.
 */

export const metadata: Metadata = {
  title: "Beta programme",
  robots: { index: false, follow: false },
};

const FILTER_LABELS: Record<ParticipantFilter, string> = {
  all: "All",
  awaiting_invitation: "Awaiting invitation",
  invited: "Invited",
  reported_enrolled: "Reported enrolled",
  reported_installed: "Reported installed",
  testing: "Testing now",
  awaiting_review: "Awaiting review",
  approved: "Approved",
  declined: "Declined",
  withdrawn: "Withdrawn",
};

function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: number;
  hint?: string;
}) {
  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-3">
      <p className="text-meta uppercase tracking-wide text-ink-subtle">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-ink">{value}</p>
      {hint ? <p className="mt-0.5 text-meta text-ink-subtle">{hint}</p> : null}
    </div>
  );
}

/*
 * Typed explicitly rather than with `PageProps<"/admin/beta">`. Next derives
 * that union from routes it has already built, so a brand-new route cannot
 * reference its own type until a build has produced it — which makes the first
 * typecheck of any new page fail for a reason unrelated to the page.
 */
export default async function AdminBetaPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireModerator();

  const params = await searchParams;
  const one = (key: string) => {
    const raw = params[key];
    return Array.isArray(raw) ? raw[0] : raw;
  };

  const rawFilter = one("filter");
  const filter: ParticipantFilter = (PARTICIPANT_FILTERS as readonly string[]).includes(
    rawFilter ?? "",
  )
    ? (rawFilter as ParticipantFilter)
    : "all";

  const search = (one("q") ?? "").trim() || null;
  const page = Math.max(1, Number(one("page") ?? "1") || 1);

  const [overview, participants, announcements] = await Promise.all([
    loadBetaOverview(),
    listBetaParticipants({ filter, search, page }),
    listBetaAnnouncements(),
  ]);

  const query = (next: Record<string, string | number>) => {
    const sp = new URLSearchParams();
    sp.set("filter", String(next.filter ?? filter));
    if (search) sp.set("q", search);
    sp.set("page", String(next.page ?? 1));
    return `/admin/beta?${sp.toString()}`;
  };

  const pages = Math.max(1, Math.ceil(participants.total / PAGE_SIZE));

  return (
    <div className="mx-auto w-full max-w-5xl px-5 py-10 sm:px-8 sm:py-14">
      <h1 className="text-heading text-ink">Beta programme</h1>
      <p className="mt-3 max-w-2xl text-lg leading-relaxed text-ink-muted">
        People testing the Play build, what they found, and what they are owed.
      </p>

      {/*
        `null` is "could not be read", which this screen must not render as
        "no campaign". The likeliest cause is the migration not having been
        applied, and offering to create a second campaign on the strength of a
        failed read is how a programme ends up with two.
      */}
      {overview === null ? (
        <div className="mt-10 rounded-2xl border border-ember bg-surface p-8">
          <p className="text-ink-muted">
            The beta programme could not be read, so this page is not telling
            you there is no campaign. If this has only just been deployed, check
            that <code>20261221100100_beta_rewards_programme.sql</code> has been
            applied.
          </p>
        </div>
      ) : overview.campaign === null ? (
        <div className="mt-10 rounded-2xl border border-line bg-surface p-8">
          <p className="text-ink-muted">
            No campaign is marked current. The migration seeds one
            (<code>closed-beta-2</code>) with <code>is_current</code> true; if it
            has been unset, set it again in SQL.
          </p>
        </div>
      ) : (
        <>
          <div className="mt-10 grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
            <Stat label="Registered" value={overview.counts.registered} />
            <Stat
              label="Awaiting invitation"
              value={overview.counts.awaitingInvitation}
              hint="export, then mark invited"
            />
            <Stat label="Invited" value={overview.counts.invited} hint="administrator" />
            <Stat
              label="Reported enrolled"
              value={overview.counts.reportedEnrolled}
              hint="they said so"
            />
            <Stat
              label="Reported installed"
              value={overview.counts.reportedInstalled}
              hint="they said so"
            />
            <Stat
              label="Confirmed enrolled"
              value={overview.counts.confirmedEnrolled}
              hint="Console, by hand"
            />
            <Stat label="Testing now" value={overview.counts.testingNow} />
            <Stat
              label="Observed active"
              value={overview.counts.observedActive}
              hint="opened the Android app"
            />
            <Stat label="Feedback" value={overview.feedback.total} />
            <Stat
              label="Unanswered"
              value={overview.feedback.unanswered}
              hint="waiting on you"
            />
            <Stat label="Awaiting review" value={overview.counts.awaitingReview} />
            <Stat label="Approved" value={overview.counts.approved} />
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Link
              href="/admin/beta/emails"
              prefetch={false}
              className="rounded-full bg-ember px-5 py-2 text-label text-surface"
            >
              Export uninvited addresses (CSV)
            </Link>
            <Link
              href="/admin/beta/emails?all=1"
              prefetch={false}
              className="rounded-full border border-line px-5 py-2 text-label text-ink-muted"
            >
              Export all addresses
            </Link>
            <Link
              href="/admin/beta/feedback"
              className="rounded-full border border-line-strong px-5 py-2 text-label text-ink"
            >
              Read feedback ({overview.feedback.unanswered} unanswered)
            </Link>
          </div>

          {!overview.activationEnabled ? (
            <p className="mt-6 rounded-xl border border-line bg-sand px-4 py-3 text-[0.9rem] leading-relaxed text-ink-muted">
              Reward <strong>activation</strong> is switched off, which is how
              this ships. Approving a reward records a decision and grants
              nothing. When Premium is ready, set{" "}
              <code>ops_config.beta_rewards_activation_enabled</code> to{" "}
              <code>true</code> — one UPDATE, no deploy — and the activation
              control appears here.
            </p>
          ) : null}

          <div className="mt-10">
            <BetaCampaignPanel campaign={overview.campaign} />
          </div>

          <div className="mt-10">
            <BetaAnnouncements rows={announcements} />
          </div>

          <h2 className="mt-14 text-lg font-semibold text-ink">
            Participants ({participants.total})
          </h2>

          <nav className="mt-4 flex flex-wrap gap-2" aria-label="Filter participants">
            {PARTICIPANT_FILTERS.map((key) => (
              <Link
                key={key}
                href={query({ filter: key, page: 1 })}
                aria-current={filter === key ? "page" : undefined}
                className={`rounded-full px-4 py-1.5 text-label transition-colors ${
                  filter === key
                    ? "bg-ember text-surface"
                    : "border border-line text-ink-muted hover:border-line-strong"
                }`}
              >
                {FILTER_LABELS[key]}
              </Link>
            ))}
          </nav>

          <form method="get" action="/admin/beta" className="mt-4 flex gap-2">
            <input type="hidden" name="filter" value={filter} />
            <input
              name="q"
              defaultValue={search ?? ""}
              placeholder="Search a Play address, a first name or an account id"
              className="w-full max-w-md rounded-xl border border-line bg-surface px-3 py-2 text-[0.95rem] text-ink outline-none focus:border-ink"
            />
            <button
              type="submit"
              className="rounded-full border border-line-strong px-5 py-2 text-label text-ink"
            >
              Search
            </button>
          </form>

          <div className="mt-6">
            <BetaParticipantList rows={participants.rows} />
          </div>

          {pages > 1 ? (
            <nav className="mt-8 flex flex-wrap items-center gap-2" aria-label="Pages">
              {Array.from({ length: pages }, (_, index) => index + 1).map((n) => (
                <Link
                  key={n}
                  href={query({ page: n })}
                  aria-current={n === page ? "page" : undefined}
                  className={`rounded-full px-3.5 py-1.5 text-label ${
                    n === page
                      ? "bg-ember text-surface"
                      : "border border-line text-ink-muted"
                  }`}
                >
                  {n}
                </Link>
              ))}
            </nav>
          ) : null}
        </>
      )}
    </div>
  );
}
