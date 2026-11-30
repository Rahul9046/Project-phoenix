import assert from "node:assert/strict";
import { test } from "node:test";

import {
  decideDigest,
  defaultOptInFrom,
  digestEnabledFrom,
  digestLocale,
  mayRetry,
  pacingDelayMs,
  remainingBudget,
  shouldAbortBatch,
} from "./digest.ts";

/**
 * Every decision the activity digest makes.
 *
 *   npm test
 *
 * These are pure functions for the same reason `sales.ts` is: there is no Deno
 * on this machine and no Docker, so neither the Edge Function nor the SQL can
 * be executed before production sees them. What these establish is the
 * *decision* -- who is emailed, how often, and when the worker must stop. They
 * do not establish that production sends anything; only a deployment and an
 * enabled switch do that.
 *
 * The costs being guarded against, in order:
 *
 *   emailing somebody who did not ask -- the worst outcome is not annoyance, it
 *   is a product trusted with a divorce that has started sending unsolicited
 *   mail about who fancies whom;
 *
 *   repeating unchanged news every morning, which is indistinguishable from
 *   spam within three days, and the member who leaves because of it is exactly
 *   the member this feature existed to bring back;
 *
 *   spending the Resend allowance that sign-in email depends on.
 */

// ---------------------------------------------------------------------------
// Default closed, from several directions
// ---------------------------------------------------------------------------

test("an unset switch means no email", () => {
  assert.equal(digestEnabledFrom(undefined), false);
  assert.equal(digestEnabledFrom(null), false);
  assert.equal(digestEnabledFrom(""), false);
});

test("only the exact string true enables sending", () => {
  assert.equal(digestEnabledFrom("true"), true);
  for (const value of ["1", "yes", "YES", "TRUE", "True", " true", "true ", "truthy", "on"]) {
    assert.equal(digestEnabledFrom(value), false, `${value} must not enable sending`);
  }
});

test("the consent default is parsed the same way and defaults to closed", () => {
  assert.equal(defaultOptInFrom(undefined), false);
  assert.equal(defaultOptInFrom("false"), false);
  assert.equal(defaultOptInFrom("1"), false);
  assert.equal(defaultOptInFrom("true"), true);
});

// ---------------------------------------------------------------------------
// No activity produces no email
// ---------------------------------------------------------------------------

const never = { interests: null, matches: null, unread: null };

test("three zeroes is not a digest", () => {
  const d = decideDigest({ interests: 0, matches: 0, unread: 0 }, never);
  assert.equal(d.send, false);
  assert.equal(d.reason, "no-activity");
});

test("a negative count is treated as nothing, not as news", () => {
  const d = decideDigest({ interests: -1, matches: 0, unread: 0 }, never);
  assert.equal(d.send, false);
  assert.equal(d.reason, "no-activity");
});

// ---------------------------------------------------------------------------
// Each signal on its own
// ---------------------------------------------------------------------------

test("a first positive interest is sent", () => {
  const d = decideDigest({ interests: 1, matches: 0, unread: 0 }, never);
  assert.equal(d.send, true);
  assert.equal(d.reason, "new-activity");
});

test("a first mutual match is sent", () => {
  assert.equal(decideDigest({ interests: 0, matches: 1, unread: 0 }, never).send, true);
});

test("a first unread conversation is sent", () => {
  assert.equal(decideDigest({ interests: 0, matches: 0, unread: 1 }, never).send, true);
});

test("several kinds at once are one decision, not three", () => {
  // The consolidation requirement: there is one digest, so one decision.
  const d = decideDigest({ interests: 4, matches: 2, unread: 3 }, never);
  assert.equal(d.send, true);
  assert.equal(d.reason, "new-activity");
});

// ---------------------------------------------------------------------------
// Unchanged activity is not reported twice
// ---------------------------------------------------------------------------

test("the same counts a second time are not sent again", () => {
  const d = decideDigest(
    { interests: 3, matches: 1, unread: 0 },
    { interests: 3, matches: 1, unread: 0 },
  );
  assert.equal(d.send, false);
  assert.equal(d.reason, "nothing-new");
});

test("outstanding activity nobody has acted on is not re-sent day after day", () => {
  // The 183 unanswered interests must be announced once, not every morning.
  const state = { interests: 183, matches: 0, unread: 0 };
  assert.equal(decideDigest(state, { interests: 183, matches: 0, unread: 0 }).send, false);
});

test("one more interest is news", () => {
  const d = decideDigest(
    { interests: 4, matches: 1, unread: 0 },
    { interests: 3, matches: 1, unread: 0 },
  );
  assert.equal(d.send, true);
});

test("a rise in any single signal is enough, even when the others fall", () => {
  const d = decideDigest(
    { interests: 1, matches: 5, unread: 0 },
    { interests: 9, matches: 4, unread: 9 },
  );
  assert.equal(d.send, true);
});

test("❗ a count that FALLS is not news", () => {
  /*
   * The trap a naive implementation falls into. Fingerprinting the counts and
   * sending when they "changed" catches 3 -> 2 -- the number going down because
   * somebody deleted their account or withdrew their interest -- and emails the
   * member about LESS than they already ignored.
   */
  const d = decideDigest(
    { interests: 2, matches: 0, unread: 0 },
    { interests: 3, matches: 0, unread: 0 },
  );
  assert.equal(d.send, false);
  assert.equal(d.reason, "nothing-new");
});

test("a member whose activity dropped to zero gets nothing at all", () => {
  const d = decideDigest(
    { interests: 0, matches: 0, unread: 0 },
    { interests: 5, matches: 2, unread: 1 },
  );
  assert.equal(d.send, false);
  assert.equal(d.reason, "no-activity");
});

test("never having been told is not the same as having been told zero", () => {
  // A first-ever count of 1 must be news; a first-ever count of 0 must not.
  assert.equal(decideDigest({ interests: 1, matches: 0, unread: 0 }, never).send, true);
  assert.equal(decideDigest({ interests: 0, matches: 0, unread: 0 }, never).send, false);
});

test("a partially recorded history still works", () => {
  // Old rows may carry nulls for a signal that did not exist when they were
  // written. A null must read as "never told", not as zero-and-therefore-news
  // for a count that is also zero.
  const d = decideDigest({ interests: 2, matches: 0, unread: 0 }, {
    interests: 2,
    matches: null,
    unread: null,
  });
  assert.equal(d.send, false, "a null on a signal that is zero is not an increase");
});

// ---------------------------------------------------------------------------
// The budget, and the thing it is protecting
// ---------------------------------------------------------------------------

const caps = {
  dailyCap: 60,
  monthlyCap: 1200,
  authReserveDaily: 40,
  providerDailyLimit: 100,
  providerMonthlyLimit: 3000,
};
const fresh = { digestsToday: 0, digestsThisMonth: 0, authToday: 0 };

test("a fresh day allows the daily cap", () => {
  assert.equal(remainingBudget(caps, fresh), 60);
});

test("the daily cap is the binding one at this scale, not the monthly", () => {
  // 95 members against a 3,000/month allowance uses a thirtieth of the month
  // and would blow a 100/day limit in one morning.
  assert.equal(remainingBudget(caps, { ...fresh, digestsThisMonth: 100 }), 60);
});

test("digests already sent today come off the budget", () => {
  assert.equal(remainingBudget(caps, { ...fresh, digestsToday: 50 }), 10);
});

test("❗ authentication's reserve is never spent on digests", () => {
  /*
   * The measured case. Authentication's busiest day in this product's history
   * was 59 and its busiest recent day 15. With a 100/day provider limit and 40
   * reserved, a day on which auth has already sent 45 leaves 15 -- not 60.
   */
  assert.equal(remainingBudget(caps, { ...fresh, authToday: 45 }), 15);
});

test("a provider limit already consumed by authentication yields nothing", () => {
  assert.equal(remainingBudget(caps, { ...fresh, authToday: 60 }), 0);
});

test("a blown cap is zero, never a negative budget", () => {
  assert.equal(remainingBudget(caps, { digestsToday: 500, digestsThisMonth: 9000, authToday: 500 }), 0);
});

test("the monthly cap binds once it is reached", () => {
  assert.equal(remainingBudget(caps, { ...fresh, digestsThisMonth: 1195 }), 5);
});

test("a tiny provider allowance overrides our own generous caps", () => {
  const tiny = { ...caps, providerDailyLimit: 10, authReserveDaily: 5 };
  assert.equal(remainingBudget(tiny, fresh), 5);
});

// ---------------------------------------------------------------------------
// Retries, pacing and when to stop
// ---------------------------------------------------------------------------

test("retries are bounded", () => {
  assert.equal(mayRetry(0, 2), true);
  assert.equal(mayRetry(1, 2), true);
  assert.equal(mayRetry(2, 2), false);
  assert.equal(mayRetry(99, 2), false);
});

test("a nonsense retry limit still allows exactly one attempt", () => {
  assert.equal(mayRetry(0, 0), true);
  assert.equal(mayRetry(1, 0), false);
  assert.equal(mayRetry(0, -5), true);
  assert.equal(mayRetry(1, -5), false);
});

test("pacing matches the provider's documented rate", () => {
  assert.equal(pacingDelayMs(2), 500);
  assert.equal(pacingDelayMs(1), 1000);
  assert.equal(pacingDelayMs(10), 100);
});

test("a nonsense rate never becomes no delay at all", () => {
  assert.equal(pacingDelayMs(0), 1000);
  assert.equal(pacingDelayMs(-1), 1000);
  assert.equal(pacingDelayMs(Number.NaN), 1000);
  assert.equal(pacingDelayMs(Number.POSITIVE_INFINITY), 1000);
});

test("rate limiting and provider faults stop the batch", () => {
  assert.equal(shouldAbortBatch(429), true);
  assert.equal(shouldAbortBatch(500), true);
  assert.equal(shouldAbortBatch(503), true);
});

test("one member's own bad address does not stop the batch", () => {
  assert.equal(shouldAbortBatch(422), false);
  assert.equal(shouldAbortBatch(400), false);
  assert.equal(shouldAbortBatch(404), false);
  assert.equal(shouldAbortBatch(200), false);
  // A transport failure that never reached the provider says nothing about the
  // account, so it must not stop ninety-four other people's email.
  assert.equal(shouldAbortBatch(0), false);
});

// ---------------------------------------------------------------------------
// Language
// ---------------------------------------------------------------------------

test("each supported locale is kept", () => {
  for (const locale of ["en", "hi", "bn", "mr", "te", "ta"]) {
    assert.equal(digestLocale(locale), locale);
  }
});

test("anything unrecognised falls back to English rather than throwing", () => {
  for (const value of [null, undefined, "", "fr", "en-IN", "HI", "zz"]) {
    assert.equal(digestLocale(value), "en", `${String(value)} must fall back to English`);
  }
});
