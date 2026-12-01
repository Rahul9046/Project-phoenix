import assert from "node:assert/strict";
import { test } from "node:test";

import {
  type DigestCandidate,
  type DigestPorts,
  type ResolvedAddress,
  type SendResult,
  runDigest,
} from "./digest-run.ts";
import type { SuppressionReason } from "./suppression.ts";

/**
 * One digest run, against a fake database and a fake Resend.
 *
 *   npm test
 *
 * Nothing here touches a network or a database. Every outside edge of the
 * worker is a port, so the sequence can be driven directly -- which matters
 * because the sequence is where the expensive mistakes are: sending twice,
 * sending after a provider has started refusing, spending the allowance
 * sign-in email depends on.
 *
 * ❗ The mailbox is a list in memory. No test in this file can send an email to
 * anybody, which is deliberate: the real recipients are 95 real people in the
 * middle of a divorce, and a test suite that could reach them would be a worse
 * problem than no test suite.
 */

// ---------------------------------------------------------------------------
// The harness
// ---------------------------------------------------------------------------

const ON = { activity_digest_enabled: "true" };

type Harness = {
  ports: DigestPorts;
  mailbox: { to: string; subject: string; idempotencyKey: string; oneClickUrl: string }[];
  claims: string[];
  finishes: { id: number; status: string; counts?: unknown; reason?: string | null }[];
  waits: number[];
  ceilings: (number | undefined)[];
  /** Addresses the run asked about, and the ones it added to the list. */
  asked: string[];
  suppressions: { email: string; reason: SuppressionReason; detail: string; profileId: string }[];
};

function harness(options: {
  settings?: Record<string, string | null>;
  candidates?: DigestCandidate[];
  usage?: { today: number; thisMonth: number; todayDigests?: number };
  authToday?: number;
  /** Return null to simulate another worker already holding today's slot. */
  claim?: (profileId: string, attempt: number, dayCeiling?: number) => number | null;
  /**
   * What the identity system reports. Defaults to a CONFIRMED address, which
   * is what every account in production has -- a test about the confirmation
   * gate says otherwise explicitly.
   */
  address?: (profileId: string) => ResolvedAddress | null;
  suppressed?: (email: string) => boolean;
  send?: (to: string, attempt: number) => SendResult;
}): Harness {
  const mailbox: Harness["mailbox"] = [];
  const claims: string[] = [];
  const finishes: Harness["finishes"] = [];
  const waits: number[] = [];
  const ceilings: number[] = [];
  const asked: string[] = [];
  const suppressions: Harness["suppressions"] = [];
  let claimCount = 0;
  let sendCount = 0;
  let nextId = 1;

  const ports: DigestPorts = {
    settings: async () => ({ ...ON, ...(options.settings ?? {}) }),
    usage: async () => options.usage ?? { today: 0, thisMonth: 0 },
    authEmailsToday: async () => options.authToday ?? 0,
    candidates: async () => options.candidates ?? [],
    claim: async (profileId, dayCeiling) => {
      claims.push(profileId);
      ceilings.push(dayCeiling);
      const result = options.claim
        ? options.claim(profileId, claimCount++, dayCeiling)
        : nextId++;
      return result;
    },
    address: async (profileId) =>
      options.address
        ? options.address(profileId)
        : { email: `${profileId}@example.invalid`, confirmed: true },
    suppressed: async (email) => {
      asked.push(email);
      return options.suppressed ? options.suppressed(email) : false;
    },
    suppress: async (input) => {
      suppressions.push(input);
    },
    send: async ({ to, subject, idempotencyKey, oneClickUrl }) => {
      const result = options.send ? options.send(to, sendCount++) : { status: 200, providerId: "re_1" };
      if (result.status >= 200 && result.status < 300) {
        mailbox.push({ to, subject, idempotencyKey, oneClickUrl });
      }
      return result;
    },
    finish: async (input) => {
      finishes.push({
        id: input.id,
        status: input.status,
        counts: input.counts,
        reason: input.reason ?? null,
      });
    },
    wait: async (ms) => {
      waits.push(ms);
    },
    log: () => {},
  };

  return { ports, mailbox, claims, finishes, waits, ceilings, asked, suppressions };
}

let seq = 0;
/**
 * A candidate as `activity_digest_candidates` returns one.
 *
 * The fresh counts default to the totals, which is what the SQL returns for a
 * member who has never had a digest -- the watermark is null, so everything
 * waiting arrived after it. A test about the dedupe overrides them.
 */
function candidate(overrides: Partial<DigestCandidate> = {}): DigestCandidate {
  seq += 1;
  const base = {
    interests: 0,
    matches: 0,
    unread: 0,
    ...overrides,
  };
  return {
    profile_id: `member-${seq}`,
    ui_locale: "en",
    unsubscribe_token: `tok-${seq}-${"0".repeat(32)}`,
    fresh_interests: base.interests,
    fresh_matches: base.matches,
    fresh_unread: base.unread,
    ...base,
    ...overrides,
  } as DigestCandidate;
}

const RUN = { siteUrl: "https://eraya.app", today: "2026-11-30", providerConfigured: true };

// ---------------------------------------------------------------------------
// The kill switch comes before everything
// ---------------------------------------------------------------------------

test("the switch off sends nothing and does not even look at candidates", async () => {
  let asked = false;
  const h = harness({
    settings: { activity_digest_enabled: "false" },
    candidates: [candidate({ interests: 5 })],
  });
  const ports: DigestPorts = {
    ...h.ports,
    candidates: async (n) => {
      asked = true;
      return h.ports.candidates(n);
    },
  };

  const summary = await runDigest(ports, RUN);

  assert.equal(summary.skipped, "disabled");
  assert.equal(summary.sent, 0);
  assert.equal(h.mailbox.length, 0);
  assert.equal(asked, false, "a disabled digest must not read who is eligible");
});

test("an absent switch is the same as off", async () => {
  const h = harness({
    settings: { activity_digest_enabled: null },
    candidates: [candidate({ interests: 5 })],
  });
  const summary = await runDigest(h.ports, RUN);
  assert.equal(summary.skipped, "disabled");
  assert.equal(h.mailbox.length, 0);
});

test("a real run with no provider key refuses before claiming anything", async () => {
  const h = harness({ candidates: [candidate({ interests: 2 })] });
  const summary = await runDigest(h.ports, { ...RUN, providerConfigured: false });
  assert.equal(summary.skipped, "no_provider_key");
  assert.equal(h.claims.length, 0, "nothing may be claimed when nothing can be sent");
  assert.equal(h.mailbox.length, 0);
});

// ---------------------------------------------------------------------------
// The three signals, and consolidation
// ---------------------------------------------------------------------------

test("a new positive interest produces one email", async () => {
  const h = harness({ candidates: [candidate({ interests: 1 })] });
  const summary = await runDigest(h.ports, RUN);
  assert.equal(summary.sent, 1);
  assert.equal(h.mailbox.length, 1);
});

test("a new mutual match produces one email", async () => {
  const h = harness({ candidates: [candidate({ matches: 1 })] });
  assert.equal((await runDigest(h.ports, RUN)).sent, 1);
});

test("an unread message produces one email", async () => {
  const h = harness({ candidates: [candidate({ unread: 1 })] });
  assert.equal((await runDigest(h.ports, RUN)).sent, 1);
});

test("❗ several activities become ONE email, not three", async () => {
  const h = harness({
    candidates: [candidate({ interests: 4, matches: 2, unread: 3 })],
  });
  const summary = await runDigest(h.ports, RUN);
  assert.equal(summary.sent, 1);
  assert.equal(h.mailbox.length, 1, "one digest per member, whatever is waiting");
});

test("no activity produces no email, and nothing is claimed for that member", async () => {
  const h = harness({ candidates: [candidate(), candidate(), candidate()] });
  const summary = await runDigest(h.ports, RUN);
  assert.equal(summary.sent, 0);
  assert.equal(summary.skippedNoActivity, 3);
  assert.equal(h.mailbox.length, 0);
  assert.equal(h.claims.length, 0, "a member with nothing waiting must not consume a slot");
});

// ---------------------------------------------------------------------------
// Not twice for the same news
// ---------------------------------------------------------------------------

test("activity already notified does not produce a second email", async () => {
  const h = harness({
    candidates: [
      candidate({ interests: 3, fresh_interests: 0, fresh_matches: 0, fresh_unread: 0 }),
    ],
  });
  const summary = await runDigest(h.ports, RUN);
  assert.equal(summary.sent, 0);
  assert.equal(summary.skippedNothingNew, 1);
  assert.equal(h.claims.length, 0);
});

test("❗ an unchanged total with a fresh arrival DOES produce one", async () => {
  /*
   * Three were reported; one withdrew; a fourth arrived. The total is three
   * again and somebody is waiting. The worker must send, and does so because
   * the SQL told it one of them is new.
   */
  const h = harness({
    candidates: [
      candidate({ interests: 3, fresh_interests: 1, fresh_matches: 0, fresh_unread: 0 }),
    ],
  });
  const summary = await runDigest(h.ports, RUN);
  assert.equal(summary.sent, 1);
  assert.equal(h.mailbox.length, 1);
});

test("the counts that were sent are recorded, so tomorrow can tell", async () => {
  const h = harness({ candidates: [candidate({ interests: 2, matches: 1, unread: 0 })] });
  await runDigest(h.ports, RUN);
  assert.equal(h.finishes.length, 1);
  assert.equal(h.finishes[0].status, "sent");
  assert.deepEqual(h.finishes[0].counts, { interests: 2, matches: 1, unread: 0 });
});

// ---------------------------------------------------------------------------
// Two workers at once
// ---------------------------------------------------------------------------

test("❗ a member already claimed by another worker is not emailed again", async () => {
  /*
   * The claim is an insert against a unique index on (profile, kind, day). The
   * loser of the race gets null and must send nothing -- which is what makes
   * "at most one per member per day" true across processes rather than only
   * within one.
   */
  const h = harness({
    candidates: [candidate({ interests: 1 }), candidate({ interests: 1 })],
    claim: (_id, attempt) => (attempt === 0 ? null : 7),
  });

  const summary = await runDigest(h.ports, RUN);

  assert.equal(summary.skippedNotClaimed, 1);
  assert.equal(summary.sent, 1);
  assert.equal(h.mailbox.length, 1);
});

test("two concurrent runs over the same member send exactly one email", async () => {
  const held = new Set<string>();
  const shared = {
    claim: (id: string) => {
      if (held.has(id)) return null;
      held.add(id);
      return held.size;
    },
  };
  const rows = [candidate({ interests: 1 })];
  const a = harness({ candidates: rows, claim: shared.claim });
  const b = harness({ candidates: rows, claim: shared.claim });

  const [first, second] = await Promise.all([
    runDigest(a.ports, RUN),
    runDigest(b.ports, RUN),
  ]);

  assert.equal(
    a.mailbox.length + b.mailbox.length,
    1,
    "exactly one of the two runs may send",
  );
  assert.equal(first.sent + second.sent, 1);
});

test("❗ the one-click endpoint is POST-only and separate from the human page", async () => {
  /*
   * RFC 8058's button calls `/api/unsubscribe`, which has no GET handler. The
   * footer link goes to `/unsubscribe`, which asks first. If both were the
   * same address, a mail client prefetching the footer link would unsubscribe
   * the member on their behalf.
   */
  const row = candidate({ interests: 1 });
  const h = harness({ candidates: [row] });
  await runDigest(h.ports, RUN);
  const sentMail = h.mailbox[0];
  assert.ok(sentMail.oneClickUrl.startsWith("https://eraya.app/api/unsubscribe?token="));
  assert.ok(sentMail.oneClickUrl.includes(encodeURIComponent(row.unsubscribe_token)));
});

test("the idempotency key is stable for a member and a day", async () => {
  const row = candidate({ interests: 1 });
  const h = harness({ candidates: [row] });
  await runDigest(h.ports, RUN);
  assert.equal(h.mailbox[0].idempotencyKey, `digest-${row.profile_id}-2026-11-30`);
});

// ---------------------------------------------------------------------------
// Addresses
// ---------------------------------------------------------------------------

test("a member with no address is recorded and skipped, not retried", async () => {
  const h = harness({
    candidates: [candidate({ interests: 1 })],
    address: () => null,
  });
  const summary = await runDigest(h.ports, RUN);
  assert.equal(summary.sent, 0);
  assert.equal(summary.skippedNoAddress, 1);
  assert.equal(h.mailbox.length, 0);
  assert.equal(h.finishes[0].status, "skipped");
  assert.equal(h.finishes[0].reason, "no_address");
});

test("an account deleted between the query and the send is skipped cleanly", async () => {
  /*
   * `activity_digest_candidates` is a snapshot. A member can delete their
   * account in the seconds afterwards, at which point the auth row is gone and
   * the address resolves to nothing. That must be an ordinary skip rather than
   * an error that stops the batch.
   */
  const gone = candidate({ interests: 2 });
  const present = candidate({ interests: 2 });
  const h = harness({
    candidates: [gone, present],
    address: (id) =>
      id === gone.profile_id ? null : { email: `${id}@example.invalid`, confirmed: true },
  });

  const summary = await runDigest(h.ports, RUN);

  assert.equal(summary.skippedNoAddress, 1);
  assert.equal(summary.sent, 1);
  assert.equal(h.mailbox[0].to, `${present.profile_id}@example.invalid`);
});

// ---------------------------------------------------------------------------
// Budgets
// ---------------------------------------------------------------------------

test("the daily cap stops the run", async () => {
  const rows = Array.from({ length: 10 }, () => candidate({ interests: 1 }));
  const h = harness({
    settings: { ...ON, activity_digest_daily_cap: "3" },
    candidates: rows,
  });
  const summary = await runDigest(h.ports, RUN);
  assert.equal(summary.sent, 3);
  assert.equal(summary.aborted, "budget");
  assert.equal(h.mailbox.length, 3);
});

test("❗ authentication's reserve is honoured, so sign-in email survives", async () => {
  const rows = Array.from({ length: 40 }, () => candidate({ interests: 1 }));
  const h = harness({
    settings: {
      ...ON,
      activity_digest_daily_cap: "60",
      activity_digest_auth_reserve_daily: "40",
      activity_digest_provider_daily_limit: "100",
    },
    // Authentication has already used 45 today, which was an ordinary day in
    // this product's history.
    authToday: 45,
    candidates: rows,
  });
  const summary = await runDigest(h.ports, RUN);
  assert.equal(summary.budget, 15);
  assert.equal(summary.sent, 15);
});

test("an exhausted budget claims nothing", async () => {
  const h = harness({
    settings: { ...ON, activity_digest_daily_cap: "5" },
    usage: { today: 5, thisMonth: 5 },
    candidates: [candidate({ interests: 1 })],
  });
  const summary = await runDigest(h.ports, RUN);
  assert.equal(summary.skipped, "budget_exhausted");
  assert.equal(h.claims.length, 0);
  assert.equal(h.mailbox.length, 0);
});

test("the monthly cap stops the run too", async () => {
  const rows = Array.from({ length: 10 }, () => candidate({ interests: 1 }));
  const h = harness({
    settings: { ...ON, activity_digest_monthly_cap: "1200" },
    usage: { today: 0, thisMonth: 1198 },
    candidates: rows,
  });
  const summary = await runDigest(h.ports, RUN);
  assert.equal(summary.sent, 2);
});

// ---------------------------------------------------------------------------
// The provider misbehaving
// ---------------------------------------------------------------------------

test("❗ a 429 stops the whole batch", async () => {
  const rows = Array.from({ length: 5 }, () => candidate({ interests: 1 }));
  const h = harness({ candidates: rows, send: () => ({ status: 429, reason: "rate_limited" }) });
  const summary = await runDigest(h.ports, RUN);
  assert.equal(summary.aborted, "rate_limited");
  assert.equal(summary.failed, 1, "one rejection, not five");
  assert.equal(h.mailbox.length, 0);
});

test("a 500 stops the whole batch", async () => {
  const rows = Array.from({ length: 5 }, () => candidate({ interests: 1 }));
  const h = harness({ candidates: rows, send: () => ({ status: 503, reason: "unavailable" }) });
  const summary = await runDigest(h.ports, RUN);
  assert.equal(summary.aborted, "provider_error");
  assert.equal(summary.failed, 1);
});

test("one rejected message does not stop the others, and is not retried", async () => {
  /*
   * A 422 is the provider saying this message is wrong -- a malformed address.
   * Two things must follow, and the first version of this code got the second
   * one wrong: the batch carries on, AND the message is not sent again, because
   * the answer would be identical and the request comes out of the allowance
   * sign-in email depends on.
   */
  const rows = [
    candidate({ interests: 1 }),
    candidate({ interests: 1 }),
    candidate({ interests: 1 }),
  ];
  const attemptsFor = new Map<string, number>();
  const h = harness({
    candidates: rows,
    send: (to) => {
      attemptsFor.set(to, (attemptsFor.get(to) ?? 0) + 1);
      return to.startsWith(rows[0].profile_id)
        ? { status: 422, reason: "invalid_address" }
        : { status: 200, providerId: "re_x" };
    },
  });

  const summary = await runDigest(h.ports, RUN);

  assert.equal(summary.failed, 1);
  assert.equal(summary.sent, 2);
  assert.equal(summary.aborted, null);
  assert.equal(
    attemptsFor.get(`${rows[0].profile_id}@example.invalid`),
    1,
    "a permanent rejection must not be retried",
  );
});

test("a transient failure is retried, within the bound", async () => {
  let attempts = 0;
  const h = harness({
    settings: { ...ON, activity_digest_max_attempts: "2" },
    candidates: [candidate({ interests: 1 })],
    send: () => {
      attempts++;
      return attempts === 1 ? { status: 0, reason: "fetch_failed" } : { status: 200, providerId: "re_y" };
    },
  });
  const summary = await runDigest(h.ports, RUN);
  assert.equal(attempts, 2);
  assert.equal(summary.sent, 1);
});

test("retries do not go on for ever", async () => {
  let attempts = 0;
  const h = harness({
    settings: { ...ON, activity_digest_max_attempts: "2" },
    candidates: [candidate({ interests: 1 })],
    send: () => {
      attempts++;
      return { status: 0, reason: "fetch_failed" };
    },
  });
  const summary = await runDigest(h.ports, RUN);
  assert.equal(attempts, 2);
  assert.equal(summary.failed, 1);
  assert.equal(h.finishes[0].status, "failed");
});

test("a rate limit is not retried inside the same second", async () => {
  let attempts = 0;
  const h = harness({
    settings: { ...ON, activity_digest_max_attempts: "3" },
    candidates: [candidate({ interests: 1 })],
    send: () => {
      attempts++;
      return { status: 429, reason: "too_many" };
    },
  });
  await runDigest(h.ports, RUN);
  assert.equal(attempts, 1, "hammering a provider that is throttling us makes it worse");
});

// ---------------------------------------------------------------------------
// Pacing and dry runs
// ---------------------------------------------------------------------------

test("sends are paced to the provider's documented rate", async () => {
  const rows = Array.from({ length: 3 }, () => candidate({ interests: 1 }));
  const h = harness({ settings: { ...ON, activity_digest_sends_per_second: "2" }, candidates: rows });
  await runDigest(h.ports, RUN);
  assert.deepEqual(h.waits, [500, 500, 500]);
});

test("a dry run decides everything and sends nothing", async () => {
  const h = harness({
    candidates: [
      candidate({ interests: 3 }),
      candidate(),
      candidate({ interests: 2, fresh_interests: 0, fresh_matches: 0, fresh_unread: 0 }),
    ],
  });

  const summary = await runDigest(h.ports, { ...RUN, dryRun: true });

  assert.equal(summary.dryRun, true);
  assert.equal(summary.wouldSend, 1);
  assert.equal(summary.skippedNoActivity, 1);
  assert.equal(summary.skippedNothingNew, 1);
  assert.equal(summary.sent, 0);
  assert.equal(h.mailbox.length, 0, "a dry run must not send");
  assert.equal(h.claims.length, 0, "a dry run must not consume a slot either");
  assert.equal(h.finishes.length, 0);
});

test("a dry run works with no provider key, which is how it is used first", async () => {
  const h = harness({ candidates: [candidate({ interests: 1 })] });
  const summary = await runDigest(h.ports, { ...RUN, dryRun: true, providerConfigured: false });
  assert.equal(summary.skipped, undefined);
  assert.equal(summary.wouldSend, 1);
});

// ---------------------------------------------------------------------------
// What the candidates query is trusted to have already done
// ---------------------------------------------------------------------------

test("the worker emails exactly who it was given, and nobody else", async () => {
  /*
   * Consent, suspension, demonstration isolation, blocks and deletion are all
   * decided in `activity_digest_candidates` -- in SQL, where a caller cannot
   * forget them. This asserts the other half of that contract: the worker adds
   * nobody. An empty candidate list is an empty mailbox, however much activity
   * exists in the database.
   */
  const h = harness({ candidates: [] });
  const summary = await runDigest(h.ports, RUN);
  assert.equal(summary.eligible, 0);
  assert.equal(summary.sent, 0);
  assert.equal(h.claims.length, 0);
  assert.equal(h.mailbox.length, 0);
});

// ---------------------------------------------------------------------------
// The cap the database enforces
// ---------------------------------------------------------------------------

test("❗ every claim carries the day's absolute ceiling, not the remaining budget", async () => {
  /*
   * The worker's own budget is advisory: two workers starting together compute
   * the same remaining allowance and would between them spend it twice. What
   * makes the ceiling true is that each claim tells the database the absolute
   * number of sends allowed today -- already spent plus still allowed -- and
   * the database refuses the one that would exceed it, under a lock.
   */
  const h = harness({
    settings: { ...ON, activity_digest_daily_cap: "60" },
    usage: { today: 25, thisMonth: 25 },
    candidates: [candidate({ interests: 1 }), candidate({ interests: 1 })],
  });

  const summary = await runDigest(h.ports, RUN);

  assert.equal(summary.budget, 35, "35 left of 60");
  for (const ceiling of h.ceilings) {
    assert.equal(ceiling, 60, "the ceiling is 25 spent + 35 left, not 35");
  }
});

test("a claim refused by the database's cap is not a send", async () => {
  // What the database does when two workers race: the loser gets null.
  const h = harness({
    candidates: [candidate({ interests: 1 }), candidate({ interests: 1 })],
    claim: (_id, attempt) => (attempt === 0 ? 1 : null),
  });
  const summary = await runDigest(h.ports, RUN);
  assert.equal(summary.sent, 1);
  assert.equal(summary.skippedNotClaimed, 1);
  assert.equal(h.mailbox.length, 1);
});

// ---------------------------------------------------------------------------
// A confirmed address
// ---------------------------------------------------------------------------

test("an unconfirmed address is skipped, and recorded as its own reason", async () => {
  /*
   * `auth.users.email` is populated the moment the row exists, which is before
   * anybody has proved they can receive mail there. What would be sent to it is
   * a report of who is interested in whom, so the proof is required rather than
   * assumed -- even though every account in production today happens to have
   * it.
   */
  const h = harness({
    candidates: [candidate({ interests: 3 })],
    address: (id) => ({ email: `${id}@example.invalid`, confirmed: false }),
  });

  const summary = await runDigest(h.ports, RUN);

  assert.equal(summary.sent, 0);
  assert.equal(summary.skippedUnconfirmed, 1);
  assert.equal(summary.skippedNoAddress, 0, "an unconfirmed address is not a missing one");
  assert.equal(h.mailbox.length, 0);
  assert.equal(h.finishes[0].status, "skipped");
  assert.equal(h.finishes[0].reason, "unconfirmed_email");
});

test("one unconfirmed member does not stop the confirmed ones", async () => {
  const unconfirmed = candidate({ interests: 1 });
  const confirmed = candidate({ interests: 1 });
  const h = harness({
    candidates: [unconfirmed, confirmed],
    address: (id) => ({
      email: `${id}@example.invalid`,
      confirmed: id !== unconfirmed.profile_id,
    }),
  });

  const summary = await runDigest(h.ports, RUN);

  assert.equal(summary.sent, 1);
  assert.equal(summary.skippedUnconfirmed, 1);
  assert.equal(h.mailbox.length, 1);
  assert.match(h.mailbox[0].to, new RegExp(`^${confirmed.profile_id}@`));
});

test("a malformed address is refused even when it is marked confirmed", async () => {
  // Belt and braces: `mayEmail` checks the shape too, so a column holding
  // something that is not an address cannot be handed to the provider.
  const h = harness({
    candidates: [candidate({ interests: 1 })],
    address: () => ({ email: "not-an-address", confirmed: true }),
  });

  const summary = await runDigest(h.ports, RUN);

  assert.equal(summary.sent, 0);
  assert.equal(summary.skippedUnconfirmed, 1);
  assert.equal(h.mailbox.length, 0);
});

// ---------------------------------------------------------------------------
// Suppression
// ---------------------------------------------------------------------------

test("a suppressed address is never written to", async () => {
  const h = harness({
    candidates: [candidate({ interests: 4 })],
    suppressed: () => true,
  });

  const summary = await runDigest(h.ports, RUN);

  assert.equal(summary.sent, 0);
  assert.equal(summary.skippedSuppressed, 1);
  assert.equal(h.mailbox.length, 0);
  assert.equal(h.finishes[0].status, "skipped");
  assert.equal(h.finishes[0].reason, "suppressed");
});

test("the suppression question is asked about the resolved address, per member", async () => {
  /*
   * Not about the profile id, and not once for the batch. The candidate query
   * knows no addresses, so this is the layer that still holds when the address
   * on the account is not the one the query matched.
   */
  const a = candidate({ interests: 1 });
  const b = candidate({ interests: 1 });
  const h = harness({
    candidates: [a, b],
    suppressed: (email) => email === `${b.profile_id}@example.invalid`,
  });

  const summary = await runDigest(h.ports, RUN);

  assert.deepEqual(h.asked, [`${a.profile_id}@example.invalid`, `${b.profile_id}@example.invalid`]);
  assert.equal(summary.sent, 1);
  assert.equal(summary.skippedSuppressed, 1);
});

test("a recipient-level rejection adds the address to the list", async () => {
  const row = candidate({ interests: 1 });
  const h = harness({
    candidates: [row],
    send: () => ({
      status: 422,
      name: "invalid_to_address",
      reason: "The to address is invalid",
    }),
  });

  const summary = await runDigest(h.ports, RUN);

  assert.equal(summary.failed, 1);
  assert.equal(summary.suppressed, 1);
  assert.equal(h.suppressions.length, 1);
  assert.equal(h.suppressions[0].email, `${row.profile_id}@example.invalid`);
  assert.equal(h.suppressions[0].reason, "invalid_address");
  assert.equal(h.suppressions[0].profileId, row.profile_id);
  assert.equal(h.finishes[0].status, "failed");
});

test("❗ a permanent failure that does NOT name the recipient suppresses nobody", async () => {
  /*
   * The expensive mistake in this feature, and the reason the rule is an
   * allowlist rather than "4xx means dead".
   *
   * A bad `from` domain, a rejected sender, a malformed subject: all of them
   * are permanent, all of them fail for EVERY recipient, and all of them would
   * -- on one configuration mistake -- retire the whole list. Nobody would
   * notice, because nothing in the product shows a member that they are
   * suppressed, and the recovery is a `delete` somebody has to think of.
   *
   * So the batch still stops retrying this message, and the address survives.
   */
  const rows = [candidate({ interests: 1 }), candidate({ interests: 1 })];
  const h = harness({
    candidates: rows,
    send: () => ({
      status: 422,
      name: "validation_error",
      reason: "The eraya.app domain is not verified",
    }),
  });

  const summary = await runDigest(h.ports, RUN);

  assert.equal(summary.failed, 2, "both messages fail");
  assert.equal(summary.suppressed, 0, "and neither address is retired");
  assert.equal(h.suppressions.length, 0);
});

test("a rate limit suppresses nobody", async () => {
  // 429 is "not now". Reading it as "not ever" would, during one bad minute,
  // permanently silence everybody the worker happened to reach.
  const h = harness({
    candidates: [candidate({ interests: 1 }), candidate({ interests: 1 })],
    send: () => ({ status: 429, reason: "Too many requests" }),
  });

  const summary = await runDigest(h.ports, RUN);

  assert.equal(summary.aborted, "rate_limited");
  assert.equal(summary.suppressed, 0);
  assert.equal(h.suppressions.length, 0);
});

test("a transport failure that never reached the provider suppresses nobody", async () => {
  const h = harness({
    candidates: [candidate({ interests: 1 })],
    send: () => ({ status: 0, reason: "fetch_failed" }),
  });

  const summary = await runDigest(h.ports, RUN);

  assert.equal(summary.failed, 1);
  assert.equal(summary.suppressed, 0);
});

test("a hard bounce reported in the send response is recorded as one", async () => {
  const h = harness({
    candidates: [candidate({ interests: 1 })],
    send: () => ({ status: 400, name: "bad_request", reason: "Mailbox does not exist" }),
  });

  const summary = await runDigest(h.ports, RUN);

  assert.equal(summary.suppressed, 1);
  assert.equal(h.suppressions[0].reason, "hard_bounce");
});

test("a dry run asks nothing about addresses and suppresses nobody", async () => {
  const h = harness({
    candidates: [candidate({ interests: 2 }), candidate({ interests: 2 })],
    suppressed: () => true,
  });

  const summary = await runDigest(h.ports, { ...RUN, dryRun: true });

  assert.equal(summary.wouldSend, 2);
  assert.equal(summary.sent, 0);
  assert.equal(h.asked.length, 0, "a dry run resolves no addresses at all");
  assert.equal(h.claims.length, 0);
  assert.equal(h.suppressions.length, 0);
});

// ---------------------------------------------------------------------------
// The pilot ceiling, in a real run
// ---------------------------------------------------------------------------

test("❗ the pilot cap stops the loop at five, with thirty still allowed overall", async () => {
  const h = harness({
    settings: {
      ...ON,
      activity_digest_daily_cap: "30",
      activity_digest_member_daily_cap: "5",
    },
    candidates: Array.from({ length: 12 }, () => candidate({ interests: 1 })),
  });

  const summary = await runDigest(h.ports, RUN);

  assert.equal(summary.sent, 5);
  assert.equal(summary.aborted, "budget");
  assert.equal(summary.budget, 5);
  assert.equal(h.mailbox.length, 5);
});

test("❗ the claim is told the SHARED ceiling, not the pilot one", async () => {
  /*
   * The distinction that keeps the moderator reminder alive during the pilot.
   * The loop stops at five, but the number handed to the database is the day's
   * real allowance -- so the reminder, which claims against the same cap after
   * the digest finishes, is not refused by a limit meant for member email.
   */
  const h = harness({
    settings: {
      ...ON,
      activity_digest_daily_cap: "30",
      activity_digest_member_daily_cap: "5",
    },
    usage: { today: 2, thisMonth: 2 },
    candidates: [candidate({ interests: 1 })],
  });

  await runDigest(h.ports, RUN);

  for (const ceiling of h.ceilings) {
    assert.equal(ceiling, 30, "2 already spent + 28 shared left, not the pilot's 5");
  }
});

test("digests already sent today count against the pilot, reminders do not", async () => {
  const h = harness({
    settings: { ...ON, activity_digest_daily_cap: "30", activity_digest_member_daily_cap: "5" },
    // Four notifications today, but only three of them were member digests.
    usage: { today: 4, thisMonth: 4, todayDigests: 3 },
    candidates: Array.from({ length: 6 }, () => candidate({ interests: 1 })),
  });

  const summary = await runDigest(h.ports, RUN);

  assert.equal(summary.budget, 2, "five minus the three digests, not minus all four");
  assert.equal(summary.sent, 2);
});

test("an absent pilot cap leaves the shared cap as the only ceiling", async () => {
  const h = harness({
    settings: { ...ON, activity_digest_daily_cap: "3", activity_digest_member_daily_cap: null },
    candidates: Array.from({ length: 6 }, () => candidate({ interests: 1 })),
  });

  const summary = await runDigest(h.ports, RUN);

  assert.equal(summary.budget, 3);
  assert.equal(summary.sent, 3);
});

test("a pilot cap of zero sends nothing and claims nothing", async () => {
  const h = harness({
    settings: { ...ON, activity_digest_member_daily_cap: "0" },
    candidates: [candidate({ interests: 1 })],
  });

  const summary = await runDigest(h.ports, RUN);

  assert.equal(summary.skipped, "budget_exhausted");
  assert.equal(summary.sent, 0);
  assert.equal(h.claims.length, 0);
});
