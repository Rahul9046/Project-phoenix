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
import {
  RECRUITMENT_SOURCES_WITH_UNKNOWN,
  SOURCE_LABELS,
  isStoredSource,
} from "@/features/beta/source";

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
 * 3. Read the one number the Console gives up about testers — how many are
 *    opted in — and record it against the campaign.
 * 4. Look at whatever evidence participants send, and tick that off per
 *    person.
 * 5. Read the feedback and answer it.
 * 6. Approve the rewards of people who finished.
 *
 * ❗ Step 3 used to read "read the Console's tester list and confirm who
 * actually opted in", and that is not a thing the Play Console can do.
 * Testing → Closed testing → Testers reports a COUNT. It does not say which
 * addresses are opted in, so an administrator asked to tick people off
 * against it could only have guessed or copied the self-report. The aggregate
 * goes on the campaign; per-person evidence is whatever the participant sent.
 *
 * Everything else on the page is there to support one of those six.
 */

export const metadata: Metadata = {
  title: "Beta programme",
  robots: { index: false, follow: false },
};

const FILTER_LABELS: Record<ParticipantFilter, string> = {
  all: "All",
  awaiting_invitation: "Awaiting invitation",
  invited: "Added to Play list",
  reported_enrolled: "Reported enrolled",
  reported_installed: "Reported installed",
  testing: "Testing now",
  evidence_reviewed: "Evidence reviewed",
  existing_accounts: "Existing members",
  new_accounts: "New accounts",
  awaiting_review: "Awaiting review",
  approved: "Approved",
  declined: "Declined",
  withdrawn: "Withdrawn",
};

/** What each blocker from `beta_open_blockers` means, in a sentence. */
const BLOCKER_LABELS: Record<string, string> = {
  play_optin_url:
    "The Google Play opt-in URL is not set. Without it the dashboard shows the steps with no link to follow.",
  play_install_url:
    "The Google Play install URL is not set. Without it a tester who opts in has nowhere to install from.",
  group_url:
    "This campaign enrols through a Google Group and no group URL is set. Without it a registered participant is asked to join a group the page cannot name, which is the whole journey.",
  testing_window_too_short:
    "Somebody starting on the last permitted day could not finish. The final feedback deadline must be at least the minimum testing days after the testing start deadline.",
  registration_window_passed:
    "The registration window has already closed, so opening would show a closed campaign.",
  unreadable:
    "The campaign could not be read, so whether it is safe to open is unknown.",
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

  // Narrowed against the same closed list the database uses, so an edited
  // query string filters nothing rather than reaching SQL as a pattern.
  const rawSource = one("source");
  const source = isStoredSource(rawSource) ? rawSource : null;

  const [overview, participants, announcements] = await Promise.all([
    loadBetaOverview(),
    listBetaParticipants({ filter, search, page, source }),
    listBetaAnnouncements(),
  ]);

  const query = (next: Record<string, string | number | null>) => {
    const sp = new URLSearchParams();
    sp.set("filter", String(next.filter ?? filter));
    if (search) sp.set("q", search);
    const nextSource = next.source === undefined ? source : next.source;
    if (nextSource) sp.set("source", String(nextSource));
    sp.set("page", String(next.page ?? 1));
    return `/admin/beta?${sp.toString()}`;
  };

  const pages = Math.max(1, Math.ceil(participants.total / PAGE_SIZE));

  /*
   * Whether this campaign enrols through a Google Group.
   *
   * Decides which tiles, filters and exports this screen offers. Read from
   * the campaign rather than inferred from `groupUrl` being set, so clearing
   * the URL by accident surfaces as an open blocker instead of silently
   * reverting the screen to the manual workflow.
   */
  const groupJourney = overview?.campaign?.enrolmentMode === "google_group";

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
            {/*
              ❗ The invitation tiles are hidden on a Google Group campaign,
              not zeroed.

              Nobody is added by hand, so "Awaiting invitation: 12" would read
              as a queue of work an operator has to clear — and the work does
              not exist. The counts are still returned by
              `admin_beta_overview`, because they are the only record of what
              happened on a campaign that ran the other way.
            */}
            {groupJourney ? (
              <Stat
                label="Reported joined group"
                value={overview.counts.reportedGroupJoined}
                hint="they said so — not verified"
              />
            ) : (
              <>
                <Stat
                  label="Awaiting invitation"
                  value={overview.counts.awaitingInvitation}
                  hint="export, then mark invited"
                />
                <Stat
                  label="Invited"
                  value={overview.counts.invited}
                  hint="administrator"
                />
              </>
            )}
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
              label="Evidence reviewed"
              value={overview.counts.evidenceReviewed}
              hint="what they sent us"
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
            <Stat
              label="Existing members"
              value={overview.counts.existingAccounts}
              hint="account predates the campaign"
            />
            <Stat
              label="New accounts"
              value={overview.counts.newAccounts}
              hint="joined Eraya during it"
            />
            <Stat label="Withdrawn" value={overview.counts.withdrawn} />
          </div>

          {/*
            ❗ Shown before anything else that could lead to pressing Open,
            because `admin_beta_set_status` refuses while any of these stand
            and an operator should read why here rather than in an error.
          */}
          {overview.openBlockers.length > 0 ? (
            <div className="mt-6 rounded-2xl border border-ember bg-surface p-5">
              <p className="text-[0.95rem] font-medium text-ink">
                Registration cannot be opened yet
              </p>
              <ul className="mt-3 grid gap-2 pl-5">
                {overview.openBlockers.map((code) => (
                  <li
                    key={code}
                    className="list-disc text-[0.92rem] leading-relaxed text-ink-muted"
                  >
                    {BLOCKER_LABELS[code] ?? code}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {/*
            Where people came from. One line rather than a chart: the question
            an operator asks is "did the Instagram post work", and a list of
            four numbers answers it.
          */}
          <div className="mt-6 rounded-2xl border border-line bg-surface p-5">
            <p className="text-meta uppercase tracking-wide text-ink-subtle">
              Where they came from
            </p>
            <p className="mt-2 text-[0.95rem] leading-relaxed text-ink-muted">
              {Object.keys(overview.bySource).length === 0
                ? "Nobody has registered yet."
                : Object.entries(overview.bySource)
                    .sort((a, b) => b[1] - a[1])
                    .map(([key, count]) =>
                      `${isStoredSource(key) ? SOURCE_LABELS[key] : key}: ${count}`,
                    )
                    .join(" · ")}
            </p>
            <nav className="mt-4 flex flex-wrap gap-2" aria-label="Filter by source">
              <Link
                href={query({ source: null, page: 1 })}
                aria-current={source === null ? "page" : undefined}
                className={`rounded-full px-3.5 py-1 text-label ${
                  source === null
                    ? "bg-ember text-surface"
                    : "border border-line text-ink-muted"
                }`}
              >
                Every source
              </Link>
              {RECRUITMENT_SOURCES_WITH_UNKNOWN.map((key) => (
                <Link
                  key={key}
                  href={query({ source: key, page: 1 })}
                  aria-current={source === key ? "page" : undefined}
                  className={`rounded-full px-3.5 py-1 text-label ${
                    source === key
                      ? "bg-ember text-surface"
                      : "border border-line text-ink-muted"
                  }`}
                >
                  {SOURCE_LABELS[key]}
                  {overview.bySource[key] ? ` (${overview.bySource[key]})` : ""}
                </Link>
              ))}
            </nav>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            {/*
              ❗ No CSV on a Google Group campaign.

              The Console reads the group, so an exported list of addresses
              has nowhere to be pasted — and offering the button would invite
              an operator to do by hand the work this mode exists to remove,
              adding people to a list Google is not reading. The route still
              exists and still works for a historical `email_list` campaign;
              it is this screen that stops advertising it.
            */}
            {groupJourney ? null : (
              <>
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
              </>
            )}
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
            <BetaCampaignPanel
              campaign={overview.campaign}
              openBlockers={overview.openBlockers}
            />
          </div>

          <div className="mt-10">
            <BetaAnnouncements rows={announcements} />
          </div>

          <h2 className="mt-14 text-lg font-semibold text-ink">
            Participants ({participants.total})
          </h2>

          <nav className="mt-4 flex flex-wrap gap-2" aria-label="Filter participants">
            {PARTICIPANT_FILTERS.filter(
              /* The invitation filters describe a step that does not happen
                 on a group campaign, so they would always return nothing. */
              (key) =>
                !groupJourney ||
                (key !== "awaiting_invitation" && key !== "invited"),
            ).map((key) => (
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
            {source ? <input type="hidden" name="source" value={source} /> : null}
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
