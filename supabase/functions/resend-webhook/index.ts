/**
 * What the receiving mail server says happened, which is the only account
 * Eraya can get.
 *
 *   POST /functions/v1/resend-webhook
 *   svix-id / svix-timestamp / svix-signature
 *
 * ---------------------------------------------------------------------------
 * Why this endpoint has to exist
 * ---------------------------------------------------------------------------
 * A hard bounce is asynchronous. The send returns 200, Resend accepts the
 * message, and the rejection arrives minutes later from the recipient's own
 * server. Nothing in the send response can carry it, and the digest's Resend
 * key cannot read the account's suppression list -- it is send-only. So
 * without an inbound event there is no mechanism by which Eraya can ever learn
 * that an address is dead, and the worker would write to it again every
 * morning for ever.
 *
 * That is the entire job: receive `email.bounced` and `email.complained`, and
 * write a row to `notification_suppressions`. It grants nothing, reads no
 * member data and sends nothing.
 *
 * ---------------------------------------------------------------------------
 * Three properties, in the order they are checked
 * ---------------------------------------------------------------------------
 *   Nothing unsigned is believed. The RAW body is verified against the webhook
 *   secret before it is parsed -- `verifyResendSignature` signs
 *   `${id}.${timestamp}.${body}`, so parsing and re-serialising first would
 *   make every genuine delivery look forged. An unsigned request suppresses
 *   nobody, and neither does one signed with the wrong secret.
 *
 *   A captured request cannot be replayed. The timestamp is inside the signed
 *   content, so it cannot be edited, and anything outside a five-minute window
 *   is refused.
 *
 *   Nothing is acted on that is not a permanent failure. A transient bounce --
 *   a full mailbox, a server having a bad afternoon -- changes nothing;
 *   `suppressionsFromResendEvent` reads `bounce.type` and only `Permanent`
 *   suppresses.
 *
 * ---------------------------------------------------------------------------
 * Why it is safe to expose publicly, and why that is unavoidable
 * ---------------------------------------------------------------------------
 * Resend has no Supabase session and never will, so this must be deployed with
 * `verify_jwt = false` -- declared in `supabase/config.toml` next to
 * `payments-webhook`, which is public for the same reason. The signature is
 * the authentication.
 *
 * The worst a forged request could do, if the secret leaked, is stop Eraya
 * emailing somebody. That is a real harm and the reason the signature is
 * checked first -- but it is bounded: it cannot read anything, cannot grant
 * anything, cannot send anything, and cannot suppress an address that belongs
 * to no account.
 *
 * ---------------------------------------------------------------------------
 * ❗ It answers 200 to a verified event it did nothing with
 * ---------------------------------------------------------------------------
 * Resend retries a non-2xx for hours. An `email.delivered` this endpoint
 * ignores, or a bounce for an account deleted in the meantime, is a SUCCESS:
 * the event was received and correctly resulted in no change. Answering 500 to
 * it would turn an ordinary event into a retry storm against a function that
 * has nothing to do.
 *
 * A failed SIGNATURE is the opposite and answers 401, because a sender that
 * cannot sign should not be told its delivery was accepted.
 */

import { admin, json, log } from "../_shared/request.ts";
import {
  suppressionsFromResendEvent,
  verifyResendSignature,
} from "../_shared/suppression.ts";

Deno.serve(async (request: Request) => {
  // No CORS headers and no OPTIONS handler, deliberately: no browser calls
  // this, and advertising it to one would be the only reason to.
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  /*
   * Read the body as TEXT, once, before anything else looks at it. The
   * signature covers these exact bytes.
   */
  const raw = await request.text();

  const check = await verifyResendSignature({
    secret: Deno.env.get("RESEND_WEBHOOK_SECRET") ?? "",
    id: request.headers.get("svix-id") ?? "",
    timestamp: request.headers.get("svix-timestamp") ?? "",
    signature: request.headers.get("svix-signature") ?? "",
    payload: raw,
    nowSeconds: Math.floor(Date.now() / 1000),
  });

  if (!check.ok) {
    // The reason goes to the log, never to the caller. An endpoint that
    // explains why a forgery failed is a tool for making a better one.
    log("resend_webhook_refused", { reason: check.reason ?? "unknown" });
    return json({ error: "unauthorized" }, 401);
  }

  let event: unknown = null;
  try {
    event = JSON.parse(raw);
  } catch {
    log("resend_webhook_unparseable", { bytes: raw.length });
    // Signed but not JSON. Nothing to retry: it will not parse next time
    // either.
    return json({ ok: true, suppressed: 0, note: "unparseable" });
  }

  const suppressions = suppressionsFromResendEvent(event as Record<string, unknown>);

  const type = typeof (event as { type?: unknown })?.type === "string"
    ? (event as { type: string }).type
    : "unknown";

  if (suppressions.length === 0) {
    // Delivered, opened, delayed, transient bounce. Received and correctly
    // ignored.
    log("resend_webhook_ignored", { type });
    return json({ ok: true, suppressed: 0 });
  }

  const db = admin();
  let written = 0;
  let unknownAddress = 0;

  for (const entry of suppressions) {
    const { data, error } = await db.rpc("suppress_notification_email", {
      p_email: entry.email,
      p_reason: entry.reason,
      p_detail: entry.detail,
      p_profile: null,
    });

    if (error) {
      /*
       * A write that failed is worth retrying, so this one DOES answer 5xx --
       * the opposite of an ignored event. Resend will deliver it again and the
       * insert is idempotent on the profile, so a duplicate only bumps a
       * counter.
       */
      log("resend_webhook_write_failed", { type, reason: error.message.slice(0, 120) });
      return json({ error: "write_failed" }, 503);
    }

    if (data === true) written += 1;
    else unknownAddress += 1;
  }

  /*
   * ❗ The address is never logged, here or anywhere. The reason and the count
   * are what a person diagnosing this needs, and a log line naming who bounced
   * would put members' addresses in a retained operations log that nothing
   * else in this system keeps.
   */
  log("resend_webhook_suppressed", {
    type,
    reason: suppressions[0]?.reason ?? null,
    written,
    unknown_address: unknownAddress,
  });

  return json({ ok: true, suppressed: written, unknown_address: unknownAddress });
});
