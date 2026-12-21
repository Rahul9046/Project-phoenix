import type { Metadata } from "next";
import Link from "next/link";

import { requireModerator } from "@/features/admin/access";
import { BetaFeedbackReply } from "@/features/admin/BetaFeedbackReply";
import {
  FEEDBACK_FILTERS,
  PAGE_SIZE,
  listBetaFeedback,
  type AdminFeedbackFilter,
} from "@/features/admin/beta-data";
import { signScreenshot } from "@/features/beta/data";

/**
 * Everything the testers have said.
 *
 * ---------------------------------------------------------------------------
 * Screenshots are signed one at a time and only for this render
 * ---------------------------------------------------------------------------
 * The bucket is private, so a URL has to be signed to be opened at all. They
 * are signed here, server-side, for ten minutes, and the signing happens only
 * for the rows on the page being rendered — a signature is a capability that
 * cannot be withdrawn once issued, so the fewer that exist and the shorter
 * they live, the smaller the window a mistake stays open in.
 *
 * A moderator can open any of them because `is_moderator()` is in the storage
 * policy. There is no moderator write policy on that bucket: reading is the
 * whole of the need, and an administrator who could overwrite a tester's
 * evidence is a worse thing to have than a tidy bucket.
 *
 * ---------------------------------------------------------------------------
 * The reply is the product's only outbound channel for this programme
 * ---------------------------------------------------------------------------
 * Nothing is emailed. What is written here appears in that person's dashboard
 * the next time they open it, which is the whole of requirement 7 and the
 * reason nobody has to message the founder.
 */

export const metadata: Metadata = {
  title: "Beta feedback",
  robots: { index: false, follow: false },
};

const FILTER_LABELS: Record<AdminFeedbackFilter, string> = {
  all: "All",
  unanswered: "Unanswered",
  answered: "Answered",
  interim: "Interim",
  final: "Final",
  blockers: "Blockers and majors",
  screenshots: "With a screenshot",
};

function when(value: string): string {
  return new Date(value).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default async function AdminBetaFeedbackPage({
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
  const filter: AdminFeedbackFilter = (FEEDBACK_FILTERS as readonly string[]).includes(
    rawFilter ?? "",
  )
    ? (rawFilter as AdminFeedbackFilter)
    : "unanswered";

  const search = (one("q") ?? "").trim() || null;
  const page = Math.max(1, Number(one("page") ?? "1") || 1);

  const { rows, total } = await listBetaFeedback({ filter, search, page });

  // Only for the rows actually on screen. See the note above.
  const signed = await Promise.all(
    rows.map((row) =>
      row.screenshotPath ? signScreenshot(row.screenshotPath) : Promise.resolve(null),
    ),
  );

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const query = (next: Record<string, string | number>) => {
    const sp = new URLSearchParams();
    sp.set("filter", String(next.filter ?? filter));
    if (search) sp.set("q", search);
    sp.set("page", String(next.page ?? 1));
    return `/admin/beta/feedback?${sp.toString()}`;
  };

  return (
    <div className="mx-auto w-full max-w-4xl px-5 py-10 sm:px-8 sm:py-14">
      <p className="text-meta">
        <Link href="/admin/beta" className="text-ember-text underline underline-offset-4">
          Beta programme
        </Link>
      </p>
      <h1 className="mt-3 text-heading text-ink">Feedback</h1>
      <p className="mt-3 max-w-2xl text-lg leading-relaxed text-ink-muted">
        Somebody spent their evening finding this. Read it before deciding what
        to do with it.
      </p>

      <nav className="mt-8 flex flex-wrap gap-2" aria-label="Filter feedback">
        {FEEDBACK_FILTERS.map((key) => (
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

      <form method="get" action="/admin/beta/feedback" className="mt-4 flex gap-2">
        <input type="hidden" name="filter" value={filter} />
        <input
          name="q"
          defaultValue={search ?? ""}
          placeholder="Search what they wrote"
          className="w-full max-w-md rounded-xl border border-line bg-surface px-3 py-2 text-[0.95rem] text-ink outline-none focus:border-ink"
        />
        <button
          type="submit"
          className="rounded-full border border-line-strong px-5 py-2 text-label text-ink"
        >
          Search
        </button>
      </form>

      {rows.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-line bg-surface p-8 text-center">
          <p className="text-ink-muted">
            {filter === "unanswered"
              ? "Nothing waiting. Everything has been answered."
              : "Nothing here."}
          </p>
        </div>
      ) : (
        <ul className="mt-8 space-y-4">
          {rows.map((row, index) => (
            <li
              key={row.id}
              className={`rounded-2xl border bg-surface p-6 ${
                row.severity === "blocker"
                  ? "border-ember ring-1 ring-ember/30"
                  : "border-line"
              }`}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="text-meta uppercase tracking-wide text-ink-subtle">
                  {row.kind} · {row.category}
                  {row.severity ? ` · ${row.severity}` : ""}
                </p>
                <p className="text-meta text-ink-subtle">{when(row.submittedAt)}</p>
              </div>

              <p className="mt-1 text-meta text-ink-muted">
                {row.firstName ?? "A member"}
                {" · "}
                <span className="font-mono">{row.profileId}</span>
              </p>

              <p className="mt-3 whitespace-pre-wrap rounded-xl bg-sand px-4 py-3 text-[0.98rem] leading-relaxed text-ink-muted">
                {row.description}
              </p>

              {row.screenshotPath ? (
                signed[index] ? (
                  <p className="mt-3 text-meta">
                    <a
                      href={signed[index] as string}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="text-ember-text underline underline-offset-4"
                    >
                      Open the screenshot
                    </a>{" "}
                    <span className="text-ink-subtle">
                      — the link expires in ten minutes
                    </span>
                  </p>
                ) : (
                  /*
                    A path with no signature is not "no screenshot". Saying so
                    keeps the screen from quietly dropping evidence somebody
                    took the trouble to attach.
                  */
                  <p className="mt-3 text-meta text-ink-subtle">
                    A screenshot is attached but could not be signed for
                    viewing.
                  </p>
                )
              ) : null}

              {row.adminResponse ? (
                <div className="mt-4 rounded-xl border border-line px-4 py-3">
                  <p className="text-meta uppercase tracking-wide text-ink-subtle">
                    Replied {row.respondedAt ? when(row.respondedAt) : ""}
                  </p>
                  <p className="mt-1.5 whitespace-pre-wrap text-[0.95rem] leading-relaxed text-ink">
                    {row.adminResponse}
                  </p>
                </div>
              ) : null}

              <BetaFeedbackReply feedbackId={row.id} existing={row.adminResponse} />
            </li>
          ))}
        </ul>
      )}

      {pages > 1 ? (
        <nav className="mt-8 flex flex-wrap items-center gap-2" aria-label="Pages">
          {Array.from({ length: pages }, (_, index) => index + 1).map((n) => (
            <Link
              key={n}
              href={query({ page: n })}
              aria-current={n === page ? "page" : undefined}
              className={`rounded-full px-3.5 py-1.5 text-label ${
                n === page ? "bg-ember text-surface" : "border border-line text-ink-muted"
              }`}
            >
              {n}
            </Link>
          ))}
        </nav>
      ) : null}
    </div>
  );
}
