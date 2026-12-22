"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import {
  publishAnnouncement,
  setAnnouncementPublished,
} from "@/features/admin/beta-actions";
import type { AdminAnnouncement } from "@/features/admin/beta-data";

/**
 * Writing to every participant at once, in the portal.
 *
 * This is the replacement for a WhatsApp group, and it is deliberately not a
 * broadcast: nothing is emailed, so an announcement is read the next time
 * somebody opens their dashboard. That shapes the writing — "the next build is
 * up" is useful whenever it is read; "please check in the next hour" is not —
 * and the hint under the box says so.
 *
 * Drafts exist because the realistic failure is publishing a half-written
 * sentence to everybody. A draft is invisible to participants until it is
 * published, and published ones can be withdrawn.
 *
 * English only, like the rest of the admin area. The translated copy is the
 * programme's structure; this is operational news, and a machine translation
 * of it would be worse than English somebody can paste into a translator
 * themselves.
 */
export function BetaAnnouncements({ rows }: { rows: AdminAnnouncement[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);

  function send(publish: boolean) {
    setError(null);
    startTransition(async () => {
      const result = await publishAnnouncement(title.trim(), body.trim(), publish);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setTitle("");
      setBody("");
      router.refresh();
    });
  }

  function toggle(id: string, published: boolean) {
    setError(null);
    startTransition(async () => {
      const result = await setAnnouncementPublished(id, published);
      if (!result.ok) setError(result.message);
      else router.refresh();
    });
  }

  const ready = title.trim().length >= 3 && body.trim().length >= 3;

  return (
    <div className="rounded-2xl border border-line bg-surface p-6">
      <h2 className="text-lg font-semibold text-ink">Announcements</h2>
      <p className="mt-1 text-[0.9rem] leading-relaxed text-ink-subtle">
        Read in the dashboard, not emailed. Write things that are still true
        whenever somebody next opens the page.
      </p>

      <div className="mt-5 grid gap-3">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Title"
          maxLength={200}
          className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-[0.95rem] text-ink outline-none focus:border-ink"
        />
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={4}
          placeholder="What has happened, and what (if anything) it means for them."
          maxLength={8000}
          className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-[0.95rem] leading-relaxed text-ink outline-none focus:border-ink"
        />
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={pending || !ready}
            onClick={() => send(true)}
            className="rounded-full bg-ember px-5 py-2 text-label text-surface disabled:opacity-50"
          >
            Publish
          </button>
          <button
            type="button"
            disabled={pending || !ready}
            onClick={() => send(false)}
            className="rounded-full border border-line px-5 py-2 text-label text-ink-muted disabled:opacity-50"
          >
            Save as draft
          </button>
        </div>
      </div>

      {error ? (
        <p role="alert" className="mt-4 text-[0.95rem] text-ember-text">
          {error}
        </p>
      ) : null}

      {rows.length > 0 ? (
        <ul className="mt-8 space-y-4">
          {rows.map((row) => (
            <li key={row.id} className="border-t border-line pt-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="text-[0.98rem] font-medium text-ink">{row.title}</p>
                <p className="text-meta text-ink-subtle">
                  {row.publishedAt ? "published" : "draft"}
                </p>
              </div>
              <p className="mt-1.5 whitespace-pre-wrap text-[0.93rem] leading-relaxed text-ink-muted">
                {row.body}
              </p>
              <button
                type="button"
                disabled={pending}
                onClick={() => toggle(row.id, !row.publishedAt)}
                className="mt-2 text-meta text-ember-text underline underline-offset-4 disabled:opacity-50"
              >
                {row.publishedAt ? "Withdraw" : "Publish"}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
