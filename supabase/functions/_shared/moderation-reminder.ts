/**
 * The reminder that photographs are waiting to be reviewed.
 *
 * ---------------------------------------------------------------------------
 * Why this exists
 * ---------------------------------------------------------------------------
 * Content moderation withholds a new photograph until a person approves it, and
 * nothing tells that person a photograph has arrived. The queue at
 * /admin/photos is deliberately unlinked and unindexed, so it is only as fast
 * as somebody remembering to type the address -- which, at sixty-one
 * registrations a week with one moderator, is not a mechanism. It is a hope,
 * and the cost of it failing is a member who uploaded a photograph, was told it
 * was waiting, and is invisible for a week.
 *
 * ---------------------------------------------------------------------------
 * Built on the member digest's machinery, deliberately
 * ---------------------------------------------------------------------------
 * `notification_deliveries` (its `kind` column is text precisely so a second
 * notification needs no type migration), `claim_digest_slot`,
 * `finish_digest_delivery`, `digest_sent_counts`, the budget arithmetic in
 * `digest.ts`, and the same ports. One Resend account sends both, so the budget
 * is shared and the claim's cap counts across kinds -- a reminder cannot be the
 * thing that starves a sign-in link any more than a digest can.
 *
 * Switched independently: `moderation_reminder_enabled`, default false. The two
 * answer different questions -- one is a member-facing feature awaiting a
 * consent decision, this is an operational nudge to the operator -- and there
 * is no reason enabling either should enable the other. This one is useless
 * until content moderation is live, which it is not.
 *
 * ---------------------------------------------------------------------------
 * ❗ What it must never contain
 * ---------------------------------------------------------------------------
 * No photograph, no thumbnail, no member name, no profile detail, not even an
 * id. "Four photographs are waiting, the oldest for two days" and a link is the
 * whole product. Anything more turns an operational reminder into a copy of the
 * review queue sitting in somebody's inbox -- a far more sensitive object than
 * the queue itself, which at least expires: the dashboard's image URLs are
 * signed for five minutes precisely so a copy cannot escape it.
 *
 * English only, and that is a decision rather than an omission. The moderator
 * roster is the operator; inventing five translations for an internal email
 * would be exactly the inaccuracy `packages/legal`'s header warns about.
 */

import { type Caps, digestEnabledFrom, mayRetry, pacingDelayMs, remainingBudget, shouldAbortBatch, isPermanentFailure } from "./digest.ts";
import {
  type ResolvedAddress,
  type SuppressionReason,
  mayEmail,
  recipientFailureReason,
} from "./suppression.ts";

export type ReminderCandidate = {
  profile_id: string;
  ui_locale: string | null;
  pending: number;
  oldest_hours: number;
};

export type ReminderEmail = { subject: string; text: string; html: string };

/**
 * How long the oldest one has waited, in words.
 *
 * Hours below a day, days above. "the oldest has waited 50 hours" is arithmetic
 * somebody has to do; "two days" is the thing they actually need to know, which
 * is whether this is late.
 */
export function waitedFor(hours: number): string {
  if (!Number.isFinite(hours) || hours < 1) return "less than an hour";
  if (hours < 24) return `${Math.floor(hours)} hour${Math.floor(hours) === 1 ? "" : "s"}`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"}`;
}

const escapeHtml = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * One reminder, rendered.
 *
 * The subject carries the count, unlike the member digest's. The reasoning is
 * opposite in each case and worth stating: a member's subject is visible on a
 * lock screen somebody else may be looking at, so it says nothing; a
 * moderator's subject is the whole point of the email and the recipient is the
 * operator, so the number belongs where it can be read without opening
 * anything.
 */
export function renderReminder(
  candidate: Pick<ReminderCandidate, "pending" | "oldest_hours">,
  siteUrl: string,
): ReminderEmail {
  const n = Math.max(0, Math.floor(candidate.pending));
  const plural = n === 1 ? "photograph" : "photographs";
  const queue = `${siteUrl.replace(/\/$/, "")}/admin/photos`;
  const waited = waitedFor(candidate.oldest_hours);

  const subject = `${n} ${plural} waiting for review`;

  const lines = [
    `${n} ${plural} ${n === 1 ? "is" : "are"} waiting to be reviewed.`,
    `The oldest has been waiting ${waited}.`,
    "",
    "Until somebody reviews them they are invisible to every member but their",
    "owner, who has been told they are waiting.",
    "",
    `Review queue: ${queue}`,
    "",
    "—",
    "You receive this because moderation reminders are switched on for your",
    "account. They stop if your moderator access is removed, and the operator",
    "can switch them off at any time.",
    "Eraya",
  ];

  const html = [
    `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;`,
    `font-size:16px;line-height:1.6;color:#2a2724;max-width:34rem;margin:0 auto;padding:24px">`,
    `<p style="margin:0 0 8px;font-size:1.15rem;font-weight:600">`,
    `${escapeHtml(String(n))} ${escapeHtml(plural)} waiting for review`,
    `</p>`,
    `<p style="margin:0 0 20px;color:#6b635c">`,
    `The oldest has been waiting ${escapeHtml(waited)}.`,
    `</p>`,
    `<p style="margin:0 0 24px;color:#6b635c;font-size:14px">`,
    `Until somebody reviews them they are invisible to every member but their `,
    `owner, who has been told they are waiting.`,
    `</p>`,
    `<p style="margin:0 0 28px">`,
    `<a href="${escapeHtml(queue)}" style="display:inline-block;background:#8c5a3c;color:#fff;`,
    `text-decoration:none;padding:12px 22px;border-radius:8px">Open the review queue</a>`,
    `</p>`,
    `<hr style="border:0;border-top:1px solid #e7e1da;margin:0 0 16px">`,
    `<p style="margin:0;color:#8a8077;font-size:13px">`,
    `You receive this because moderation reminders are switched on for your `,
    `account. They stop if your moderator access is removed, and the operator `,
    `can switch them off at any time.`,
    `</p>`,
    `</div>`,
  ].join("");

  return { subject, text: lines.join("\n"), html };
}

export type ReminderSummary = {
  ok: boolean;
  skipped?: "disabled" | "budget_exhausted" | "no_provider_key";
  eligible: number;
  sent: number;
  wouldSend: number;
  skippedNoAddress: number;
  /**
   * A moderator whose address has never been confirmed.
   *
   * Worth its own counter rather than folding into `skippedNoAddress`, because
   * for a moderator it is an operational fault with a fix: the person is in the
   * allowlist and enrolled, and the reason they are getting no reminders is
   * that they have never signed in. Reported as "no address" that would read
   * as a bug in the query.
   */
  skippedUnconfirmed: number;
  skippedSuppressed: number;
  skippedNotClaimed: number;
  failed: number;
  suppressed: number;
  aborted: string | null;
  budget: number;
};

/** The subset of the digest's ports a reminder run needs, plus its own query. */
export type ReminderPorts = {
  settings(): Promise<Record<string, string | null>>;
  usage(): Promise<{ today: number; thisMonth: number }>;
  authEmailsToday(): Promise<number>;
  moderators(): Promise<ReminderCandidate[]>;
  claim(profileId: string, kind: string, cap: number): Promise<number | null>;
  address(profileId: string): Promise<ResolvedAddress | null>;
  suppressed(email: string): Promise<boolean>;
  suppress(input: {
    email: string;
    reason: SuppressionReason;
    detail: string;
    profileId: string;
  }): Promise<void>;
  send(input: {
    to: string;
    subject: string;
    text: string;
    html: string;
    idempotencyKey: string;
  }): Promise<{
    status: number;
    providerId?: string | null;
    reason?: string | null;
    name?: string | null;
  }>;
  finish(input: {
    id: number;
    status: "sent" | "failed" | "skipped";
    reason?: string | null;
    providerId?: string | null;
  }): Promise<void>;
  wait(ms: number): Promise<void>;
  log(event: string, fields: Record<string, unknown>): void;
};

const PROVIDER_DAILY_DEFAULT = 100;
const PROVIDER_MONTHLY_DEFAULT = 3000;

function num(value: unknown, fallback: number): number {
  if (value === null || value === undefined || value === "") return fallback;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function empty(skipped: ReminderSummary["skipped"], budget = 0): ReminderSummary {
  return {
    ok: true,
    skipped,
    eligible: 0,
    sent: 0,
    wouldSend: 0,
    skippedNoAddress: 0,
    skippedUnconfirmed: 0,
    skippedSuppressed: 0,
    skippedNotClaimed: 0,
    failed: 0,
    suppressed: 0,
    aborted: null,
    budget,
  };
}

export async function runModerationReminder(
  ports: ReminderPorts,
  options: { siteUrl: string; dryRun?: boolean; providerConfigured?: boolean; today: string },
): Promise<ReminderSummary> {
  const dryRun = options.dryRun === true;
  const settings = await ports.settings();

  // Its own switch, shut on apply, checked before anything is read.
  if (!digestEnabledFrom(settings.moderation_reminder_enabled)) {
    ports.log("reminder_skipped", { reason: "disabled" });
    return empty("disabled");
  }

  const caps: Caps = {
    dailyCap: num(settings.activity_digest_daily_cap, 60),
    monthlyCap: num(settings.activity_digest_monthly_cap, 1200),
    authReserveDaily: num(settings.activity_digest_auth_reserve_daily, 40),
    providerDailyLimit: num(settings.activity_digest_provider_daily_limit, PROVIDER_DAILY_DEFAULT),
    providerMonthlyLimit: num(
      settings.activity_digest_provider_monthly_limit,
      PROVIDER_MONTHLY_DEFAULT,
    ),
  };
  const maxAttempts = num(settings.activity_digest_max_attempts, 2);
  const delay = pacingDelayMs(num(settings.activity_digest_sends_per_second, 2));

  const [usage, authToday] = await Promise.all([ports.usage(), ports.authEmailsToday()]);
  const budget = remainingBudget(caps, {
    digestsToday: usage.today,
    digestsThisMonth: usage.thisMonth,
    authToday,
  });

  if (budget <= 0) return empty("budget_exhausted", budget);
  if (!dryRun && options.providerConfigured !== true) return empty("no_provider_key", budget);

  /*
   * The SQL decides everything: who is currently authorised, who enabled the
   * reminder, whether there is anything pending at all, and whether today's
   * single send is already claimed. There is no decision left to make here --
   * a candidate IS a send.
   */
  const rows = await ports.moderators();

  const summary: ReminderSummary = {
    ok: true,
    eligible: rows.length,
    sent: 0,
    wouldSend: 0,
    skippedNoAddress: 0,
    skippedUnconfirmed: 0,
    skippedSuppressed: 0,
    skippedNotClaimed: 0,
    failed: 0,
    suppressed: 0,
    aborted: null,
    budget,
  };

  for (const row of rows) {
    if (summary.sent + summary.wouldSend >= budget) {
      summary.aborted = "budget";
      break;
    }

    if (dryRun) {
      summary.wouldSend++;
      continue;
    }

    // Claim before send, and against the same shared cap.
    const id = await ports.claim(row.profile_id, "moderation_queue", budget + usage.today);
    if (id === null) {
      summary.skippedNotClaimed++;
      continue;
    }

    /*
     * The same three questions the member digest asks, and the reasoning is
     * identical even though the recipient is the operator rather than a member.
     *
     * The confirmation check is not ceremony here either: a moderator is
     * enrolled by a service-role write against an allowlist of ADDRESSES, so
     * a typo in that allowlist produces an `auth.users` row with an
     * unconfirmed address that matches, and the queue reminder would go to
     * whoever owns the address that was typed by mistake. It would carry no
     * member data -- the reminder deliberately contains a count and a link and
     * nothing else -- but it would hand a stranger the address of the admin
     * dashboard.
     */
    const resolved = await ports.address(row.profile_id);
    if (!resolved || !resolved.email) {
      await ports.finish({ id, status: "skipped", reason: "no_address" });
      summary.skippedNoAddress++;
      continue;
    }

    if (!mayEmail(resolved)) {
      await ports.finish({ id, status: "skipped", reason: "unconfirmed_email" });
      summary.skippedUnconfirmed++;
      continue;
    }

    const to = resolved.email;

    if (await ports.suppressed(to)) {
      await ports.finish({ id, status: "skipped", reason: "suppressed" });
      summary.skippedSuppressed++;
      continue;
    }

    const email = renderReminder(row, options.siteUrl);
    /* Typed rather than inferred: the port's fields are optional, and an
       inferred shape from this initialiser would be narrower than what `send`
       is allowed to return. */
    let result: {
      status: number;
      providerId?: string | null;
      reason?: string | null;
      name?: string | null;
    } = { status: 0, providerId: null, reason: "not_attempted", name: null };
    let recipientDead: SuppressionReason | null = null;

    for (let attempt = 0; mayRetry(attempt, maxAttempts); attempt++) {
      result = await ports.send({
        to,
        subject: email.subject,
        text: email.text,
        html: email.html,
        idempotencyKey: `moderation-${row.profile_id}-${options.today}`,
      });
      if (result.status >= 200 && result.status < 300) break;
      if (shouldAbortBatch(result.status)) break;
      if (isPermanentFailure(result.status)) {
        recipientDead = recipientFailureReason(result.status, result.name, result.reason);
        break;
      }
    }

    if (result.status >= 200 && result.status < 300) {
      await ports.finish({ id, status: "sent", providerId: result.providerId ?? null });
      summary.sent++;
    } else {
      await ports.finish({ id, status: "failed", reason: result.reason ?? `http_${result.status}` });
      summary.failed++;

      if (recipientDead) {
        await ports.suppress({
          email: to,
          reason: recipientDead,
          detail: `reminder/${result.status}`,
          profileId: row.profile_id,
        });
        summary.suppressed++;
        ports.log("reminder_suppressed", { reason: recipientDead, status: result.status });
      }

      if (shouldAbortBatch(result.status)) {
        summary.aborted = result.status === 429 ? "rate_limited" : "provider_error";
        break;
      }
    }

    await ports.wait(delay);
  }

  ports.log("reminder_run", { ...summary });
  return summary;
}
