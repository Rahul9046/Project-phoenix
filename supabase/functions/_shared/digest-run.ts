/**
 * One digest run, over injected ports.
 *
 * ---------------------------------------------------------------------------
 * Why this is not in `../activity-digest/index.ts`
 * ---------------------------------------------------------------------------
 * Because then nothing could test it. There is no Deno on this machine, so a
 * file that calls `Deno.serve` or constructs a Supabase client cannot be
 * imported, let alone run. The sequencing is where the expensive mistakes live
 * -- sending twice, sending to somebody who unsubscribed, emptying the Resend
 * allowance that sign-in depends on -- so the sequencing has to be the part
 * that is actually exercised.
 *
 * So every outside edge is a port: reading configuration, asking who is
 * eligible, claiming a slot, resolving an address, sending, recording. The real
 * worker passes adapters over Supabase and Resend; `digest-run.test.ts` passes
 * fakes and asserts what happened. Nothing here knows what a Supabase client or
 * an HTTP request is.
 *
 * ---------------------------------------------------------------------------
 * The order of operations, which is the safety property
 * ---------------------------------------------------------------------------
 *   1. Refuse if the kill switch is off. Before reading a single profile.
 *   2. Work out the remaining budget, counting authentication's own spend.
 *   3. Ask the database who is eligible -- consent, suspension, demonstration
 *      isolation, blocks and deletion are all decided in SQL, not here.
 *   4. Per member: decide, CLAIM, resolve address, check it is confirmed and
 *      not suppressed, send, record.
 *
 * Claim before send, never after. The claim is an insert against a unique index
 * on (profile_id, kind, day), so two workers racing both try and exactly one
 * wins. If this process dies between claiming and sending, the row stays
 * `claimed` -- a visible stuck send. The alternative ordering fails the other
 * way, and the other way is a second email about news that already went out.
 */

import {
  type Activity,
  type Caps,
  decideDigest,
  digestEnabledFrom,
  digestLocale,
  isPermanentFailure,
  mayRetry,
  memberDailyBudget,
  pacingDelayMs,
  remainingBudget,
  shouldAbortBatch,
} from "./digest.ts";
import { renderDigest } from "./digest-copy.ts";
import {
  type ResolvedAddress,
  type SuppressionReason,
  mayEmail,
  recipientFailureReason,
} from "./suppression.ts";

export type { ResolvedAddress };

export type DigestCandidate = {
  profile_id: string;
  ui_locale: string | null;
  unsubscribe_token: string;
  /** What is waiting, which is what the email reports. */
  interests: number;
  matches: number;
  unread: number;
  /** What arrived since the last digest, which is what the decision uses. */
  fresh_interests: number;
  fresh_matches: number;
  fresh_unread: number;
};

export type SendResult = {
  /** HTTP status, or 0 for a transport failure that never reached the provider. */
  status: number;
  providerId?: string | null;
  reason?: string | null;
  /**
   * The provider's machine-readable error name, when it gave one.
   *
   * Separate from `reason` because the two are read by different audiences:
   * `reason` is stored for a human diagnosing a failed row, and this is matched
   * against the closed set of recipient-level signals that may suppress an
   * address. Classifying on a prose message alone would make a suppression
   * depend on wording the provider is free to change.
   */
  name?: string | null;
};

export type DigestPorts = {
  /** Raw `ops_config` values, as strings, exactly as stored. */
  settings(): Promise<Record<string, string | null>>;
  /**
   * Notifications already claimed or sent. `today` and `thisMonth` count every
   * kind, because the provider allowance is shared; `todayDigests` counts only
   * member digests, which is what the pilot ceiling is about.
   *
   * `todayDigests` is optional so a response from a database that predates the
   * per-kind count is read as "unknown" rather than as zero.
   */
  usage(): Promise<{ today: number; thisMonth: number; todayDigests?: number }>;
  /** Authentication email sent today, so the reserve is measured not assumed. */
  authEmailsToday(): Promise<number>;
  candidates(limit: number): Promise<DigestCandidate[]>;
  /**
   * The delivery id, or null when somebody else holds today's slot for this
   * member -- OR when `dayCeiling` sends have already been claimed across every
   * kind. The second case is why the cap is a parameter: it is enforced inside
   * the database, under a lock, so two workers cannot each spend the whole
   * budget.
   */
  claim(profileId: string, dayCeiling: number): Promise<number | null>;
  /**
   * Resolved separately from `candidates`, which deliberately returns no
   * address. Carries whether the address was ever confirmed, because the
   * column that holds it is populated before any proof -- see
   * `suppression.ts`.
   */
  address(profileId: string): Promise<ResolvedAddress | null>;
  /**
   * Has this address bounced permanently or complained?
   *
   * Asked AFTER the address is resolved and not before, because the candidate
   * query knows no addresses. The SQL excludes suppressed members too; this is
   * the layer that still holds when the address on the account is not the one
   * the query matched -- a member who changed it to one that had already
   * bounced under a different account.
   */
  suppressed(email: string): Promise<boolean>;
  /** Record an address as finished. Called only on a recipient-level failure. */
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
    /** The page a human lands on, which asks before changing anything. */
    unsubscribeUrl: string;
    /** The POST-only endpoint a mail client's own button calls (RFC 8058). */
    oneClickUrl: string;
    idempotencyKey: string;
  }): Promise<SendResult>;
  finish(input: {
    id: number;
    status: "sent" | "failed" | "skipped";
    counts?: Activity;
    providerId?: string | null;
    reason?: string | null;
  }): Promise<void>;
  /** Pacing. A test passes a no-op so the suite does not actually wait. */
  wait(ms: number): Promise<void>;
  log(event: string, fields: Record<string, unknown>): void;
};

export type DigestOptions = {
  siteUrl: string;
  /** True runs every decision and sends nothing. How the first run is inspected. */
  dryRun?: boolean;
  /** Absent means the provider is not configured; a real run then refuses. */
  providerConfigured?: boolean;
  /** Injected so the idempotency key and the day boundary are deterministic. */
  today: string;
};

export type DigestSummary = {
  ok: boolean;
  dryRun: boolean;
  skipped?: "disabled" | "budget_exhausted" | "no_provider_key";
  eligible: number;
  sent: number;
  wouldSend: number;
  skippedNoActivity: number;
  skippedNothingNew: number;
  skippedNoAddress: number;
  /** Had an address, had never proved they could receive mail at it. */
  skippedUnconfirmed: number;
  /** Had a confirmed address that has permanently bounced or complained. */
  skippedSuppressed: number;
  skippedNotClaimed: number;
  failed: number;
  /** Addresses this run added to the suppression list. */
  suppressed: number;
  aborted: string | null;
  budget: number;
};

const PROVIDER_DAILY_DEFAULT = 100;
const PROVIDER_MONTHLY_DEFAULT = 3000;

function num(value: unknown, fallback: number): number {
  if (value === null || value === undefined || value === "") return fallback;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function empty(dryRun: boolean, skipped: DigestSummary["skipped"], budget = 0): DigestSummary {
  return {
    ok: true,
    dryRun,
    skipped,
    eligible: 0,
    sent: 0,
    wouldSend: 0,
    skippedNoActivity: 0,
    skippedNothingNew: 0,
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

export async function runDigest(
  ports: DigestPorts,
  options: DigestOptions,
): Promise<DigestSummary> {
  const dryRun = options.dryRun === true;
  const settings = await ports.settings();

  // ---- Gate 1. Before reading a single profile. --------------------------
  if (!digestEnabledFrom(settings.activity_digest_enabled)) {
    ports.log("digest_skipped", { reason: "disabled" });
    return empty(dryRun, "disabled");
  }

  const caps: Caps = {
    dailyCap: num(settings.activity_digest_daily_cap, 60),
    monthlyCap: num(settings.activity_digest_monthly_cap, 1200),
    authReserveDaily: num(settings.activity_digest_auth_reserve_daily, 40),
    providerDailyLimit: num(
      settings.activity_digest_provider_daily_limit,
      PROVIDER_DAILY_DEFAULT,
    ),
    providerMonthlyLimit: num(
      settings.activity_digest_provider_monthly_limit,
      PROVIDER_MONTHLY_DEFAULT,
    ),
  };
  const maxAttempts = num(settings.activity_digest_max_attempts, 2);
  const delay = pacingDelayMs(num(settings.activity_digest_sends_per_second, 2));

  const [usage, authToday] = await Promise.all([ports.usage(), ports.authEmailsToday()]);
  const sharedBudget = remainingBudget(caps, {
    digestsToday: usage.today,
    digestsThisMonth: usage.thisMonth,
    authToday,
  });

  /*
   * The member digest's own ceiling, which is what makes the pilot a pilot.
   * Smaller than the shared budget while `activity_digest_member_daily_cap` is
   * set low, equal to it when the key is absent -- see `memberDailyBudget`.
   *
   * ❗ The two are not interchangeable below. `budget` stops this loop, and
   * `dayCeiling` -- computed from the SHARED budget -- is what each claim tells
   * the database. Passing the member ceiling to the claim instead would make a
   * five-a-day pilot also refuse the moderator reminder, which is the thing
   * that stops a photograph sitting invisible for a week.
   */
  const budget = memberDailyBudget(
    caps,
    settings.activity_digest_member_daily_cap === null ||
      settings.activity_digest_member_daily_cap === undefined
      ? null
      : num(settings.activity_digest_member_daily_cap, caps.dailyCap),
    num(usage.todayDigests, 0),
    sharedBudget,
  );

  ports.log("digest_budget", {
    budget,
    sharedBudget,
    today: usage.today,
    todayDigests: usage.todayDigests ?? null,
    month: usage.thisMonth,
    authToday,
    dryRun,
  });

  if (budget <= 0) return empty(dryRun, "budget_exhausted", budget);

  /*
   * The absolute number of sends allowed today, across every kind -- what has
   * already gone plus what is left. Passed into each claim so the database can
   * refuse the one that would exceed it.
   *
   * ❗ The worker's own `budget` arithmetic is advisory. It is computed once,
   * at the top of a run, so two workers starting together compute the same
   * answer and would between them send twice it. The loop below still respects
   * `budget` because stopping early is cheaper than being refused, but the
   * thing that makes the ceiling TRUE is the check inside
   * `claim_digest_slot`.
   */
  const dayCeiling = usage.today + sharedBudget;

  /*
   * A real run with no provider key refuses here, before anything is claimed.
   * Discovering a missing secret after the claim would leave a row marked
   * `claimed` for every eligible member and nothing sent -- today's slots all
   * spent on an error. Tomorrow would recover, the claim being per day, but
   * today would be silently lost and would look like a successful quiet run.
   */
  if (!dryRun && options.providerConfigured !== true) {
    ports.log("digest_failed", { reason: "no_provider_key" });
    return empty(dryRun, "no_provider_key", budget);
  }

  /*
   * Ask for more than the budget. Most candidates are filtered out here by
   * `decideDigest` -- 47 of 76 members have no activity at all -- so fetching
   * exactly `budget` rows would send far fewer than the budget allows.
   */
  const rows = await ports.candidates(Math.min(budget * 3, 1000));

  const summary: DigestSummary = {
    ok: true,
    dryRun,
    eligible: rows.length,
    sent: 0,
    wouldSend: 0,
    skippedNoActivity: 0,
    skippedNothingNew: 0,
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

    const now: Activity = {
      interests: num(row.interests, 0),
      matches: num(row.matches, 0),
      unread: num(row.unread, 0),
    };

    const decision = decideDigest(now, {
      interests: num(row.fresh_interests, 0),
      matches: num(row.fresh_matches, 0),
      unread: num(row.fresh_unread, 0),
    });

    if (!decision.send) {
      if (decision.reason === "no-activity") summary.skippedNoActivity++;
      else summary.skippedNothingNew++;
      continue;
    }

    if (dryRun) {
      summary.wouldSend++;
      continue;
    }

    // ---- Claim, then send. Never the other way round. --------------------
    const id = await ports.claim(row.profile_id, dayCeiling);
    if (id === null) {
      summary.skippedNotClaimed++;
      continue;
    }

    /*
     * ---- Three questions about the address, in increasing cost ------------
     *
     * Is there one; has it been proved; is it finished. Each answer that stops
     * the send marks the claimed row with its own reason rather than a generic
     * skip, because these three are diagnosed completely differently: no
     * address is an account in a state nothing should produce, unconfirmed is
     * a member who has not finished arriving, and suppressed is a member who
     * cannot be reached again and never will be.
     *
     * All three run AFTER the claim. That spends today's slot on a member who
     * receives nothing, which is deliberate: re-asking tomorrow costs one
     * query, and the alternative ordering -- check, then claim -- reopens the
     * window in which two workers both get past the check.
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

    /*
     * Two addresses, and they are not interchangeable. The footer link lands on
     * a page that asks first, because mail clients prefetch links and a GET
     * that unsubscribed people would do it on their behalf. The one-click
     * endpoint is POST-only and is what `List-Unsubscribe-Post` names.
     */
    const site = options.siteUrl.replace(/\/$/, "");
    const token = encodeURIComponent(row.unsubscribe_token);
    const unsubscribeUrl = `${site}/unsubscribe?token=${token}`;
    const oneClickUrl = `${site}/api/unsubscribe?token=${token}`;
    const email = renderDigest(digestLocale(row.ui_locale), now, options.siteUrl, unsubscribeUrl);

    let result: SendResult = { status: 0, reason: "not_attempted" };
    let recipientDead: SuppressionReason | null = null;
    for (let attempt = 0; mayRetry(attempt, maxAttempts); attempt++) {
      result = await ports.send({
        to,
        subject: email.subject,
        text: email.text,
        html: email.html,
        unsubscribeUrl,
        oneClickUrl,
        idempotencyKey: `digest-${row.profile_id}-${options.today}`,
      });
      if (result.status >= 200 && result.status < 300) break;
      // A 429 or 5xx is about the account, not this member: retrying inside the
      // same second makes it worse, and the batch stops below.
      if (shouldAbortBatch(result.status)) break;
      /*
       * A 4xx that is not 429 is about this message and will say the same thing
       * next time. Spending a second request on it spends the allowance
       * sign-in email depends on.
       *
       * Whether it also means the ADDRESS is finished is a narrower question,
       * and `recipientFailureReason` answers null unless the provider named the
       * recipient. A bad `from` domain is a permanent failure for everybody in
       * the batch, and reading it as a bounce would retire the whole list.
       */
      if (isPermanentFailure(result.status)) {
        recipientDead = recipientFailureReason(result.status, result.name, result.reason);
        break;
      }
    }

    if (result.status >= 200 && result.status < 300) {
      await ports.finish({
        id,
        status: "sent",
        counts: now,
        providerId: result.providerId ?? null,
      });
      summary.sent++;
    } else {
      await ports.finish({ id, status: "failed", reason: result.reason ?? `http_${result.status}` });
      summary.failed++;

      /*
       * Record the address as finished, so tomorrow's run excludes it in SQL
       * rather than spending another provider request discovering the same
       * thing. Only when the provider named the recipient -- see above.
       */
      if (recipientDead) {
        await ports.suppress({
          email: to,
          reason: recipientDead,
          detail: `send/${result.status}`,
          profileId: row.profile_id,
        });
        summary.suppressed++;
        ports.log("digest_suppressed", { reason: recipientDead, status: result.status });
      }

      if (shouldAbortBatch(result.status)) {
        summary.aborted = result.status === 429 ? "rate_limited" : "provider_error";
        break;
      }
    }

    await ports.wait(delay);
  }

  ports.log("digest_run", { ...summary });
  return summary;
}
