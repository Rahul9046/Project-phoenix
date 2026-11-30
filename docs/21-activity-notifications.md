# The activity digest

One email a day, at most, telling a member something is waiting. What it is,
what it will not say, and exactly what has to be done to switch it on.

Nothing here is live. `20261130100100_activity_digest.sql` is unapplied, the
Edge Function is undeployed, the kill switch is `false`, the consent default is
`false`, and the `pg_cron` job is created inactive. Three separate switches have
to be thrown by hand and each is a different decision.

---

## Why it exists

Measured in production on 2026-11-30, across 95 member accounts:

| | |
| --- | --- |
| Positive interests sent | **197** |
| Declined by the recipient | 12 |
| Became the one mutual match | 2 |
| **Awaiting no answer at all** | **183 (93%)** |
| Accounts with a sign-in more than a day after registering | **7 of 95** |

The product is not failing to generate interest. It has no way to tell anybody
it happened. Before this, the only signal was a thirty-second badge poll inside
the app, which requires the member to already be in the app — which is the one
thing they are not doing.

## What is sent

One consolidated digest per member per day, never one email per event. Three
signals, any of which can be in it:

| Signal | Source |
| --- | --- |
| Positive interests awaiting an answer | `interests_pending_for(member)` |
| New mutual matches | `new_connections_for(member, since)` |
| Conversations where somebody else spoke last | `unread_conversations_for(member)` |

### ❗ What it never contains

Enforced by `digest-copy.test.ts`, not by memory:

- **No member names**, the recipient's included.
- **No photographs, and no `<img>` tag at all** — no tracking pixel, no remote
  asset. The only host any link may point at is `eraya.app`.
- **No message content**, not even a first line.
- **No relationship status, city, religion, gender or age.**
- **No count that overstates what is waiting.** Three interests and two matches
  is not "five things"; each line carries its own real number.
- **Nothing promotional.** No Premium, no price, no offer. A member being told
  somebody likes them must not be sold anything in the same breath.

The subject line is the strictest part, because it is visible in a notification
shade without the mail being opened. It names no number and no person: *"There
is something waiting on Eraya"*.

Six languages, from `profiles.ui_locale`, with English as the fallback for
anything unrecognised. `interestOne` and `interestMany` are copied **verbatim**
from `packages/i18n` so the email and the home screen cannot describe the same
fact differently.

## Consent

`notification_settings.activity_digest` is **nullable**, and null is not a
synonym for false:

| Value | Meaning | Emailed? |
| --- | --- | --- |
| `true` | chose to receive it | always eligible |
| `false` | declined, or unsubscribed | **never**, whatever else is configured |
| `null` | never asked | only if `activity_digest_default_optin` is true |

Signing up is not consent to being emailed about engagement, so
`activity_digest_default_optin` is **false**. Every one of the 95 existing
accounts is `null`, so **the first real run would send zero emails** until
either members opt in from Settings or the owner changes that default
deliberately.

That default is the one genuinely open question in this feature, and it is a
judgement about whether an activity notice is service communication or
marketing. Both paths are implemented; neither is assumed.

**An explicit `false` is unreachable by any branch of
`activity_digest_candidates`** — the only two are `is true` and
`is null and default`. There is no configuration that re-subscribes somebody who
said no.

### Unsubscribing

Two addresses, and they are not interchangeable:

| | |
| --- | --- |
| Footer link | `https://eraya.app/unsubscribe?token=…` — a page that asks first |
| `List-Unsubscribe` | `https://eraya.app/api/unsubscribe?token=…` — **POST only** |

The footer link must not change state on a GET, because mail clients, link
scanners and corporate security gateways prefetch URLs in email — members would
be unsubscribed by software they have never heard of. The one-click endpoint is
POST-only for the same reason, and is what RFC 8058's `List-Unsubscribe-Post`
names so a mail client's own button works.

Neither requires a session. Requiring a sign-in to stop unwanted mail is the
oldest dark pattern there is and is also useless: the person who most wants out
is the one least likely to be signed in on the device reading it.

The token is 32 random bytes from `pgcrypto`, unique per member, and **not
readable by the member it belongs to** — the column grants give `authenticated`
`profile_id`, `activity_digest` and `updated_at` only. A token a client can read
ends up in a network log, a crash report and an analytics payload, and the
member has no use for it.

`unsubscribe_by_token` answers **true for an unknown token as well as an
honoured one**. A distinguishable answer would turn the link into an oracle for
testing whether an account exists.

## Sending limits, verified rather than assumed

❗ **The production Resend key is a send-only restricted key.** `GET /domains`,
`GET /api-keys` and `GET /emails` all answer
`401 restricted_api_key: This API key is restricted to only send emails`. So the
account's actual plan and quota **could not be read from this machine** and must
be confirmed by the owner in the Resend dashboard.

What *was* measured, from `auth_events.email_auth_requested` — the one auth
event that costs a Resend send (Google sends nothing, phone codes go to MSG91):

| | |
| --- | --- |
| September / October / November | 48 / 60 / 39 |
| Busiest day in the product's history | **59** (2026-10-31) |
| Busiest day in the last 30 | **15** |

**The daily limit is the binding one, not the monthly.** On the published free
tier of 100/day and 3,000/month, 95 digests plus an ordinary auth day exceeds
100 in a day while using a thirtieth of the month — and the thing that fails is
a sign-in link. A member who misses a digest has lost nothing they knew about; a
member who cannot receive a sign-in link cannot use Eraya at all.

Hence, in `ops_config`:

| Key | Value | Why |
| --- | --- | --- |
| `activity_digest_daily_cap` | 60 | our own ceiling |
| `activity_digest_monthly_cap` | 1200 | ditto |
| `activity_digest_auth_reserve_daily` | 40 | held back for sign-in, never spent on digests |
| `activity_digest_sends_per_second` | 2 | Resend's documented free-tier rate |
| `activity_digest_max_attempts` | 2 | a digest is not worth retrying hard |

All are deliberately low — a floor to grow from after the first real send, not
an estimate of demand. `remainingBudget` takes the **smallest** of our daily
cap, our monthly cap and what the provider will still accept once the reserve
and authentication's measured spend are subtracted.

**A separate Resend key**, `RESEND_DIGEST_API_KEY`, never the one Supabase Auth
uses for SMTP. Two keys means the digest can be revoked in one click without
touching authentication, and a digest that misbehaves gets its own key throttled
rather than the front door's.

## How it runs

```
pg_cron (02:30 UTC = 08:00 IST)
  └─ pg_net POST → /functions/v1/activity-digest    header: x-digest-secret
       └─ runDigest(ports)
            1. ops_config.activity_digest_enabled false?  → stop, read nothing
            2. budget = min(our caps, provider limit − auth reserve − auth spend)
            3. activity_digest_candidates(limit)   ← all consent and safety rules
            4. per member: decideDigest → claim → address → send → finish
```

Every decision is a pure function in `supabase/functions/_shared/digest.ts`;
every step of the sequence is in `digest-run.ts` over injected ports. Both run
under `npm test` on this machine, which is the whole reason they are not in
`index.ts` — there is no Deno here, so anything written in the handler itself
cannot be executed before production sees it.

**The scheduler authenticates with a shared secret from Vault, not the
service-role key.** It has to prove it is the scheduler; it does not have to be
omnipotent. A leak of that secret lets somebody trigger a run early, bounded by
every cap above, and read or write nothing else.

### One send per member per day

A unique index on `(profile_id, kind, digest_date)` is the mutex, and the claim
is `insert … on conflict do nothing returning id`. Two workers racing both
attempt it; exactly one gets an id; the loser sends nothing. A worker
*remembering* would not hold across processes.

**Claim before send, never after.** If the process dies in between, the row
stays `claimed` — a visible stuck send. The other ordering fails the other way,
and the other way is a second email about news that already went out.

`claimed` rows count towards the cap alongside `sent` ones: assuming an
unfinished claim consumed no provider capacity is the optimistic reading, and
that is the wrong direction for a limit protecting sign-in email.

### Not twice for the same news

`notification_deliveries` stores the three counts last reported, and
`decideDigest` sends only when at least one count has **increased**.

❗ Not "changed" — **increased**. Fingerprinting the counts catches 3 → 2, the
number going *down* because somebody deleted their account or withdrew, and
would email the member about less than they already ignored. And a count of zero
is never news whatever it was before: without that, a null on a signal that did
not exist when the row was written reads as `0 > -1` and re-notifies somebody
about nothing. Both were found by `digest.test.ts`, not by reading the code.

### What is deliberately not stored

No email address, no subject, no body, no rendered copy. The address is already
in `auth.users`; the body is reconstructible from the counts. Storing the
rendered email would turn `notification_deliveries` into a copy of members'
activity history in prose, which is a far more sensitive object than the three
integers it came from.

## Activation — the exact procedure

Nothing below has been done. Each step is reversible and the order matters.

1. **`supabase db dump --linked` first.** There is no PITR and no backups on
   this plan; the dump is the only way back.

2. **Apply the migrations.** `20261127100100` (moderation) sorts before
   `20261130100100` (this), so `db push` applies them in that order — which is
   correct, and the digest depends on nothing from moderation either way. The
   deferred payment migration `20261125110100` sorts *before* the newest remote
   migration, so a plain `db push` refuses until it is temporarily moved out of
   `supabase/migrations/`. Dry-run first and confirm the list is exactly what
   you intend. **Never `--include-all`, never `migration repair`.** See
   `docs/18-local-validation.md`.

   Applying is inert: nothing sends.

3. **Create a second Resend API key**, sending-only, named for the digest. Do
   not reuse the SMTP key.

4. **Set the function secrets:**
   ```
   supabase secrets set RESEND_DIGEST_API_KEY=re_…
   supabase secrets set ACTIVITY_DIGEST_CRON_SECRET=<32+ random bytes>
   supabase secrets set ERAYA_SITE_URL=https://eraya.app
   ```

5. **Deploy the function:** `supabase functions deploy activity-digest`.
   Still inert — the kill switch is shut.

6. **Dry run.** This is the step that replaces a staging environment:
   ```
   curl -X POST https://<project>.supabase.co/functions/v1/activity-digest \
     -H "x-digest-secret: <secret>" -H "Content-Type: application/json" \
     -d '{"dry_run": true}'
   ```
   A dry run claims nothing, sends nothing and records nothing, and returns the
   decision for every candidate. ❗ With the kill switch still `false` it
   returns `{"skipped":"disabled"}` — so to dry-run for real, open the switch
   *while the cron job is still inactive and nobody has opted in*, which is a
   state in which a real run would also send zero.

7. **Put the secret in Vault and set the url**, so the scheduler can call it:
   ```sql
   select vault.create_secret('<secret>', 'ACTIVITY_DIGEST_CRON_SECRET');
   update public.ops_config
      set value = '"https://<project>.supabase.co/functions/v1/activity-digest"'::jsonb
    where key = 'activity_digest_function_url';
   ```

8. **Decide the consent question.** Either leave the default closed and add an
   opt-in prompt members will actually see, or set
   `activity_digest_default_optin` to `true` **after** telling members the email
   exists. The second is a decision about people, not a configuration change.

9. **Open the switch, then enable the schedule.** In that order, so the first
   real run is one you triggered by hand and watched:
   ```sql
   update public.ops_config set value = 'true'::jsonb
    where key = 'activity_digest_enabled';
   update cron.job set active = true where jobname = 'activity-digest-daily';
   ```

### Stopping it

| What you want | How | Takes effect |
| --- | --- | --- |
| Stop today's and every future run | `update ops_config set value='false' where key='activity_digest_enabled'` | immediately, no deploy |
| Stop the schedule but keep manual runs | `update cron.job set active=false …` | immediately |
| Stop one member | they unsubscribe, or set their `activity_digest` to false | immediately |
| Revoke sending entirely | delete the digest key in Resend | immediately, and authentication is unaffected |

The kill switch is the one to reach for: it is checked before a single profile
is read, it needs no deploy, and it leaves everything else intact.

## Compatibility

**The Android app needs no change and gets none.** Email requires no client
code, which is the whole argument for doing email before push: it reaches every
member on every build, v0.1.4 included, where a push notification would need
`expo-notifications`, a config plugin and a new release that half the fleet
would never be told about.

The web gains two pages — `/unsubscribe` and `/api/unsubscribe` — and one panel
in Account → Settings. Nothing existing changes behaviour.

`interests_received_count()` is rewritten as a one-line delegation to
`interests_pending_for(auth.uid())`. Same name, same signature, same answer, so
both clients are unaffected — and the badge and the email are now literally the
same query rather than two queries that agree today.
