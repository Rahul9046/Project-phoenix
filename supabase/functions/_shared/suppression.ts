/**
 * Who must never be emailed again, and how that is decided.
 *
 * ---------------------------------------------------------------------------
 * Why a list of our own, when Resend keeps one
 * ---------------------------------------------------------------------------
 * Resend maintains its own suppression list and the digest key cannot read it.
 * The key is send-only -- measured, not assumed -- so "ask the provider whether
 * this address has bounced" is not an operation Eraya can perform, and granting
 * the key the permission that would make it possible would also grant it the
 * ability to read every address the account has ever sent to.
 *
 * So the exclusion has to be local. Two sources feed it, and they are not
 * equally good:
 *
 *   The webhook, which is authoritative. A hard bounce is asynchronous -- the
 *   send returns 200 and the rejection arrives minutes later from the
 *   receiving server -- so it is the ONLY way Eraya can learn that an address
 *   is dead. `email.bounced` with a permanent type, and `email.complained`,
 *   are the two events that end a relationship.
 *
 *   The send response, which is a hint. A 4xx naming the recipient means this
 *   address will fail the same way tomorrow, so it is worth recording. A 4xx
 *   that does not name the recipient is about the MESSAGE -- a bad `from`
 *   domain, a malformed subject -- and must never suppress anybody, because
 *   that failure applies to every recipient at once and would empty the list
 *   of people Eraya may ever write to on the strength of one configuration
 *   mistake.
 *
 * ---------------------------------------------------------------------------
 * The rule is an allowlist, because over-suppression is the expensive error
 * ---------------------------------------------------------------------------
 * A missed suppression costs one wasted provider request a day against a
 * member who was never going to read it. An over-eager suppression costs a
 * member who wanted the email and will never be offered it again -- silently,
 * because nothing in the product shows a member that they are suppressed.
 *
 * So `recipientFailureReason` recognises a closed set of recipient-level
 * signals and returns null for everything else. An unrecognised permanent
 * failure stops the retry -- `isPermanentFailure` in `digest.ts` already does
 * that -- and suppresses nobody.
 */

/** Why an address is on the list. Stored; never shown to a member. */
export type SuppressionReason =
  | "hard_bounce"
  | "complaint"
  | "invalid_address"
  | "provider_suppressed"
  | "manual";

export const SUPPRESSION_REASONS: readonly SuppressionReason[] = [
  "hard_bounce",
  "complaint",
  "invalid_address",
  "provider_suppressed",
  "manual",
];

/**
 * The one normalisation, and it is deliberately minimal.
 *
 * Lowercase and trim, and nothing else. No stripping of dots, no cutting at a
 * `+`: those are one provider's conventions, not SMTP's, and applying them
 * would make `a.b@example.com` and `ab@example.com` the same address at a
 * provider where they are two different people. Suppressing a stranger because
 * somebody whose address resembled theirs bounced is a worse failure than
 * sending one extra email.
 *
 * Folding case is what every ESP does, and matching their behaviour is what
 * makes a local suppression list agree with the provider's.
 */
export function normaliseEmail(value: string | null | undefined): string {
  return String(value ?? "").trim().toLowerCase();
}

/** Shape enough to be an address at all. A sanity floor, not validation. */
export function looksLikeEmail(value: string | null | undefined): boolean {
  const email = normaliseEmail(value);
  return /^[^\s@]+@[^\s@.]+\.[^\s@]+$/.test(email) && email.length <= 320;
}

/**
 * An address as the identity system reports it, and whether the person has
 * ever proved they can receive mail there.
 *
 * ---------------------------------------------------------------------------
 * Why `confirmed` is carried rather than assumed
 * ---------------------------------------------------------------------------
 * Every one of Eraya's sign-in routes happens to confirm the address -- a
 * one-time code is proof of receipt by construction, and Google asserts it --
 * so at the time of writing every account in production is confirmed and this
 * flag excludes nobody. That is exactly why it has to be explicit.
 *
 * `auth.users.email` is populated the moment a row exists, which is BEFORE any
 * proof. An address typed into the sign-in form with a typo, or changed to a
 * new one and not yet verified, sits in that column looking identical to a
 * confirmed one. Emailing it means sending a stranger an account's activity --
 * who is interested in whom -- because somebody mistyped their own address.
 * The window for that is small today and widens the moment a password route, an
 * admin-created account or an email-change flow exists.
 *
 * So eligibility asks `email_confirmed_at`, not `email`, in the SQL and again
 * here. One of the two is redundant on purpose: the SQL cannot be forgotten by
 * a caller, and this one cannot be lost by a query being rewritten.
 */
export type ResolvedAddress = {
  email: string;
  /** `auth.users.email_confirmed_at is not null`. Never inferred. */
  confirmed: boolean;
};

/**
 * Whether this resolved address may be written to at all.
 *
 * Shape and confirmation only -- suppression is a database question and is
 * asked separately, because the answer changes between runs while this does
 * not.
 */
export function mayEmail(address: ResolvedAddress | null | undefined): boolean {
  if (!address) return false;
  if (address.confirmed !== true) return false;
  return looksLikeEmail(address.email);
}

/*
 * The closed set of recipient-level signals.
 *
 * Matched case-insensitively against the provider's error `name` and
 * `message`, both of which Resend returns in the body of a 4xx. Each entry
 * names the RECIPIENT and could not plausibly be caused by a bad `from`
 * address, a bad subject or a malformed body -- which is the test for adding
 * one.
 *
 * Deliberately absent: `validation_error`, `invalid_parameter`,
 * `missing_required_field`. All three are message-level, and all three would,
 * on a single misconfiguration, suppress every member in the batch.
 */
const RECIPIENT_SIGNALS: ReadonlyArray<{ text: string; reason: SuppressionReason }> = [
  { text: "invalid_to_address", reason: "invalid_address" },
  { text: "invalid recipient", reason: "invalid_address" },
  { text: "recipient is invalid", reason: "invalid_address" },
  { text: "invalid email address", reason: "invalid_address" },
  { text: "mailbox does not exist", reason: "hard_bounce" },
  { text: "mailbox unavailable", reason: "hard_bounce" },
  { text: "no such user", reason: "hard_bounce" },
  { text: "user unknown", reason: "hard_bounce" },
  { text: "hard bounce", reason: "hard_bounce" },
  { text: "has bounced", reason: "hard_bounce" },
  { text: "suppress", reason: "provider_suppressed" },
  { text: "blocked recipient", reason: "provider_suppressed" },
  { text: "on your blocklist", reason: "provider_suppressed" },
];

/**
 * Why this send result means the ADDRESS is finished, or null if it does not.
 *
 * Null for every transient status, so a rate limit or an outage can never
 * suppress anybody: a 429 is the provider saying "not now", and reading that
 * as "not ever" would, during one bad minute, permanently silence everybody
 * the worker happened to reach.
 */
export function recipientFailureReason(
  status: number,
  name?: string | null,
  message?: string | null,
): SuppressionReason | null {
  if (!Number.isFinite(status)) return null;
  // Transient. Never a statement about the address.
  if (status === 0 || status === 429 || status >= 500) return null;
  // 2xx and 3xx are not failures at all.
  if (status < 400) return null;

  const haystack = `${name ?? ""} ${message ?? ""}`.toLowerCase();
  for (const signal of RECIPIENT_SIGNALS) {
    if (haystack.includes(signal.text)) return signal.reason;
  }
  return null;
}

// ---------------------------------------------------------------------------
// The webhook, which is the authoritative source
// ---------------------------------------------------------------------------

export type Suppression = {
  email: string;
  reason: SuppressionReason;
  /** Short, for diagnosis. Never the subject and never the body. */
  detail: string;
};

type ResendEventData = {
  to?: unknown;
  email_id?: unknown;
  bounce?: { type?: unknown; subType?: unknown } | null;
};

export type ResendEvent = {
  type?: unknown;
  data?: ResendEventData | null;
};

/** Every address in `data.to`, normalised, de-duplicated, shaped like an address. */
function recipients(data: ResendEventData | null | undefined): string[] {
  const raw = data?.to;
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : [];
  const out: string[] = [];
  for (const entry of list) {
    const email = normaliseEmail(typeof entry === "string" ? entry : "");
    if (looksLikeEmail(email) && !out.includes(email)) out.push(email);
  }
  return out;
}

/**
 * What this event suppresses, which for most events is nobody.
 *
 * Only two event types end a relationship, and one of them has to be read
 * carefully.
 *
 * `email.bounced` is NOT automatically permanent. Resend reports a
 * `bounce.type` of `Permanent`, `Transient` or `Undetermined`, and a transient
 * bounce is a full mailbox or a server having a bad afternoon -- suppressing on
 * it would retire an address over something that fixes itself. So only
 * `Permanent` suppresses; the other two change nothing about eligibility.
 *
 * `email.complained` is a member pressing "this is spam". That is as final as
 * a signal gets and needs no sub-type: there is no version of it that means
 * "send me more".
 *
 * `email.suppressed` is the provider refusing to send at all, because the
 * address is already on ITS list. Resend: "occurs whenever the email is
 * suppressed by Resend."
 *
 * ❗ That event is the only signal there is once the two lists have diverged,
 * and it was missed in the first version of this file. The others are reports
 * of something that happened to a message; this one is a report that no message
 * was sent, so no bounce will ever follow it. Divergence is reachable rather
 * than theoretical: `notification_suppressions` cascades with the account and
 * Resend's list deliberately outlives one, so an address that bounced, was
 * deleted with its account, and registered again is on the provider's list and
 * absent from this one. Without this branch the worker would claim a slot, call
 * the provider, be answered 200, record a `sent` that never left Resend, and do
 * it again every morning for ever -- the exact failure the webhook exists to
 * prevent, arriving through the one door that was shut.
 *
 * `email.delivered`, `email.opened`, `email.clicked`, `email.sent` and
 * `email.delivery_delayed` suppress nobody. Returning [] rather than throwing
 * matters: Resend sends whatever event types are enabled on the endpoint, so an
 * unknown type must be a no-op rather than a 500 that makes the provider retry
 * it for hours.
 *
 * Deliberately NOT handled: `suppression.added` and `suppression.removed`.
 * They are a different event family, this endpoint does not subscribe to them,
 * and `suppression.removed` would be an UN-suppress -- which nothing here is
 * allowed to do, by the same reasoning that gives the table no delete path.
 */
export function suppressionsFromResendEvent(event: ResendEvent | null | undefined): Suppression[] {
  const type = typeof event?.type === "string" ? event.type : "";
  const data = event?.data ?? null;

  if (type === "email.complained") {
    return recipients(data).map((email) => ({
      email,
      reason: "complaint" as SuppressionReason,
      detail: "email.complained",
    }));
  }

  if (type === "email.suppressed") {
    return recipients(data).map((email) => ({
      email,
      reason: "provider_suppressed" as SuppressionReason,
      detail: "email.suppressed",
    }));
  }

  if (type === "email.bounced") {
    const bounceType = String(data?.bounce?.type ?? "").toLowerCase();
    if (bounceType !== "permanent") return [];
    const subType = String(data?.bounce?.subType ?? "").slice(0, 40);
    return recipients(data).map((email) => ({
      email,
      reason: "hard_bounce" as SuppressionReason,
      detail: subType ? `permanent/${subType}` : "permanent",
    }));
  }

  return [];
}

// ---------------------------------------------------------------------------
// Proving the webhook came from Resend
// ---------------------------------------------------------------------------

/**
 * Resend signs webhooks with Svix, and the scheme has three parts that all
 * have to be checked.
 *
 *   The signature is over `${id}.${timestamp}.${rawBody}` -- the RAW body, so
 *   the caller must verify BEFORE parsing and must never re-serialise. A single
 *   reordered key makes a genuine request look forged.
 *
 *   The header carries a space-separated list of `v<n>,<base64>` pairs, because
 *   a secret being rotated means two valid signatures for a while. Any `v1`
 *   entry matching is a pass.
 *
 *   The timestamp is inside the signed content, so an attacker cannot change it
 *   -- but a signature stays valid for ever without a freshness check, which
 *   makes a captured request replayable. Five minutes is Svix's own tolerance.
 *
 * Returns a reason on failure for the log. The reason is never returned to the
 * caller: an endpoint that explains why a forgery failed is a tool for making
 * a better one.
 */
export type SignatureCheck = { ok: boolean; reason?: string };

const TOLERANCE_SECONDS = 5 * 60;

/*
 * Backed by an explicit `ArrayBuffer` rather than `new Uint8Array(n)`, which
 * TypeScript types as `Uint8Array<ArrayBufferLike>` -- and `ArrayBufferLike`
 * admits a `SharedArrayBuffer`, which `crypto.subtle` will not accept. Deno
 * compiles either happily; this is what lets the module be type-checked here,
 * where the Edge runtime cannot be run at all.
 */
function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Length-independent, so a near-miss leaks no timing signal. */
function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifyResendSignature(input: {
  /** `whsec_<base64>`, or the bare base64. Empty means closed. */
  secret: string;
  id: string;
  timestamp: string;
  /** The `svix-signature` header, verbatim. */
  signature: string;
  /** The raw request body, exactly as received. */
  payload: string;
  /** Injected so the freshness window is testable. */
  nowSeconds: number;
}): Promise<SignatureCheck> {
  const { secret, id, timestamp, signature, payload, nowSeconds } = input;

  // Unset means closed: with no secret configured nothing verifies, a genuine
  // delivery included. The safe direction for a gate.
  if (!secret) return { ok: false, reason: "no_secret" };
  if (!id || !timestamp || !signature) return { ok: false, reason: "missing_headers" };

  const sent = Number(timestamp);
  if (!Number.isFinite(sent)) return { ok: false, reason: "bad_timestamp" };
  if (Math.abs(nowSeconds - sent) > TOLERANCE_SECONDS) return { ok: false, reason: "stale" };

  let keyBytes: Uint8Array<ArrayBuffer>;
  try {
    keyBytes = base64ToBytes(secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret);
    if (keyBytes.length === 0) return { ok: false, reason: "bad_secret" };
  } catch {
    return { ok: false, reason: "bad_secret" };
  }

  let expected: string;
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      keyBytes,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const signed = new TextEncoder().encode(`${id}.${timestamp}.${payload}`);
    const mac = await crypto.subtle.sign("HMAC", key, signed);
    expected = bytesToBase64(new Uint8Array(mac));
  } catch {
    return { ok: false, reason: "hmac_failed" };
  }

  // A rotating secret means two valid signatures for a while, so every v1
  // entry is tried and any match is a pass.
  for (const part of signature.split(" ")) {
    const [version, value] = part.split(",");
    if (version !== "v1" || !value) continue;
    if (constantTimeEquals(value, expected)) return { ok: true };
  }

  return { ok: false, reason: "no_match" };
}
