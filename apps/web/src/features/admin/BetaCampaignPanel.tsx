"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import {
  setCampaignStatus,
  updateCampaign,
} from "@/features/admin/beta-actions";
import type { AdminCampaign } from "@/features/admin/beta-data";

/**
 * Campaign configuration, and the four status buttons.
 *
 * ---------------------------------------------------------------------------
 * Dates are edited in Asia/Kolkata and sent as instants
 * ---------------------------------------------------------------------------
 * `datetime-local` has no timezone. Whatever an operator types is interpreted
 * by the browser as ITS OWN local time, which on a laptop still set to UTC
 * would silently move every campaign date five and a half hours. So the value
 * shown is built from the stored instant in IST, and the value sent back has
 * `+05:30` appended explicitly. The input is labelled IST and means it.
 *
 * ---------------------------------------------------------------------------
 * Only changed fields are sent
 * ---------------------------------------------------------------------------
 * `admin_beta_update_campaign` acts on key PRESENCE, so sending every field
 * every time would make "clear the participant limit" indistinguishable from
 * "leave it alone". The patch is built by diffing against what was rendered,
 * which also means two operators editing different fields do not overwrite
 * each other's work.
 *
 * ---------------------------------------------------------------------------
 * Opening registration is a separate button with a confirmation
 * ---------------------------------------------------------------------------
 * It is the one control here that changes what the public sees and starts
 * taking real registrations. It is not part of Save, and it asks first.
 */

/** A stored instant, as the `datetime-local` value an IST clock would show. */
function toLocalInput(iso: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  // `en-CA` renders midnight as 24 rather than 00 in some runtimes.
  const hour = get("hour") === "24" ? "00" : get("hour");

  return `${get("year")}-${get("month")}-${get("day")}T${hour}:${get("minute")}`;
}

/** The reverse: an IST wall-clock reading, back to an unambiguous instant. */
function fromLocalInput(value: string): string | null {
  if (!value) return null;
  return `${value}:00+05:30`;
}

const STATUS_LABEL: Record<AdminCampaign["status"], string> = {
  draft: "Draft — invisible to the public",
  open: "Open — taking registrations inside the window",
  paused: "Paused — nobody new; everybody already in carries on",
  closed: "Closed — nobody new; everybody already in carries on",
};

export function BetaCampaignPanel({ campaign }: { campaign: AdminCampaign }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    name: campaign.name,
    description: campaign.description,
    registration_opens_at: toLocalInput(campaign.registrationOpensAt),
    registration_closes_at: toLocalInput(campaign.registrationClosesAt),
    testing_start_deadline: toLocalInput(campaign.testingStartDeadline),
    final_feedback_deadline: toLocalInput(campaign.finalFeedbackDeadline),
    min_testing_days: String(campaign.minTestingDays),
    min_interim_feedback_days: String(campaign.minInterimFeedbackDays),
    final_feedback_required: campaign.finalFeedbackRequired,
    reward_months: String(campaign.rewardMonths),
    participant_limit:
      campaign.participantLimit === null ? "" : String(campaign.participantLimit),
    play_optin_url: campaign.playOptInUrl ?? "",
    play_install_url: campaign.playInstallUrl ?? "",
    instructions_note: campaign.instructionsNote ?? "",
    terms_version: campaign.termsVersion,
  });

  const initial = {
    name: campaign.name,
    description: campaign.description,
    registration_opens_at: toLocalInput(campaign.registrationOpensAt),
    registration_closes_at: toLocalInput(campaign.registrationClosesAt),
    testing_start_deadline: toLocalInput(campaign.testingStartDeadline),
    final_feedback_deadline: toLocalInput(campaign.finalFeedbackDeadline),
    min_testing_days: String(campaign.minTestingDays),
    min_interim_feedback_days: String(campaign.minInterimFeedbackDays),
    final_feedback_required: campaign.finalFeedbackRequired,
    reward_months: String(campaign.rewardMonths),
    participant_limit:
      campaign.participantLimit === null ? "" : String(campaign.participantLimit),
    play_optin_url: campaign.playOptInUrl ?? "",
    play_install_url: campaign.playInstallUrl ?? "",
    instructions_note: campaign.instructionsNote ?? "",
    terms_version: campaign.termsVersion,
  };

  function save() {
    const patch: Record<string, string | number | boolean | null> = {};

    for (const key of Object.keys(form) as (keyof typeof form)[]) {
      if (form[key] === initial[key]) continue;

      const value = form[key];

      if (key.endsWith("_at") || key.endsWith("_deadline")) {
        const instant = fromLocalInput(String(value));
        if (instant) patch[key] = instant;
        continue;
      }
      if (key === "participant_limit") {
        // An empty field is "unlimited", which is an explicit null and not an
        // absent key — see the note on the function.
        patch[key] = value === "" ? null : Number(value);
        continue;
      }
      if (key === "min_testing_days" || key === "min_interim_feedback_days" || key === "reward_months") {
        patch[key] = Number(value);
        continue;
      }
      if (key === "final_feedback_required") {
        patch[key] = Boolean(value);
        continue;
      }
      patch[key] = value === "" ? null : String(value);
    }

    if (Object.keys(patch).length === 0) {
      setMessage("Nothing changed.");
      setError(null);
      return;
    }

    setMessage(null);
    setError(null);
    startTransition(async () => {
      const result = await updateCampaign(patch);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setMessage("Saved.");
      router.refresh();
    });
  }

  function changeStatus(status: AdminCampaign["status"]) {
    const warning =
      status === "open"
        ? "Open registration? The campaign becomes visible to the public and starts taking real registrations."
        : status === "closed"
          ? "Close registration? Nobody new can join. Everybody already registered carries on and keeps their deadline."
          : status === "paused"
            ? "Pause registration? Nobody new can join. Everybody already registered carries on."
            : "Return this campaign to draft? It disappears from the public page.";

    if (!window.confirm(warning)) return;

    setMessage(null);
    setError(null);
    startTransition(async () => {
      const result = await setCampaignStatus(status);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setMessage(`Status is now ${status}.`);
      router.refresh();
    });
  }

  const field =
    "mt-1.5 w-full rounded-xl border border-line bg-surface px-3 py-2 text-[0.95rem] text-ink outline-none focus:border-ink";
  const label = "block text-meta uppercase tracking-wide text-ink-subtle";

  return (
    <div className="rounded-2xl border border-line bg-surface p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold text-ink">Campaign</h2>
        <p className="text-meta text-ink-subtle">
          {campaign.slug} · status <strong className="text-ink">{campaign.status}</strong>{" "}
          · phase <strong className="text-ink">{campaign.phase}</strong>
        </p>
      </div>
      <p className="mt-1 text-[0.9rem] text-ink-subtle">
        {STATUS_LABEL[campaign.status]}
      </p>

      <div className="mt-5 flex flex-wrap gap-2">
        {(["draft", "open", "paused", "closed"] as const).map((status) => (
          <button
            key={status}
            type="button"
            disabled={pending || status === campaign.status}
            onClick={() => changeStatus(status)}
            className={`rounded-full px-4 py-2 text-label transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              status === campaign.status
                ? "bg-ember text-surface"
                : "border border-line text-ink-muted hover:border-line-strong"
            }`}
          >
            {status}
          </button>
        ))}
      </div>

      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <label className="sm:col-span-2">
          <span className={label}>Name</span>
          <input
            className={field}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </label>

        <label className="sm:col-span-2">
          <span className={label}>Description (shown on /beta)</span>
          <textarea
            rows={3}
            className={field}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
        </label>

        {(
          [
            ["registration_opens_at", "Registration opens (IST)"],
            ["registration_closes_at", "Registration closes (IST)"],
            ["testing_start_deadline", "Testing must start by (IST)"],
            ["final_feedback_deadline", "Final feedback by (IST)"],
          ] as const
        ).map(([key, text]) => (
          <label key={key}>
            <span className={label}>{text}</span>
            <input
              type="datetime-local"
              className={field}
              value={form[key]}
              onChange={(e) => setForm({ ...form, [key]: e.target.value })}
            />
          </label>
        ))}

        <label>
          <span className={label}>Minimum testing days</span>
          <input
            type="number"
            min={1}
            max={365}
            className={field}
            value={form.min_testing_days}
            onChange={(e) => setForm({ ...form, min_testing_days: e.target.value })}
          />
        </label>

        <label>
          <span className={label}>Interim feedback days</span>
          <input
            type="number"
            min={0}
            max={60}
            className={field}
            value={form.min_interim_feedback_days}
            onChange={(e) =>
              setForm({ ...form, min_interim_feedback_days: e.target.value })
            }
          />
        </label>

        <label>
          <span className={label}>Reward months</span>
          <input
            type="number"
            min={1}
            max={60}
            className={field}
            value={form.reward_months}
            onChange={(e) => setForm({ ...form, reward_months: e.target.value })}
          />
        </label>

        <label>
          <span className={label}>Participant limit (blank = unlimited)</span>
          <input
            type="number"
            min={1}
            className={field}
            value={form.participant_limit}
            onChange={(e) => setForm({ ...form, participant_limit: e.target.value })}
          />
        </label>

        <label className="sm:col-span-2 flex items-center gap-3">
          <input
            type="checkbox"
            checked={form.final_feedback_required}
            onChange={(e) =>
              setForm({ ...form, final_feedback_required: e.target.checked })
            }
          />
          <span className="text-[0.95rem] text-ink-muted">
            Final write-up required
          </span>
        </label>

        <label className="sm:col-span-2">
          <span className={label}>Google Play opt-in URL</span>
          <input
            className={field}
            placeholder="https://play.google.com/apps/testing/app.eraya…"
            value={form.play_optin_url}
            onChange={(e) => setForm({ ...form, play_optin_url: e.target.value })}
          />
        </label>

        <label className="sm:col-span-2">
          <span className={label}>Google Play install URL</span>
          <input
            className={field}
            placeholder="https://play.google.com/store/apps/details?id=…"
            value={form.play_install_url}
            onChange={(e) => setForm({ ...form, play_install_url: e.target.value })}
          />
        </label>

        <label className="sm:col-span-2">
          <span className={label}>
            Operator note (English only, shown to participants verbatim)
          </span>
          <textarea
            rows={3}
            className={field}
            value={form.instructions_note}
            onChange={(e) => setForm({ ...form, instructions_note: e.target.value })}
          />
        </label>

        <label>
          <span className={label}>Terms version</span>
          <input
            className={field}
            value={form.terms_version}
            onChange={(e) => setForm({ ...form, terms_version: e.target.value })}
          />
        </label>
      </div>

      {/*
        The one thing a reader of this screen must not have to work out for
        themselves, because it is the promise the whole programme rests on.
      */}
      <p className="mt-6 rounded-xl border border-line bg-sand px-4 py-3 text-[0.9rem] leading-relaxed text-ink-muted">
        Relaxing a requirement applies to everybody, including people who
        registered under the stricter one. Tightening one applies only to people
        who register afterwards — it cannot reach anybody already enrolled.
        Lengthening the reward reaches everybody; shortening it never shortens a
        reward already approved.
      </p>

      {error ? (
        <p role="alert" className="mt-4 text-[0.95rem] text-ember-text">
          {error}
        </p>
      ) : null}
      {message ? (
        <p role="status" className="mt-4 text-[0.95rem] text-ink">
          {message}
        </p>
      ) : null}

      <button
        type="button"
        disabled={pending}
        onClick={save}
        className="mt-6 rounded-full bg-ember px-6 py-2.5 text-label text-surface disabled:opacity-60"
      >
        Save changes
      </button>
    </div>
  );
}
