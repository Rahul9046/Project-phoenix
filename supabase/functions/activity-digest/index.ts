/**
 * The daily activity digest worker.
 *
 *   POST /functions/v1/activity-digest
 *   Authorization: Bearer <anon key>          -- the gateway's gate
 *   x-digest-secret: <ACTIVITY_DIGEST_CRON_SECRET>   -- this function's gate
 *   {"dry_run": true}   -- optional; decides everything, sends nothing
 *
 * ---------------------------------------------------------------------------
 * ❗ TWO headers, and the first one is not optional
 * ---------------------------------------------------------------------------
 * There are two gates in front of this code and they belong to different
 * things. Supabase's gateway requires a JWT -- `verify_jwt` defaults to true
 * and `config.toml` now says so out loud -- and refuses with 401
 * `UNAUTHORIZED_NO_AUTH_HEADER` before a single line below runs. Only then
 * does `x-digest-secret` get looked at.
 *
 * The first version of the runbook sent the secret alone. Everything in this
 * file was correct and the daily run would have returned 401 every morning
 * for ever: no email, and nothing that notices the absence of one. Nothing in
 * this file could have revealed that, which is why it is written here.
 *
 * The anon key is public by design -- it ships in every client bundle -- so
 * sending it costs nothing and proves nothing on its own. It is the secret
 * below that says "this is the scheduler".
 *
 * Deliberately thin. Every decision is in `_shared/digest.ts` and every step of
 * the sequence is in `_shared/digest-run.ts`, both of which are plain
 * TypeScript over injected ports and are exercised by `npm test` under Node.
 * There is no Deno on the build machine, so anything written in *this* file
 * cannot be run before production sees it -- which is why this file contains
 * only the adapters and the one check that must happen before anything else.
 *
 * ---------------------------------------------------------------------------
 * Three gates, and this function opens none of them
 * ---------------------------------------------------------------------------
 *   1. `ops_config.activity_digest_enabled` must be `true`. It is `false` on
 *      apply, and `runDigest` refuses before reading a single profile.
 *   2. `ops_config.activity_digest_default_optin` decides whether a member who
 *      has never been asked counts as a recipient. It is `false`, because
 *      registering is not consent to be emailed about engagement.
 *   3. The `pg_cron` job is created inactive, so nothing calls this on a
 *      schedule until somebody enables it.
 *
 * Deploying this function is therefore inert. There is no window in which the
 * code is live and the decision has not been taken.
 *
 * ---------------------------------------------------------------------------
 * Why a shared secret and not the service-role key
 * ---------------------------------------------------------------------------
 * The scheduler has to prove it is the scheduler; it does not have to be
 * omnipotent. `pg_cron` reads the secret from Vault and sends it in a header,
 * and this compares it without leaking a timing signal. A leak of that secret
 * lets somebody trigger a run early -- bounded by every cap in `runDigest`,
 * and able to read and write nothing else. A leak of the service-role key
 * would be the whole database.
 *
 * Unset means closed: with no secret configured the comparison fails for every
 * caller, the scheduler included.
 *
 * ---------------------------------------------------------------------------
 * Why a separate Resend key
 * ---------------------------------------------------------------------------
 * `RESEND_DIGEST_API_KEY`, never the key Supabase Auth uses for SMTP.
 *
 * One Resend account sends both, and the sign-in link is the more important by
 * a wide margin: a member who misses a digest has lost nothing they knew
 * about, and a member who cannot receive a sign-in link cannot use Eraya at
 * all. Two keys means this can be revoked in one click without touching
 * authentication, and that a digest which misbehaves gets its own key
 * throttled rather than the front door's.
 */

import { admin, CORS, json, log } from "../_shared/request.ts";
import { type DigestPorts, runDigest } from "../_shared/digest-run.ts";
import {
  type ReminderCandidate,
  type ReminderPorts,
  runModerationReminder,
} from "../_shared/moderation-reminder.ts";

/** Length-independent comparison, so a wrong secret leaks no timing signal. */
function secretMatches(given: string, expected: string): boolean {
  if (expected.length === 0) return false;
  if (given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < given.length; i++) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

const SETTING_KEYS = [
  "activity_digest_enabled",
  "activity_digest_default_optin",
  "activity_digest_daily_cap",
  "activity_digest_member_daily_cap",
  "activity_digest_monthly_cap",
  "activity_digest_auth_reserve_daily",
  "activity_digest_max_attempts",
  "activity_digest_sends_per_second",
  "activity_digest_provider_daily_limit",
  "activity_digest_provider_monthly_limit",
  "moderation_reminder_enabled",
];

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const expected = Deno.env.get("ACTIVITY_DIGEST_CRON_SECRET") ?? "";
  const given = request.headers.get("x-digest-secret") ?? "";
  if (!secretMatches(given, expected)) {
    // Nothing about why. A caller without the secret learns only that it failed.
    log("digest_refused", { reason: "secret" });
    return json({ error: "forbidden" }, 403);
  }

  let dryRun = false;
  try {
    const body = await request.json();
    dryRun = body?.dry_run === true;
  } catch {
    // An empty body is the scheduler's normal case.
  }

  const db = admin();
  const apiKey = Deno.env.get("RESEND_DIGEST_API_KEY") ?? "";
  const siteUrl = Deno.env.get("ERAYA_SITE_URL") ?? "https://eraya.app";
  const from = Deno.env.get("ERAYA_DIGEST_FROM") ?? "Eraya <no-reply@eraya.app>";

  /*
   * Where the provider lives, so delivery can be pointed at a mock.
   *
   * ❗ This exists for one reason: there is no Deno on the build machine, so the
   * ONLY way to execute this file before production sees it is to run it in the
   * local stack's own Deno container -- and doing that against the real Resend
   * would email real people. With this, `npm run digest:serve` points it at a
   * local mock and the whole path is exercised end to end: secret, config,
   * candidate query, claim, address, send, record.
   *
   * It defaults to Resend. An operator who never sets it cannot accidentally
   * send somewhere else, and setting it to anything but Resend in production
   * would stop mail going out rather than redirect it somewhere unintended --
   * the safe direction for a variable whose purpose is testing.
   */
  const providerBase = Deno.env.get("RESEND_API_BASE") ?? "https://api.resend.com";

  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const today = startOfDay.toISOString().slice(0, 10);

  /*
   * One claim adapter for both runs. The cap is the day's absolute ceiling
   * across every kind, and the database refuses anything beyond it while
   * holding a lock -- see claim_digest_slot.
   */
  async function claimSlot(profileId: string, kind: string, dayCeiling: number) {
    const { data } = await db.rpc("claim_digest_slot", {
      p_member: profileId,
      p_kind: kind,
      p_cap: Math.max(0, Math.floor(dayCeiling)),
    });
    const id = Array.isArray(data) ? data[0] : data;
    return typeof id === "number" ? id : id ? Number(id) : null;
  }

  const ports: DigestPorts = {
    async settings() {
      const { data } = await db.from("ops_config").select("key,value").in("key", SETTING_KEYS);
      const out: Record<string, string | null> = {};
      for (const key of SETTING_KEYS) {
        const row = data?.find((r) => r.key === key);
        out[key] = row
          ? typeof row.value === "string"
            ? row.value
            : JSON.stringify(row.value)
          : null;
      }
      return out;
    },

    async usage() {
      /*
       * Two calls, because the second question could not be answered by
       * extending the first function: Postgres refuses to change a function's
       * return type in place. See `digest_sent_count_for_kind`.
       *
       * ❗ `todayDigests` is left UNDEFINED when the second call fails, not
       * zero. Zero would read as "no digests sent yet today" and hand the run
       * the whole pilot allowance a second time; undefined makes
       * `memberDailyBudget` fall back to the shared cap, which is still a real
       * ceiling. Neither is ideal and one of them double-sends.
       */
      const [counts, kind] = await Promise.all([
        db.rpc("digest_sent_counts"),
        db.rpc("digest_sent_count_for_kind", { p_kind: "activity_digest" }),
      ]);
      const row = Array.isArray(counts.data) ? counts.data[0] : counts.data;
      const perKind = Array.isArray(kind.data) ? kind.data[0] : kind.data;
      return {
        today: Number(row?.today ?? 0),
        thisMonth: Number(row?.this_month ?? 0),
        todayDigests: kind.error || perKind === null || perKind === undefined
          ? undefined
          : Number(perKind),
      };
    },

    /*
     * `email_auth_requested` is the one auth_event that costs a Resend send.
     * Google sign-in sends nothing and phone codes go to MSG91, so counting
     * every auth event would overstate the spend and starve the digest for no
     * reason.
     */
    async authEmailsToday() {
      const { count } = await db
        .from("auth_events")
        .select("*", { count: "exact", head: true })
        .eq("event", "email_auth_requested")
        .gte("occurred_at", startOfDay.toISOString());
      return Number(count ?? 0);
    },

    async candidates(limit) {
      const { data, error } = await db.rpc("activity_digest_candidates", { p_limit: limit });
      if (error) throw new Error("candidates_unreadable");
      return (data ?? []) as Awaited<ReturnType<DigestPorts["candidates"]>>;
    },

    async claim(profileId, dayCeiling) {
      return claimSlot(profileId, "activity_digest", dayCeiling);
    },

    /* Resolved here and nowhere else. Never selected by the candidates query,
       never logged, never stored.

       ❗ `email_confirmed_at` comes back with it, and is carried rather than
       dropped: `email` is populated the moment the auth row exists, which is
       before anybody has proved they can receive mail there. The candidate
       query already excludes an unconfirmed address in SQL; this is the second
       of the two, and the redundancy is the point -- the SQL cannot be
       forgotten by a caller and this cannot be lost by a query being
       rewritten. */
    async address(profileId) {
      const { data, error } = await db.auth.admin.getUserById(profileId);
      if (error) return null;
      const email = data?.user?.email ?? "";
      if (!email) return null;
      return { email, confirmed: Boolean(data?.user?.email_confirmed_at) };
    },

    async suppressed(email) {
      const { data, error } = await db.rpc("notification_email_suppressed", {
        p_email: email,
      });
      /*
       * ❗ Unreadable means suppressed. If the question cannot be answered the
       * worker must not send: the failure mode of the safe direction is a
       * member who hears nothing today, and the failure mode of the other one
       * is Eraya writing to an address that has already bounced -- which costs
       * the sending domain that also carries every sign-in link.
       */
      if (error) {
        log("digest_suppression_unreadable", { reason: error.message.slice(0, 120) });
        return true;
      }
      return data === true;
    },

    async suppress({ email, reason, detail, profileId }) {
      const { error } = await db.rpc("suppress_notification_email", {
        p_email: email,
        p_reason: reason,
        p_detail: detail,
        p_profile: profileId,
      });
      if (error) log("digest_suppress_failed", { reason: error.message.slice(0, 120) });
    },

    async send({ to, subject, text, html, oneClickUrl, idempotencyKey }) {
      try {
        const response = await fetch(`${providerBase.replace(/\/$/, "")}/emails`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            "Idempotency-Key": idempotencyKey,
          },
          body: JSON.stringify({
            from,
            to: [to],
            subject,
            text,
            html,
            // So a mail client's own unsubscribe button works and the member
            // never has to hunt for the footer link.
            headers: {
              "List-Unsubscribe": `<${oneClickUrl}>`,
              "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            },
          }),
        });
        const payload = await response.json().catch(() => null);
        return {
          status: response.status,
          providerId: typeof payload?.id === "string" ? payload.id : null,
          reason: typeof payload?.message === "string" ? payload.message : null,
          /* The machine-readable name, which is what decides whether a
             permanent failure suppresses the ADDRESS or only abandons this
             message. Classifying on the prose message alone would make a
             suppression depend on wording the provider is free to change. */
          name: typeof payload?.name === "string" ? payload.name : null,
        };
      } catch (error) {
        // Never reached the provider at all. Status 0 is not a 5xx, so the
        // batch continues -- one member's transport blip is not an outage.
        return { status: 0, reason: error instanceof Error ? error.name : "fetch_failed" };
      }
    },

    async finish({ id, status, counts, providerId, reason }) {
      await db.rpc("finish_digest_delivery", {
        p_id: id,
        p_status: status,
        p_interests: counts?.interests ?? null,
        p_matches: counts?.matches ?? null,
        p_unread: counts?.unread ?? null,
        p_provider_message_id: providerId ?? null,
        p_failure_reason: reason ?? null,
      });
    },

    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    log: (event, fields) => log(event, fields as Record<string, string | number | boolean | null>),
  };

  /*
   * The moderator reminder shares every port the digest uses except the
   * candidate query, so it is a projection of the same object rather than a
   * second set of adapters. Sharing them is the point: one Resend account, one
   * budget, one claim mechanism.
   */
  const reminderPorts: ReminderPorts = {
    settings: ports.settings,
    usage: ports.usage,
    authEmailsToday: ports.authEmailsToday,
    async moderators() {
      const { data, error } = await db.rpc("moderation_reminder_candidates");
      if (error) throw new Error("moderators_unreadable");
      return (data ?? []) as ReminderCandidate[];
    },
    claim: (profileId, kind, cap) => claimSlot(profileId, kind, cap),
    address: ports.address,
    suppressed: ports.suppressed,
    suppress: ports.suppress,
    send: ({ to, subject, text, html, idempotencyKey }) =>
      ports.send({
        to,
        subject,
        text,
        html,
        // A reminder has no unsubscribe link: it is an operational message to
        // somebody whose access the operator controls, and the way to stop it is
        // to switch it off or to stop being a moderator. A one-click link would
        // be a way for a moderator to silence the queue without telling anybody.
        unsubscribeUrl: "",
        oneClickUrl: "",
        idempotencyKey,
      }),
    finish: ({ id, status, reason, providerId }) =>
      ports.finish({ id, status, reason, providerId }),
    wait: ports.wait,
    log: ports.log,
  };

  const options = { siteUrl, dryRun, providerConfigured: apiKey.length > 0, today };

  try {
    /*
     * The member digest first, deliberately. If the day's allowance is tight,
     * the people waiting to hear that somebody chose them come before an
     * operational nudge -- and the reminder's own budget check will then refuse
     * rather than overspend.
     */
    const digest = await runDigest(ports, options);
    const reminder = await runModerationReminder(reminderPorts, options);
    return json({ digest, reminder });
  } catch (error) {
    log("digest_failed", { reason: error instanceof Error ? error.message : "unknown" });
    return json({ error: "digest_failed" }, 500);
  }
});
