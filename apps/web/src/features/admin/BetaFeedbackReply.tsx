"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { respondToFeedback } from "@/features/admin/beta-actions";

/**
 * Answering one tester.
 *
 * The reply appears in their dashboard and nowhere else — no email is sent,
 * which the placeholder says so that nobody writes "replying to your message"
 * as though it had arrived in an inbox.
 *
 * An empty submission withdraws a reply rather than saving a blank one. That
 * is the only way to take back something written in haste, and the table's
 * constraint keeps `admin_response` and `responded_at` in step so a withdrawn
 * reply cannot leave a timestamp behind claiming one exists.
 */
export function BetaFeedbackReply({
  feedbackId,
  existing,
}: {
  feedbackId: string;
  existing: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(existing ?? "");
  const [error, setError] = useState<string | null>(null);

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await respondToFeedback(feedbackId, text);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setOpen(false);
      router.refresh();
    });
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-3 rounded-full border border-line-strong px-4 py-1.5 text-label text-ink"
      >
        {existing ? "Edit reply" : "Reply"}
      </button>
    );
  }

  return (
    <div className="mt-3 grid gap-2">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        maxLength={4000}
        placeholder="They read this in their dashboard. Nothing is emailed."
        className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-[0.93rem] leading-relaxed text-ink outline-none focus:border-ink"
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={save}
          className="rounded-full bg-ember px-4 py-1.5 text-label text-surface disabled:opacity-50"
        >
          {text.trim() ? "Send reply" : "Withdraw reply"}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            setOpen(false);
            setText(existing ?? "");
          }}
          className="rounded-full border border-line px-4 py-1.5 text-label text-ink-muted"
        >
          Cancel
        </button>
      </div>
      {error ? (
        <p role="alert" className="text-[0.9rem] text-ember-text">
          {error}
        </p>
      ) : null}
    </div>
  );
}
