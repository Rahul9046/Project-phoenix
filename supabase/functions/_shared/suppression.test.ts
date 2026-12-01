import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";

import {
  looksLikeEmail,
  mayEmail,
  normaliseEmail,
  recipientFailureReason,
  suppressionsFromResendEvent,
  verifyResendSignature,
} from "./suppression.ts";

/**
 * Who may be emailed, and who said they must not be.
 *
 *   npm test
 *
 * Every function here is pure or takes its clock as an argument, so all of it
 * runs under Node with no Deno, no database and no provider. That is the point:
 * the Edge Function cannot be executed on this machine, so the rules it applies
 * live where they can be asked directly.
 *
 * The expensive mistake this file is mostly about is OVER-suppression. A missed
 * suppression wastes one provider request a day. An over-eager one silences a
 * member who wanted the email, for ever, invisibly -- nothing in the product
 * shows a member that they are on the list.
 */

// ---------------------------------------------------------------------------
// Normalisation
// ---------------------------------------------------------------------------

test("case and surrounding space are folded", () => {
  assert.equal(normaliseEmail("  Rahul@Eraya.APP "), "rahul@eraya.app");
  assert.equal(normaliseEmail(null), "");
  assert.equal(normaliseEmail(undefined), "");
});

test("❗ dots and plus addressing are NOT folded", () => {
  /*
   * Those are one provider's conventions, not SMTP's. Folding them would make
   * `a.b@example.com` and `ab@example.com` the same address at a provider where
   * they are two different people -- suppressing a stranger because somebody
   * whose address resembled theirs bounced.
   */
  assert.notEqual(normaliseEmail("a.b@example.com"), normaliseEmail("ab@example.com"));
  assert.notEqual(normaliseEmail("a+tag@example.com"), normaliseEmail("a@example.com"));
});

test("the shape floor rejects what is not an address at all", () => {
  assert.equal(looksLikeEmail("someone@example.com"), true);
  assert.equal(looksLikeEmail("someone@example.co.in"), true);
  assert.equal(looksLikeEmail("not-an-address"), false);
  assert.equal(looksLikeEmail("no@tld"), false);
  assert.equal(looksLikeEmail("two@@example.com"), false);
  assert.equal(looksLikeEmail("has space@example.com"), false);
  assert.equal(looksLikeEmail(""), false);
  assert.equal(looksLikeEmail(`${"a".repeat(400)}@example.com`), false);
});

// ---------------------------------------------------------------------------
// Confirmation
// ---------------------------------------------------------------------------

test("an unconfirmed address may not be emailed", () => {
  assert.equal(mayEmail({ email: "a@example.com", confirmed: true }), true);
  assert.equal(mayEmail({ email: "a@example.com", confirmed: false }), false);
  assert.equal(mayEmail(null), false);
  assert.equal(mayEmail(undefined), false);
});

test("confirmed is required to be exactly true, not merely truthy", () => {
  // The flag comes from `Boolean(user.email_confirmed_at)` today, but the
  // column is a timestamp -- and a timestamp read straight through would be a
  // truthy string. A string is not proof.
  assert.equal(mayEmail({ email: "a@example.com", confirmed: "2026-11-30" } as never), false);
});

test("a confirmed flag cannot rescue a malformed address", () => {
  assert.equal(mayEmail({ email: "not-an-address", confirmed: true }), false);
  assert.equal(mayEmail({ email: "", confirmed: true }), false);
});

// ---------------------------------------------------------------------------
// Classifying a send failure
// ---------------------------------------------------------------------------

test("a recipient-level 4xx names a reason", () => {
  assert.equal(
    recipientFailureReason(422, "invalid_to_address", "The to address is invalid"),
    "invalid_address",
  );
  assert.equal(recipientFailureReason(400, null, "Mailbox does not exist"), "hard_bounce");
  assert.equal(recipientFailureReason(400, null, "550 user unknown"), "hard_bounce");
  assert.equal(
    recipientFailureReason(403, null, "This address is on your suppression list"),
    "provider_suppressed",
  );
});

test("matching is case-insensitive and looks at both fields", () => {
  assert.equal(recipientFailureReason(422, "INVALID_TO_ADDRESS", null), "invalid_address");
  assert.equal(recipientFailureReason(422, null, "Mailbox Unavailable"), "hard_bounce");
});

test("❗ a permanent failure that does not name the recipient suppresses nobody", () => {
  /*
   * The whole reason the rule is an allowlist. Every one of these is permanent,
   * every one fails for EVERY recipient, and reading any of them as a bounce
   * would retire the entire list on one configuration mistake.
   */
  assert.equal(recipientFailureReason(422, "validation_error", "domain is not verified"), null);
  assert.equal(recipientFailureReason(422, "invalid_from_address", "bad from"), null);
  assert.equal(recipientFailureReason(401, "restricted_api_key", "not allowed"), null);
  assert.equal(recipientFailureReason(404, "not_found", "no such endpoint"), null);
  assert.equal(recipientFailureReason(422, "missing_required_field", "subject"), null);
  assert.equal(recipientFailureReason(422, null, null), null);
});

test("transient statuses never suppress", () => {
  for (const status of [0, 429, 500, 502, 503, 504]) {
    assert.equal(
      recipientFailureReason(status, "invalid_to_address", "Mailbox does not exist"),
      null,
      `status ${status} must not suppress even when the body looks recipient-level`,
    );
  }
});

test("a success is not a failure", () => {
  assert.equal(recipientFailureReason(200, null, null), null);
  assert.equal(recipientFailureReason(202, null, "mailbox does not exist"), null);
  assert.equal(recipientFailureReason(Number.NaN, null, "mailbox does not exist"), null);
});

// ---------------------------------------------------------------------------
// Reading a webhook event
// ---------------------------------------------------------------------------

const bounced = (type: string, to: string[] = ["gone@example.com"]) => ({
  type: "email.bounced",
  data: { email_id: "re_1", to, bounce: { type, subType: "General" } },
});

test("a permanent bounce suppresses", () => {
  const out = suppressionsFromResendEvent(bounced("Permanent"));
  assert.equal(out.length, 1);
  assert.equal(out[0].email, "gone@example.com");
  assert.equal(out[0].reason, "hard_bounce");
  assert.equal(out[0].detail, "permanent/General");
});

test("❗ a transient bounce suppresses nobody", () => {
  // A full mailbox, or a server having a bad afternoon. Retiring an address
  // over something that fixes itself is the mistake.
  assert.deepEqual(suppressionsFromResendEvent(bounced("Transient")), []);
  assert.deepEqual(suppressionsFromResendEvent(bounced("Undetermined")), []);
  assert.deepEqual(suppressionsFromResendEvent(bounced("")), []);
});

test("the bounce type is read case-insensitively", () => {
  assert.equal(suppressionsFromResendEvent(bounced("permanent")).length, 1);
  assert.equal(suppressionsFromResendEvent(bounced("PERMANENT")).length, 1);
});

test("a complaint suppresses, and needs no sub-type", () => {
  const out = suppressionsFromResendEvent({
    type: "email.complained",
    data: { to: ["cross@example.com"] },
  });
  assert.equal(out.length, 1);
  assert.equal(out[0].reason, "complaint");
  assert.equal(out[0].detail, "email.complained");
});

test("❗ a provider suppression is recorded, because no bounce will follow it", () => {
  // The endpoint subscribes to this and the first version of the code dropped
  // it. It is the only signal available once Resend's list and this one have
  // diverged: the send never happens, so there is no bounce to learn from.
  const out = suppressionsFromResendEvent({
    type: "email.suppressed",
    data: { to: ["gone@example.com"], email_id: "x" },
  });
  assert.equal(out.length, 1);
  assert.equal(out[0].email, "gone@example.com");
  assert.equal(out[0].reason, "provider_suppressed");
  assert.equal(out[0].detail, "email.suppressed");
});

test("a provider suppression needs no bounce block, and ignores one if sent", () => {
  // Unlike email.bounced it carries no bounce.type, so a reader that demanded
  // one would silently drop every event of this kind.
  assert.equal(
    suppressionsFromResendEvent({ type: "email.suppressed", data: { to: ["a@example.com"] } })
      .length,
    1,
  );
  assert.equal(
    suppressionsFromResendEvent({
      type: "email.suppressed",
      data: { to: ["a@example.com"], bounce: { type: "Transient" } },
    }).length,
    1,
  );
});

test("a provider suppression normalises and de-duplicates its recipients", () => {
  const out = suppressionsFromResendEvent({
    type: "email.suppressed",
    data: { to: [" GONE@Example.com ", "gone@example.com", "not-an-address", 7] },
  });
  assert.deepEqual(out.map((s) => s.email), ["gone@example.com"]);
});

test("❗ suppression.added and suppression.removed are NOT acted on", () => {
  // A different event family this endpoint does not subscribe to -- and
  // `removed` would be an un-suppress, which nothing here may do.
  for (const type of ["suppression.added", "suppression.removed"]) {
    assert.deepEqual(
      suppressionsFromResendEvent({ type, data: { to: ["a@example.com"] } }),
      [],
      type,
    );
  }
});

test("events that are not failures suppress nobody", () => {
  for (const type of [
    "email.sent",
    "email.delivered",
    "email.opened",
    "email.clicked",
    "email.delivery_delayed",
    "contact.created",
    "",
  ]) {
    assert.deepEqual(
      suppressionsFromResendEvent({ type, data: { to: ["a@example.com"] } }),
      [],
      type,
    );
  }
});

test("a malformed event is a no-op rather than a throw", () => {
  // Resend sends whatever event types are enabled on the endpoint, so an
  // unknown shape must not become a 500 it then retries for hours.
  assert.deepEqual(suppressionsFromResendEvent(null), []);
  assert.deepEqual(suppressionsFromResendEvent(undefined), []);
  assert.deepEqual(suppressionsFromResendEvent({}), []);
  assert.deepEqual(suppressionsFromResendEvent({ type: "email.bounced" }), []);
  assert.deepEqual(
    suppressionsFromResendEvent({ type: "email.bounced", data: { bounce: { type: "Permanent" } } }),
    [],
    "permanent but with no recipient suppresses nobody",
  );
});

test("recipients are normalised, de-duplicated and shape-checked", () => {
  const out = suppressionsFromResendEvent({
    type: "email.complained",
    data: { to: ["A@Example.com", "a@example.com", "junk", 42, null] },
  });
  assert.deepEqual(out.map((s) => s.email), ["a@example.com"]);
});

test("every recipient of a multi-address bounce is suppressed", () => {
  const out = suppressionsFromResendEvent(bounced("Permanent", ["a@x.com", "b@y.com"]));
  assert.deepEqual(out.map((s) => s.email), ["a@x.com", "b@y.com"]);
});

// ---------------------------------------------------------------------------
// Proving the webhook came from Resend
// ---------------------------------------------------------------------------

const SECRET_BYTES = Buffer.from("a-thirty-two-byte-webhook-secret!");
const SECRET = `whsec_${SECRET_BYTES.toString("base64")}`;
const NOW = 1_764_547_200; // a fixed instant; nothing here reads a real clock

/** What Svix would send. Built with Node's own HMAC, not the code under test. */
function sign(id: string, timestamp: number, payload: string, secret = SECRET_BYTES): string {
  const mac = createHmac("sha256", secret)
    .update(`${id}.${timestamp}.${payload}`)
    .digest("base64");
  return `v1,${mac}`;
}

const BODY = JSON.stringify(bounced("Permanent"));

test("a correctly signed request verifies", async () => {
  const result = await verifyResendSignature({
    secret: SECRET,
    id: "msg_1",
    timestamp: String(NOW),
    signature: sign("msg_1", NOW, BODY),
    payload: BODY,
    nowSeconds: NOW,
  });
  assert.equal(result.ok, true);
});

test("the bare base64 secret works as well as the whsec_ form", async () => {
  const result = await verifyResendSignature({
    secret: SECRET_BYTES.toString("base64"),
    id: "msg_1",
    timestamp: String(NOW),
    signature: sign("msg_1", NOW, BODY),
    payload: BODY,
    nowSeconds: NOW,
  });
  assert.equal(result.ok, true);
});

test("❗ a single changed byte of the body fails", async () => {
  /*
   * Which is why the function verifies the RAW body and the caller must not
   * parse first. Re-serialising JSON can reorder keys, and a reordered key is
   * indistinguishable here from a forgery.
   */
  const result = await verifyResendSignature({
    secret: SECRET,
    id: "msg_1",
    timestamp: String(NOW),
    signature: sign("msg_1", NOW, BODY),
    payload: BODY.replace("General", "Generax"),
    nowSeconds: NOW,
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "no_match");
});

test("a signature for a different message id fails", async () => {
  const result = await verifyResendSignature({
    secret: SECRET,
    id: "msg_2",
    timestamp: String(NOW),
    signature: sign("msg_1", NOW, BODY),
    payload: BODY,
    nowSeconds: NOW,
  });
  assert.equal(result.ok, false);
});

test("the wrong secret fails", async () => {
  const other = Buffer.from("a-completely-different-32-byte-k!");
  const result = await verifyResendSignature({
    secret: SECRET,
    id: "msg_1",
    timestamp: String(NOW),
    signature: sign("msg_1", NOW, BODY, other),
    payload: BODY,
    nowSeconds: NOW,
  });
  assert.equal(result.ok, false);
});

test("❗ no secret configured means nothing verifies, a genuine delivery included", async () => {
  const result = await verifyResendSignature({
    secret: "",
    id: "msg_1",
    timestamp: String(NOW),
    signature: sign("msg_1", NOW, BODY),
    payload: BODY,
    nowSeconds: NOW,
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "no_secret");
});

test("missing headers fail before any hashing", async () => {
  for (const missing of ["id", "timestamp", "signature"] as const) {
    const input = {
      secret: SECRET,
      id: "msg_1",
      timestamp: String(NOW),
      signature: sign("msg_1", NOW, BODY),
      payload: BODY,
      nowSeconds: NOW,
    };
    input[missing] = "" as never;
    const result = await verifyResendSignature(input);
    assert.equal(result.ok, false, missing);
    assert.equal(result.reason, "missing_headers", missing);
  }
});

test("❗ a captured request cannot be replayed tomorrow", async () => {
  // The timestamp is inside the signed content so it cannot be edited; without
  // a freshness window the signature would stay valid for ever.
  const signature = sign("msg_1", NOW, BODY);
  const fresh = await verifyResendSignature({
    secret: SECRET,
    id: "msg_1",
    timestamp: String(NOW),
    signature,
    payload: BODY,
    nowSeconds: NOW + 4 * 60,
  });
  assert.equal(fresh.ok, true, "four minutes is inside the window");

  const stale = await verifyResendSignature({
    secret: SECRET,
    id: "msg_1",
    timestamp: String(NOW),
    signature,
    payload: BODY,
    nowSeconds: NOW + 6 * 60,
  });
  assert.equal(stale.ok, false);
  assert.equal(stale.reason, "stale");
});

test("a timestamp from the future is refused too", async () => {
  const result = await verifyResendSignature({
    secret: SECRET,
    id: "msg_1",
    timestamp: String(NOW + 10 * 60),
    signature: sign("msg_1", NOW + 10 * 60, BODY),
    payload: BODY,
    nowSeconds: NOW,
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "stale");
});

test("a non-numeric timestamp is refused", async () => {
  const result = await verifyResendSignature({
    secret: SECRET,
    id: "msg_1",
    timestamp: "yesterday",
    signature: sign("msg_1", NOW, BODY),
    payload: BODY,
    nowSeconds: NOW,
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "bad_timestamp");
});

test("a rotating secret means more than one signature, and any valid one passes", async () => {
  const old = Buffer.from("the-previous-32-byte-webhook-key!");
  const header = `${sign("msg_1", NOW, BODY, old)} ${sign("msg_1", NOW, BODY)}`;
  const result = await verifyResendSignature({
    secret: SECRET,
    id: "msg_1",
    timestamp: String(NOW),
    signature: header,
    payload: BODY,
    nowSeconds: NOW,
  });
  assert.equal(result.ok, true);
});

test("an unknown signature version is ignored rather than trusted", async () => {
  const mac = sign("msg_1", NOW, BODY).split(",")[1];
  const result = await verifyResendSignature({
    secret: SECRET,
    id: "msg_1",
    timestamp: String(NOW),
    signature: `v2,${mac}`,
    payload: BODY,
    nowSeconds: NOW,
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "no_match");
});

test("a malformed signature header fails without throwing", async () => {
  for (const signature of ["garbage", "v1,", "v1", ",,,", "v1,!!!not-base64!!!"]) {
    const result = await verifyResendSignature({
      secret: SECRET,
      id: "msg_1",
      timestamp: String(NOW),
      signature,
      payload: BODY,
      nowSeconds: NOW,
    });
    assert.equal(result.ok, false, signature);
  }
});

test("an empty secret after the prefix is refused", async () => {
  const result = await verifyResendSignature({
    secret: "whsec_",
    id: "msg_1",
    timestamp: String(NOW),
    signature: sign("msg_1", NOW, BODY),
    payload: BODY,
    nowSeconds: NOW,
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "bad_secret");
});
