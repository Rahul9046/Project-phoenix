/**
 * The daily activity digest worker.
 *
 *   POST /functions/v1/activity-digest
 *   x-digest-secret: <ACTIVITY_DIGEST_CRON_SECRET>
 *   {"dry_run": true}   -- optional; decides everything, sends nothing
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
  "activity_digest_monthly_cap",
  "activity_digest_auth_reserve_daily",
  "activity_digest_max_attempts",
  "activity_digest_sends_per_second",
  "activity_digest_provider_daily_limit",
  "activity_digest_provider_monthly_limit",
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

  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const today = startOfDay.toISOString().slice(0, 10);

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
      const { data } = await db.rpc("digest_sent_counts");
      const row = Array.isArray(data) ? data[0] : data;
      return { today: Number(row?.today ?? 0), thisMonth: Number(row?.this_month ?? 0) };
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

    async claim(profileId) {
      const { data } = await db.rpc("claim_digest_slot", {
        p_member: profileId,
        p_kind: "activity_digest",
      });
      const id = Array.isArray(data) ? data[0] : data;
      return typeof id === "number" ? id : id ? Number(id) : null;
    },

    /* Resolved here and nowhere else. Never selected by the candidates query,
       never logged, never stored. */
    async address(profileId) {
      const { data, error } = await db.auth.admin.getUserById(profileId);
      if (error) return null;
      return data?.user?.email ?? null;
    },

    async send({ to, subject, text, html, oneClickUrl, idempotencyKey }) {
      try {
        const response = await fetch("https://api.resend.com/emails", {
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

  try {
    const summary = await runDigest(ports, {
      siteUrl,
      dryRun,
      providerConfigured: apiKey.length > 0,
      today,
    });
    return json(summary);
  } catch (error) {
    log("digest_failed", { reason: error instanceof Error ? error.message : "unknown" });
    return json({ error: "digest_failed" }, 500);
  }
});
