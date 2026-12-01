import assert from "node:assert/strict";
import { test } from "node:test";

import {
  type ReminderCandidate,
  type ReminderPorts,
  renderReminder,
  runModerationReminder,
  waitedFor,
} from "./moderation-reminder.ts";
import type { ResolvedAddress, SuppressionReason } from "./suppression.ts";

/**
 * The moderator reminder, against a fake Resend.
 *
 *   npm test
 *
 * The mailbox is a list in memory, so nothing here can email anybody. The SQL
 * side -- who is authorised, who enabled it, pending-not-grandfathered, one a
 * day -- is exercised for real by `npm run digest:local`; this covers the
 * decisions and the words.
 */

const ON = { moderation_reminder_enabled: "true" };

function harness(options: {
  settings?: Record<string, string | null>;
  moderators?: ReminderCandidate[];
  usage?: { today: number; thisMonth: number };
  authToday?: number;
  claim?: (profileId: string, kind: string, cap: number) => number | null;
  address?: (profileId: string) => ResolvedAddress | null;
  suppressed?: (email: string) => boolean;
  send?: (
    to: string,
    attempt: number,
  ) => { status: number; providerId?: string | null; reason?: string | null; name?: string | null };
}) {
  const mailbox: { to: string; subject: string; text: string; idempotencyKey: string }[] = [];
  const claims: { id: string; kind: string; cap: number }[] = [];
  const finishes: { id: number; status: string; reason?: string | null }[] = [];
  const waits: number[] = [];
  const suppressions: { email: string; reason: SuppressionReason; profileId: string }[] = [];
  let sendCount = 0;
  let nextId = 1;

  const ports: ReminderPorts = {
    settings: async () => ({ ...ON, ...(options.settings ?? {}) }),
    usage: async () => options.usage ?? { today: 0, thisMonth: 0 },
    authEmailsToday: async () => options.authToday ?? 0,
    moderators: async () => options.moderators ?? [],
    claim: async (id, kind, cap) => {
      claims.push({ id, kind, cap });
      return options.claim ? options.claim(id, kind, cap) : nextId++;
    },
    address: async (id) =>
      options.address ? options.address(id) : { email: `${id}@example.invalid`, confirmed: true },
    suppressed: async (email) => (options.suppressed ? options.suppressed(email) : false),
    suppress: async (input) => {
      suppressions.push({ email: input.email, reason: input.reason, profileId: input.profileId });
    },
    send: async ({ to, subject, text, idempotencyKey }) => {
      const result = options.send ? options.send(to, sendCount++) : { status: 200, providerId: "re_1" };
      if (result.status >= 200 && result.status < 300) {
        mailbox.push({ to, subject, text, idempotencyKey });
      }
      return result;
    },
    finish: async (input) => {
      finishes.push({ id: input.id, status: input.status, reason: input.reason ?? null });
    },
    wait: async (ms) => {
      waits.push(ms);
    },
    log: () => {},
  };

  return { ports, mailbox, claims, finishes, waits, suppressions };
}

let seq = 0;
const moderator = (over: Partial<ReminderCandidate> = {}): ReminderCandidate => {
  seq += 1;
  return {
    profile_id: `mod-${seq}`,
    ui_locale: "en",
    pending: 1,
    oldest_hours: 2,
    ...over,
  };
};

const RUN = { siteUrl: "https://eraya.app", today: "2026-11-30", providerConfigured: true };

// ---------------------------------------------------------------------------
// The switch
// ---------------------------------------------------------------------------

test("the reminder switch off sends nothing, and reads no moderator", async () => {
  let asked = false;
  const h = harness({
    settings: { moderation_reminder_enabled: "false" },
    moderators: [moderator()],
  });
  const summary = await runModerationReminder(
    { ...h.ports, moderators: async () => { asked = true; return []; } },
    RUN,
  );
  assert.equal(summary.skipped, "disabled");
  assert.equal(h.mailbox.length, 0);
  assert.equal(asked, false);
});

test("an absent switch is the same as off", async () => {
  const h = harness({ settings: { moderation_reminder_enabled: null }, moderators: [moderator()] });
  assert.equal((await runModerationReminder(h.ports, RUN)).skipped, "disabled");
});

test("❗ the reminder switch is independent of the member digest's", async () => {
  // Enabling member digests must not start emailing moderators.
  const h = harness({
    settings: { moderation_reminder_enabled: "false", activity_digest_enabled: "true" },
    moderators: [moderator()],
  });
  assert.equal((await runModerationReminder(h.ports, RUN)).skipped, "disabled");
});

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

test("an authorised moderator with a pending queue gets one email", async () => {
  const h = harness({ moderators: [moderator({ pending: 4, oldest_hours: 50 })] });
  const summary = await runModerationReminder(h.ports, RUN);
  assert.equal(summary.sent, 1);
  assert.equal(h.mailbox.length, 1);
  assert.equal(h.mailbox[0].subject, "4 photographs waiting for review");
});

test("no candidates means no email -- the queue being empty is decided in SQL", async () => {
  const h = harness({ moderators: [] });
  const summary = await runModerationReminder(h.ports, RUN);
  assert.equal(summary.eligible, 0);
  assert.equal(summary.sent, 0);
  assert.equal(h.claims.length, 0);
});

test("the claim is for the reminder's own kind", async () => {
  const h = harness({ moderators: [moderator()] });
  await runModerationReminder(h.ports, RUN);
  assert.equal(h.claims[0].kind, "moderation_queue");
});

test("❗ a moderator already reminded today is not reminded again", async () => {
  const h = harness({ moderators: [moderator()], claim: () => null });
  const summary = await runModerationReminder(h.ports, RUN);
  assert.equal(summary.skippedNotClaimed, 1);
  assert.equal(h.mailbox.length, 0);
});

test("the idempotency key is stable for a moderator and a day", async () => {
  const row = moderator();
  const h = harness({ moderators: [row] });
  await runModerationReminder(h.ports, RUN);
  assert.equal(h.mailbox[0].idempotencyKey, `moderation-${row.profile_id}-2026-11-30`);
});

// ---------------------------------------------------------------------------
// The shared budget
// ---------------------------------------------------------------------------

test("❗ the reminder comes out of the same budget as member digests", async () => {
  const h = harness({
    settings: { ...ON, activity_digest_daily_cap: "60" },
    // The member digest has already used the whole day.
    usage: { today: 60, thisMonth: 60 },
    moderators: [moderator()],
  });
  const summary = await runModerationReminder(h.ports, RUN);
  assert.equal(summary.skipped, "budget_exhausted");
  assert.equal(h.mailbox.length, 0);
});

test("authentication's reserve protects sign-in from the reminder too", async () => {
  const h = harness({
    settings: { ...ON, activity_digest_auth_reserve_daily: "40", activity_digest_provider_daily_limit: "100" },
    authToday: 60,
    moderators: [moderator()],
  });
  assert.equal((await runModerationReminder(h.ports, RUN)).skipped, "budget_exhausted");
});

test("a real run with no provider key refuses before claiming", async () => {
  const h = harness({ moderators: [moderator()] });
  const summary = await runModerationReminder(h.ports, { ...RUN, providerConfigured: false });
  assert.equal(summary.skipped, "no_provider_key");
  assert.equal(h.claims.length, 0);
});

test("a dry run decides and sends nothing", async () => {
  const h = harness({ moderators: [moderator(), moderator()] });
  const summary = await runModerationReminder(h.ports, { ...RUN, dryRun: true });
  assert.equal(summary.wouldSend, 2);
  assert.equal(summary.sent, 0);
  assert.equal(h.mailbox.length, 0);
  assert.equal(h.claims.length, 0);
});

// ---------------------------------------------------------------------------
// Provider behaviour, same rules as the digest
// ---------------------------------------------------------------------------

test("a 429 stops the run", async () => {
  const h = harness({
    moderators: [moderator(), moderator(), moderator()],
    send: () => ({ status: 429, reason: "rate_limited" }),
  });
  const summary = await runModerationReminder(h.ports, RUN);
  assert.equal(summary.aborted, "rate_limited");
  assert.equal(summary.failed, 1);
});

test("a permanent rejection is not retried", async () => {
  let attempts = 0;
  const h = harness({
    settings: { ...ON, activity_digest_max_attempts: "3" },
    moderators: [moderator()],
    send: () => {
      attempts++;
      return { status: 422, reason: "invalid" };
    },
  });
  await runModerationReminder(h.ports, RUN);
  assert.equal(attempts, 1);
});

test("a moderator with no address is skipped and recorded", async () => {
  const h = harness({ moderators: [moderator()], address: () => null });
  const summary = await runModerationReminder(h.ports, RUN);
  assert.equal(summary.skippedNoAddress, 1);
  assert.equal(h.finishes[0].status, "skipped");
  assert.equal(h.finishes[0].reason, "no_address");
});

// ---------------------------------------------------------------------------
// The words
// ---------------------------------------------------------------------------

test("waiting time reads in hours below a day and days above", () => {
  assert.equal(waitedFor(0), "less than an hour");
  assert.equal(waitedFor(1), "1 hour");
  assert.equal(waitedFor(5), "5 hours");
  assert.equal(waitedFor(23), "23 hours");
  assert.equal(waitedFor(24), "1 day");
  assert.equal(waitedFor(50), "2 days");
  assert.equal(waitedFor(960), "40 days");
});

test("nonsense waiting times do not produce nonsense words", () => {
  assert.equal(waitedFor(Number.NaN), "less than an hour");
  assert.equal(waitedFor(-5), "less than an hour");
  assert.equal(waitedFor(Number.POSITIVE_INFINITY), "less than an hour");
});

test("singular and plural both read correctly", () => {
  assert.equal(renderReminder({ pending: 1, oldest_hours: 2 }, "https://eraya.app").subject,
    "1 photograph waiting for review");
  assert.equal(renderReminder({ pending: 2, oldest_hours: 2 }, "https://eraya.app").subject,
    "2 photographs waiting for review");
});

test("❗ the reminder carries no member information of any kind", () => {
  const email = renderReminder({ pending: 3, oldest_hours: 30 }, "https://eraya.app");
  const body = `${email.subject} ${email.text} ${email.html}`;

  assert.ok(!/<img/i.test(email.html), "no images");
  assert.ok(!/<script/i.test(email.html), "no script");
  // No uuid-shaped thing, which is the only way an id could leak in.
  assert.ok(
    !/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(body),
    "no identifiers",
  );
  // The only host any link may point at.
  for (const host of [...body.matchAll(/https?:\/\/([^/"'\s)]+)/g)].map((m) => m[1])) {
    assert.equal(host, "eraya.app", `unexpected host ${host}`);
  }
});

test("it points at the review queue on the official site", () => {
  const email = renderReminder({ pending: 1, oldest_hours: 1 }, "https://eraya.app/");
  assert.ok(email.text.includes("https://eraya.app/admin/photos"));
  assert.ok(email.html.includes("https://eraya.app/admin/photos"));
  assert.ok(!email.text.includes("eraya.app//admin"));
});

test("it says why it arrived and that it can be switched off", () => {
  const email = renderReminder({ pending: 1, oldest_hours: 1 }, "https://eraya.app");
  assert.match(email.text, /moderation reminders are switched on/);
  assert.match(email.text, /switch them off/);
});

test("it explains the consequence of not acting", () => {
  // The one line that makes the email worth opening: somebody is invisible.
  const email = renderReminder({ pending: 2, oldest_hours: 3 }, "https://eraya.app");
  assert.match(email.text, /invisible to every member but their/);
});

test("the subject carries the count, unlike the member digest's", () => {
  // Opposite reasoning in each case, and deliberately so: a member's subject is
  // visible on a lock screen somebody else may read, a moderator's is the point.
  assert.match(renderReminder({ pending: 7, oldest_hours: 1 }, "https://eraya.app").subject, /\b7\b/);
});

// ---------------------------------------------------------------------------
// A confirmed address, and a live one
// ---------------------------------------------------------------------------

test("❗ a moderator whose address was never confirmed is not emailed", async () => {
  /*
   * Not ceremony. A moderator is enrolled by writing an ADDRESS into
   * `ops_config.moderation_admins`, so a typo there matches whatever account
   * happens to hold the mistyped address. The reminder carries no member data
   * -- a count and a link, deliberately -- but it would hand a stranger the
   * address of the admin dashboard.
   */
  const h = harness({
    moderators: [moderator({ pending: 3 })],
    address: (id) => ({ email: `${id}@example.invalid`, confirmed: false }),
  });

  const summary = await runModerationReminder(h.ports, RUN);

  assert.equal(summary.sent, 0);
  assert.equal(summary.skippedUnconfirmed, 1);
  assert.equal(summary.skippedNoAddress, 0, "distinct from a missing address: this one is fixable");
  assert.equal(h.mailbox.length, 0);
  assert.equal(h.finishes[0].reason, "unconfirmed_email");
});

test("a suppressed moderator address is not written to", async () => {
  const h = harness({ moderators: [moderator()], suppressed: () => true });

  const summary = await runModerationReminder(h.ports, RUN);

  assert.equal(summary.sent, 0);
  assert.equal(summary.skippedSuppressed, 1);
  assert.equal(h.mailbox.length, 0);
  assert.equal(h.finishes[0].reason, "suppressed");
});

test("a recipient-level rejection suppresses the moderator's address", async () => {
  const row = moderator();
  const h = harness({
    moderators: [row],
    send: () => ({ status: 422, name: "invalid_to_address", reason: "invalid" }),
  });

  const summary = await runModerationReminder(h.ports, RUN);

  assert.equal(summary.failed, 1);
  assert.equal(summary.suppressed, 1);
  assert.equal(h.suppressions[0].profileId, row.profile_id);
  assert.equal(h.suppressions[0].reason, "invalid_address");
});

test("a message-level permanent failure suppresses no moderator", async () => {
  const h = harness({
    moderators: [moderator()],
    send: () => ({ status: 422, name: "validation_error", reason: "domain not verified" }),
  });

  const summary = await runModerationReminder(h.ports, RUN);

  assert.equal(summary.failed, 1);
  assert.equal(summary.suppressed, 0);
  assert.equal(h.suppressions.length, 0);
});
