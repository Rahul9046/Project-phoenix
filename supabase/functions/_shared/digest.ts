/**
 * Every decision the activity digest makes, as pure functions.
 *
 * In its own file for the reason `sales.ts` and `capture.ts` are in theirs:
 * there is no Deno on the build machine and no Docker, so the Edge Function
 * cannot be run or even type-checked before production sees it, and the SQL
 * cannot be executed at all. What *can* be executed is a function over plain
 * values -- `npm test` globs `supabase/functions/**\/*.test.ts` under Node --
 * so every rule that decides whether a member receives an email lives here and
 * is asked directly. See `digest.test.ts`.
 *
 * The orchestration in `../activity-digest/index.ts` is deliberately dull: read
 * the configuration, call these functions, send, record. It holds no rules of
 * its own, because a rule in there is a rule nothing can check.
 *
 * What is being protected against, in order of cost:
 *
 *   Emailing somebody who did not ask to be emailed. The worst outcome here is
 *   not annoyance, it is a product that has to be trusted with a divorce and
 *   has started sending unsolicited mail about who fancies whom.
 *
 *   Telling the same person the same thing every morning. A digest that repeats
 *   unchanged news is indistinguishable from spam within about three days, and
 *   the member who unsubscribes because of it was the member this feature
 *   existed to bring back.
 *
 *   Spending the Resend allowance that sign-in email depends on. A member who
 *   misses a digest has lost nothing they knew about. A member who cannot
 *   receive a sign-in link cannot use Eraya at all.
 */

/** What the database says is waiting for one member. */
export type Activity = {
  interests: number;
  matches: number;
  unread: number;
};

/**
 * How much of what is waiting arrived since the last digest went out.
 *
 * Not "what they were last told" -- see `decideDigest`. The database computes
 * this with an arrival-time watermark, so a signal is fresh when somebody
 * actually did something, not when a count happened to move.
 */
export type Fresh = Activity;

export type DigestDecision =
  | { send: true; reason: "new-activity" }
  | { send: false; reason: "no-activity" | "nothing-new" };

/**
 * Should this member be emailed about this activity?
 *
 * Two questions, in order.
 *
 * Is there anything at all? Three zeroes is not a digest. This is the "no
 * activity produces no email" rule, and it is first because it is the common
 * case: 47 of 76 members have received no positive interest.
 *
 * Is any of it NEW? This is the half that was wrong twice, so it is worth
 * spelling out what both wrong answers were.
 *
 * ❌ "Have the counts changed since we last wrote to them?" catches 3 -> 4
 * correctly and also catches 3 -> 2 -- the number going DOWN because somebody
 * deleted their account or withdrew -- so a member gets emailed about LESS news
 * than they already ignored.
 *
 * ❌ "Have the counts INCREASED?" fixes that and still misses the case a count
 * cannot see. A member is told three people are interested; one of the three
 * leaves; a fourth, different person arrives. The total is three again, so
 * nothing has increased, and somebody genuinely waiting is never mentioned. A
 * count has no identity, so no arithmetic on it can tell "the same three" from
 * "two of those three and someone new".
 *
 * ✅ So the question is answered on ARRIVAL TIME, in SQL, against the moment
 * the last digest actually went out: `interests_pending_since`,
 * `new_connections_for` and `unread_conversations_since`. Whatever arrived
 * after that watermark is fresh, whatever did not is not, and identity is never
 * inferred from a total.
 *
 * This function therefore takes both: the totals, which are what the email
 * reports, and the fresh counts, which are what it is sent for. A first-ever
 * digest has a null watermark, so everything is fresh and the first half of
 * this function -- is there anything at all -- is what decides it.
 */
export function decideDigest(totals: Activity, fresh: Fresh): DigestDecision {
  if (totals.interests <= 0 && totals.matches <= 0 && totals.unread <= 0) {
    return { send: false, reason: "no-activity" };
  }

  const anythingFresh = fresh.interests > 0 || fresh.matches > 0 || fresh.unread > 0;

  return anythingFresh
    ? { send: true, reason: "new-activity" }
    : { send: false, reason: "nothing-new" };
}

/**
 * The global switch, read the same way the commercial till is.
 *
 * Only the exact string `true`. Not "1", not "yes", not "TRUE". A value nobody
 * intended must never be read as permission to email ninety-five people, and
 * the number of ways to accidentally write a truthy-looking string into a
 * jsonb column is larger than the number of ways to write this one.
 *
 * Unset means off, so the switch is safe before anybody has thought about it.
 */
export function digestEnabledFrom(value: string | null | undefined): boolean {
  return value === "true";
}

/**
 * Whether a member who has never been asked counts as a recipient.
 *
 * Same parsing, different question, and kept separate on purpose: the kill
 * switch is an operational control and this is a consent decision. Conflating
 * them would mean that turning the feature on for the people who opted in also
 * turned it on for the people who never did.
 */
export function defaultOptInFrom(value: string | null | undefined): boolean {
  return value === "true";
}

export type Caps = {
  dailyCap: number;
  monthlyCap: number;
  /** Held back for sign-in email, which must never be starved by a digest. */
  authReserveDaily: number;
  /** What the provider will accept in a day, across every kind of mail. */
  providerDailyLimit: number;
  providerMonthlyLimit: number;
};

/**
 * How many MEMBER digests may still go out, as distinct from how many emails
 * of any kind may.
 *
 * ---------------------------------------------------------------------------
 * Why a second, narrower ceiling exists at all
 * ---------------------------------------------------------------------------
 * Every other cap here is shared, because the Resend allowance is shared. That
 * is right for protecting the provider and wrong for a pilot.
 *
 * The first days of this feature are meant to send FIVE member digests, so
 * that the first thing anybody learns about an email nobody has ever received
 * is learned from five people rather than from thirty. Lowering the shared
 * daily cap to five would do that -- and would also silence the moderator
 * reminder, because the member digest runs first and would take the whole
 * allowance before the reminder asked for any of it. Moderation is live, a
 * photograph is invisible until a person approves it, and nothing else tells
 * that person a photograph has arrived. Starving that to run a cautious pilot
 * trades a small risk for a real one.
 *
 * So: this bounds the member digest, the shared caps still bound everything,
 * and the answer is the smaller. Raising the pilot afterwards is one update
 * with no deploy.
 *
 * ---------------------------------------------------------------------------
 * Absent means "no extra restriction", not "zero" and not "five"
 * ---------------------------------------------------------------------------
 * The opposite of the convention `digestEnabledFrom` follows, and deliberately.
 * A missing kill switch must read as off, because the cost of guessing wrong is
 * email nobody consented to. A missing per-kind cap is a different question:
 * the shared caps are still in force, so the cost of guessing wrong is only
 * that the pilot is not as small as intended -- while guessing "zero" would
 * make a worker deployed before this key existed send nothing at all and look
 * like a quiet day.
 */
export function memberDailyBudget(
  caps: Caps,
  memberCap: number | null | undefined,
  digestsSentToday: number,
  sharedBudget: number,
): number {
  const cap = memberCap === null || memberCap === undefined || !Number.isFinite(memberCap)
    ? caps.dailyCap
    : memberCap;
  return Math.max(0, Math.min(sharedBudget, cap - digestsSentToday));
}

export type Usage = {
  digestsToday: number;
  digestsThisMonth: number;
  /** Authentication email already sent today, if it can be established. */
  authToday: number;
};

/**
 * How many digests may still go out, right now.
 *
 * Three ceilings, and the answer is the smallest, because a limit that is only
 * mostly respected is not a limit:
 *
 *   our own daily cap, minus what today has already used;
 *   our own monthly cap, minus this month;
 *   and what the provider will still accept today once authentication's
 *   reserve is subtracted from it.
 *
 * The third is the one that matters and the one an advertised free-tier number
 * would get wrong. Authentication and the digest share a single Resend account.
 * Verified from `auth_events`: authentication's busiest day in this product's
 * history was 59 and its busiest recent day was 15 -- so on a 100/day provider
 * limit, 95 digests plus an ordinary auth day exceeds it, and the thing that
 * fails is a sign-in link.
 *
 * Never negative. A cap already blown returns 0 rather than a negative budget
 * that some later arithmetic turns back into permission.
 */
export function remainingBudget(caps: Caps, usage: Usage): number {
  const ourDay = caps.dailyCap - usage.digestsToday;
  const ourMonth = caps.monthlyCap - usage.digestsThisMonth;
  const providerDay =
    caps.providerDailyLimit - caps.authReserveDaily - usage.digestsToday - usage.authToday;
  const providerMonth =
    caps.providerMonthlyLimit - usage.digestsThisMonth - usage.authToday;

  return Math.max(0, Math.min(ourDay, ourMonth, providerDay, providerMonth));
}

/**
 * The locale to write in.
 *
 * `profiles.ui_locale` is a text column with a default, so in principle it
 * holds whatever was last written to it. Anything this function does not
 * recognise becomes English, which is the safe fallback in both directions: a
 * member gets a readable email rather than an empty one, and a new locale added
 * to the app cannot make the worker throw halfway through a batch.
 */
export const DIGEST_LOCALES = ["en", "hi", "bn", "mr", "te", "ta"] as const;
export type DigestLocale = (typeof DIGEST_LOCALES)[number];

export function digestLocale(value: string | null | undefined): DigestLocale {
  return (DIGEST_LOCALES as readonly string[]).includes(value ?? "")
    ? (value as DigestLocale)
    : "en";
}

/**
 * Whether another attempt is allowed.
 *
 * Bounded, and bounded low. A digest is worth almost no retry effort, because
 * tomorrow's run carries the same news by construction -- the dedupe is on the
 * counts, not on the attempt, so an unsent digest is not lost, it is deferred.
 * Retrying hard against a provider that is rate-limiting us is how an account
 * gets suspended, and the account also sends sign-in links.
 */
export function mayRetry(attempts: number, maxAttempts: number): boolean {
  return attempts < Math.max(1, maxAttempts);
}

/**
 * How long to wait between sends.
 *
 * Resend documents 2 requests per second on the free tier. Pacing to it is
 * cheap and means a 429 is an anomaly rather than the normal operating mode --
 * being told off by a provider is a symptom, not a control. A rate of zero or
 * nonsense falls back to one per second rather than to no delay at all.
 */
export function pacingDelayMs(sendsPerSecond: number): number {
  if (!Number.isFinite(sendsPerSecond) || sendsPerSecond <= 0) return 1000;
  return Math.ceil(1000 / sendsPerSecond);
}

/**
 * Whether a provider response means "stop the whole batch".
 *
 * A 429 or a 5xx is about the account or the provider, not about this member,
 * so continuing down the list would turn one rejection into ninety-five. A 4xx
 * that is not 429 is about this one message -- a malformed address, say -- and
 * the batch should carry on without it.
 */
export function shouldAbortBatch(status: number): boolean {
  return status === 429 || status >= 500;
}

/**
 * Whether this response means "do not try this message again".
 *
 * A 4xx that is not 429 is the provider saying the message itself is wrong --
 * a malformed address, a rejected domain. Sending it a second time produces
 * the identical answer, so a retry buys nothing and spends a request against
 * the allowance sign-in email depends on.
 *
 * Distinct from `shouldAbortBatch`, and the two must not be conflated: this
 * one stops retrying THIS member, that one stops the whole run. A 422 is
 * permanent and does not abort; a 429 aborts and is also not worth retrying
 * inside the same second.
 */
export function isPermanentFailure(status: number): boolean {
  return status >= 400 && status < 500 && status !== 429;
}
