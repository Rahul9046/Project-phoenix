"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import {
  markInvited,
  reviewEvidence,
  reviewReward,
  setParticipantNote,
  setParticipantWithdrawn,
  setTestingStart,
} from "@/features/admin/beta-actions";
import type { AdminParticipant } from "@/features/admin/beta-data";
import { SOURCE_LABELS, isStoredSource } from "@/features/beta/source";

/**
 * The participant table, with the bulk actions the real workflow needs.
 *
 * ---------------------------------------------------------------------------
 * The row shows each kind of evidence on its own line
 * ---------------------------------------------------------------------------
 * What an administrator DID (added this address to Google's tester list),
 * what the participant SAYS, what an administrator REVIEWED (evidence the
 * participant supplied), what Eraya OBSERVED, and the computed requirement
 * state. They are never collapsed into a single status, because the decision
 * this screen exists for — approve or not — turns on being able to tell "they
 * say they installed it" from "we saw them use it".
 *
 * ❗ None of them is a Play Console reading, and there is no line here that
 * could be. The Console reports how many testers are opted in and never which
 * ones; that aggregate is on the campaign panel, not on a person.
 *
 * ---------------------------------------------------------------------------
 * Selection is for the two things that are genuinely done in batches
 * ---------------------------------------------------------------------------
 * Marking fifty people invited after pasting fifty addresses into the Play
 * Console, and ticking off evidence after working through a morning's
 * screenshots. Reward decisions are deliberately NOT bulk: each one is about
 * one person and a declined one needs a reason that is shown to them.
 */

function when(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function day(value: string | null): string {
  if (!value) return "—";
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return value;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/**
 * Existing member, or somebody the campaign brought to Eraya.
 *
 * Derived in SQL from one snapshot timestamp and the campaign's opening
 * date — see `beta_participant_state` for the three rules. Rendered here as
 * a phrase rather than a code so that nobody has to remember which is which.
 */
function originLabel(origin: string | undefined): string {
  switch (origin) {
    case "existing":
      return "existing member";
    case "joined_to_register":
      return "signed up to join";
    case "joined_during_campaign":
      return "signed up during the campaign";
    default:
      return "origin unknown";
  }
}

export function BetaParticipantList({ rows }: { rows: AdminParticipant[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function run(work: () => Promise<{ ok: boolean; message?: string; count?: number }>) {
    setError(null);
    setNote(null);
    startTransition(async () => {
      const result = await work();
      if (!result.ok) {
        setError(result.message ?? "That did not go through.");
        return;
      }
      if (typeof result.count === "number") {
        setNote(`${result.count} row${result.count === 1 ? "" : "s"} changed.`);
      }
      setSelected(new Set());
      setOpen(null);
      setReason("");
      router.refresh();
    });
  }

  const ids = [...selected];

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-sand px-4 py-3">
        <span className="text-meta text-ink-subtle">
          {ids.length} selected
        </span>
        <button
          type="button"
          disabled={pending || ids.length === 0}
          onClick={() => run(() => markInvited(ids, true))}
          className="rounded-full border border-line-strong px-4 py-1.5 text-label text-ink disabled:opacity-50"
        >
          Mark invited
        </button>
        <button
          type="button"
          disabled={pending || ids.length === 0}
          onClick={() => run(() => markInvited(ids, false))}
          className="rounded-full border border-line px-4 py-1.5 text-label text-ink-muted disabled:opacity-50"
        >
          Undo invited
        </button>
        <button
          type="button"
          disabled={pending || ids.length === 0}
          onClick={() => run(() => reviewEvidence(ids, true))}
          title="A moderator looked at evidence this person supplied — a screenshot of Play's tester page, a build number, an answer in a thread. Not a Play Console check: the Console has no per-tester status."
          className="rounded-full border border-line-strong px-4 py-1.5 text-label text-ink disabled:opacity-50"
        >
          Evidence reviewed
        </button>
        <button
          type="button"
          disabled={pending || ids.length === 0}
          onClick={() => run(() => reviewEvidence(ids, false))}
          className="rounded-full border border-line px-4 py-1.5 text-label text-ink-muted disabled:opacity-50"
        >
          Undo evidence review
        </button>
      </div>

      {error ? (
        <p role="alert" className="mt-3 text-[0.95rem] text-ember-text">
          {error}
        </p>
      ) : null}
      {note ? (
        <p role="status" className="mt-3 text-[0.95rem] text-ink">
          {note}
        </p>
      ) : null}

      {rows.length === 0 ? (
        <p className="mt-6 rounded-2xl border border-line bg-surface p-8 text-center text-ink-muted">
          Nobody here.
        </p>
      ) : (
        <ul className="mt-5 space-y-4">
          {rows.map((row) => {
            const state = row.state;
            const reward = state?.reward.status ?? "not_yet";

            return (
              <li
                key={row.id}
                className="rounded-2xl border border-line bg-surface p-5"
              >
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={selected.has(row.id)}
                    onChange={() => toggle(row.id)}
                    aria-label={`Select ${row.playEmail}`}
                    className="mt-1.5 h-4 w-4 shrink-0"
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <p className="text-name text-ink">
                        {row.firstName ?? "A member"}
                      </p>
                      <p className="text-meta text-ink-subtle">
                        registered {when(row.registeredAt)}
                      </p>
                    </div>

                    {/*
                      The Play address. It is private and it is the whole
                      point of the row, so it is shown here and nowhere a
                      member could reach.
                    */}
                    <p className="mt-0.5 font-mono text-meta text-ink-muted">
                      {row.playEmail}
                    </p>
                    <p className="font-mono text-meta text-ink-subtle">
                      {row.profileId}
                    </p>

                    <dl className="mt-3 grid gap-x-6 gap-y-1 text-meta sm:grid-cols-2">
                      <div>
                        <dt className="inline text-ink-subtle">Administrator: </dt>
                        <dd className="inline text-ink-muted">
                          added to Play list {when(row.invitedAt)} · evidence
                          reviewed {when(row.evidenceReviewedAt)}
                        </dd>
                      </div>
                      <div>
                        <dt className="inline text-ink-subtle">Came from: </dt>
                        <dd className="inline text-ink-muted">
                          {isStoredSource(row.recruitmentSource)
                            ? SOURCE_LABELS[row.recruitmentSource]
                            : row.recruitmentSource}
                          {" · "}
                          {originLabel(state?.recruitment.accountOrigin)}
                          {row.accountCreatedAt
                            ? " · account " + when(row.accountCreatedAt)
                            : ""}
                        </dd>
                      </div>
                      <div>
                        <dt className="inline text-ink-subtle">They reported: </dt>
                        <dd className="inline text-ink-muted">
                          opted in {when(row.enrolmentSelfReportedAt)} · installed{" "}
                          {when(row.installSelfReportedAt)}
                        </dd>
                      </div>
                      {/*
                        ❗ Distinct days first, then the platform split, and
                        they will not add up: one Tuesday with the app and the
                        website open is one day. Zero until the testing clock
                        starts, whatever the member did on Eraya beforehand.
                      */}
                      <div>
                        <dt className="inline text-ink-subtle">Observed: </dt>
                        <dd className="inline text-ink-muted">
                          {state
                            ? `${state.observed.days} day(s) in window — Android ${state.observed.androidDays}, web ${state.observed.webDays}`
                            : "—"}
                          {state && state.observed.unattributedDays > 0
                            ? `, unattributed ${state.observed.unattributedDays}`
                            : ""}
                          {state?.observed.lastSeenAt
                            ? ` · last ${when(state.observed.lastSeenAt)}`
                            : ""}
                        </dd>
                      </div>
                      <div>
                        <dt className="inline text-ink-subtle">Progress: </dt>
                        <dd className="inline text-ink-muted">
                          {state
                            ? `day ${state.testing.daysDone}/${state.testing.daysNeeded} · ${state.feedback.interimDays}/${state.feedback.interimNeeded} feedback days · final ${state.feedback.finalComplete ? "done" : "no"}`
                            : "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="inline text-ink-subtle">Testing started: </dt>
                        <dd className="inline text-ink-muted">
                          {day(row.testingStartedOn)}
                          {row.testingStartSource
                            ? ` (${row.testingStartSource.replace("_", " ")})`
                            : ""}
                        </dd>
                      </div>
                      <div>
                        <dt className="inline text-ink-subtle">Reward: </dt>
                        <dd className="inline text-ink-muted">{reward}</dd>
                      </div>
                      {row.withdrawnAt ? (
                        <div>
                          <dt className="inline text-ink-subtle">Withdrawn: </dt>
                          <dd className="inline text-ink-muted">
                            {when(row.withdrawnAt)}
                            {row.withdrawnSource
                              ? ` (${row.withdrawnSource === "participant" ? "they left" : "recorded by an administrator"})`
                              : ""}
                          </dd>
                        </div>
                      ) : null}
                    </dl>

                    {row.adminNote ? (
                      <p className="mt-3 rounded-xl bg-sand px-3 py-2 text-meta text-ink-muted">
                        {row.adminNote}
                      </p>
                    ) : null}

                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={pending || !state?.readyForReview || reward === "approved" || reward === "activated"}
                        onClick={() => run(() => reviewReward(row.id, "approved"))}
                        className="rounded-full bg-ember px-4 py-1.5 text-label text-surface disabled:opacity-40"
                        title={
                          state?.readyForReview
                            ? "Approve this reward"
                            : "The published requirements are not met yet"
                        }
                      >
                        Approve reward
                      </button>

                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => setOpen(open === row.id ? null : row.id)}
                        className="rounded-full border border-line px-4 py-1.5 text-label text-ink-muted"
                      >
                        {open === row.id ? "Cancel" : "Decline / revoke / correct…"}
                      </button>
                    </div>

                    {open === row.id ? (
                      <div className="mt-4 grid gap-3 rounded-xl border border-line bg-sand p-4">
                        <label className="text-meta text-ink-subtle">
                          Reason, shown to the participant
                          <input
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-[0.92rem] text-ink"
                          />
                        </label>

                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={pending || reason.trim().length < 3}
                            onClick={() => run(() => reviewReward(row.id, "declined", reason))}
                            className="rounded-full border border-ember px-4 py-1.5 text-label text-ember-text disabled:opacity-40"
                          >
                            Decline
                          </button>
                          <button
                            type="button"
                            disabled={pending || reason.trim().length < 3 || reward !== "approved"}
                            onClick={() => run(() => reviewReward(row.id, "revoked", reason))}
                            className="rounded-full border border-ember px-4 py-1.5 text-label text-ember-text disabled:opacity-40"
                          >
                            Revoke
                          </button>
                        </div>

                        <label className="text-meta text-ink-subtle">
                          Correct the testing start date (IST). Blank clears it.
                          <input
                            type="date"
                            defaultValue={row.testingStartedOn ?? ""}
                            onBlur={(e) =>
                              run(() => setTestingStart(row.id, e.target.value || null))
                            }
                            className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-[0.92rem] text-ink"
                          />
                        </label>

                        <label className="text-meta text-ink-subtle">
                          Operational note. The participant never sees this.
                          <input
                            defaultValue={row.adminNote ?? ""}
                            onBlur={(e) => run(() => setParticipantNote(row.id, e.target.value))}
                            className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-[0.92rem] text-ink"
                          />
                        </label>

                        {/*
                          Withdrawal, both ways. Reversal is the half that
                          matters: one registration per member per campaign
                          means somebody who taps Leave by mistake cannot
                          register again, so an administrator is their only
                          way back. Neither direction touches a reward that
                          has already been approved.
                        */}
                        <div className="flex flex-wrap items-center gap-2">
                          {row.withdrawnAt ? (
                            <button
                              type="button"
                              disabled={pending}
                              onClick={() =>
                                run(() =>
                                  setParticipantWithdrawn(row.id, false, reason || undefined),
                                )
                              }
                              className="rounded-full border border-line px-4 py-1.5 text-label text-ink-muted disabled:opacity-40"
                            >
                              Reverse withdrawal
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={pending || reason.trim().length < 3}
                              onClick={() =>
                                run(() => setParticipantWithdrawn(row.id, true, reason))
                              }
                              title="They told us out of band that they are stopping. Rewards already approved are kept."
                              className="rounded-full border border-line px-4 py-1.5 text-label text-ink-muted disabled:opacity-40"
                            >
                              Record a withdrawal
                            </button>
                          )}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
