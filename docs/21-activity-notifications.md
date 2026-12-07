# The activity digest

One email a day, at most, telling a member something is waiting. What it is,
what it will not say, and exactly what has to be done to switch it on.

**The member pilot is LIVE as of 2026-12-01.** The schema is applied, both Edge
Functions are deployed, every credential is configured, `pg_cron` and `pg_net`
are installed, the bounce webhook is verified end to end against its real
signing secret, and one schedule fires daily at 04:30 UTC (10:00 IST). What
bounds it is the consent default and the caps, not a switch.

| Gate | State |
| --- | --- |
| `20261130100100` + `20261201100100` | **applied** — 74 migrations |
| `activity-digest`, `resend-webhook` | **deployed** |
| Function secrets, Vault entries, function url | **configured** |
| `pg_cron` 1.6.4, `pg_net` 0.20.4 | **installed** |
| Resend bounce webhook | **created by the owner, signing secret set** |
| `activity_digest_enabled` | **true** — the kill switch, open |
| `moderation_reminder_enabled` | **false** — deliberately still shut |
| `activity_digest_default_optin` | **false** — only the 2 members who opted in are eligible |
| The `pg_cron` schedule | **`activity-digest-daily`, `30 4 * * *`, active** |
| Provider suppression list | **reconciled** — 5 addresses, matching Resend exactly |

Every gate has to be opened deliberately and each is a different decision.

Rehearsed end to end on a local stack built to match production: 71 migrations,
then 73. See §1 of the runtime results in the consolidated report.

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
readable by the member it belongs to** — the grants give `authenticated` SELECT
on the preference columns only. A token a client can read ends up in a network
log, a crash report and an analytics payload, and the member has no use for it.

### ❗ A member writes nothing directly

`authenticated` holds **no INSERT and no UPDATE** on `notification_settings`.
The two writes a member may make are `set_activity_digest(boolean)` and
`dismiss_digest_prompt()`, both security definer, both taking the id from the
session.

This is a correction, and the reason is measured. The first version granted
INSERT and UPDATE on the preference columns and let the client upsert. PostgREST
turns an upsert into `on conflict (profile_id) do update set profile_id = ...,
activity_digest = ...`, and assigning `profile_id` needs UPDATE privilege on
that column. A member does not have it, so **every attempt to save a preference
answered `42501 permission denied` and nobody could opt in** — while typecheck,
lint, 191 unit tests and 87 structural invariants were all green over it. Found
by `npm run digest:local`.

Granting UPDATE on `profile_id` would have fixed it and was the wrong fix: it
makes "move my row onto somebody else's id" something the grant permits and only
the policy's `with check` refuses, which is one layer of defence where there
were two.

`dismiss_digest_prompt` deliberately cannot touch `activity_digest`, so the
difference between dismissing the prompt and declining the email is held by the
function signature rather than by a caller remembering it.

`unsubscribe_by_token` answers **true for an unknown token as well as an
honoured one**. A distinguishable answer would turn the link into an oracle for
testing whether an account exists.

## Sending limits, verified rather than assumed

❗ **The production Resend key is a send-only restricted key.** `GET /domains`,
`GET /api-keys` and `GET /emails` all answer
`401 restricted_api_key: This API key is restricted to only send emails`. So the
account's plan and quota cannot be read from this machine.

**The owner has since confirmed them in the dashboard**, which is what turns
the figures below from published-tier guesses into the account's actual limits:

| | |
| --- | --- |
| Transactional allowance | **100 / day**, **3,000 / month** |
| API rate limit | **10 requests / second** |
| Pay-as-you-go | **disabled** — overage is refused, not billed |
| Subscription cost | **₹0** |

Pay-as-you-go being off is the one that changes the shape of the risk. There is
no bill to run up; what happens at 100 is that the next send is **refused** —
and the sends Eraya cannot afford to have refused are sign-in links.

What *was* measured, from `auth_events.email_auth_requested` — the one auth
event that costs a Resend send (Google sends nothing, phone codes go to MSG91):

| | |
| --- | --- |
| September / October / November | 48 / 60 / 39 |
| Busiest day in the product's history | **59** (2026-10-31) |
| Busiest day in the last 30 | **15** |

**The daily limit is the binding one, not the monthly.** 95 digests plus an
ordinary auth day exceeds 100 in a day while using a thirtieth of the month —
and the thing that fails is a sign-in link. A member who misses a digest has
lost nothing they knew about; a member who cannot receive a sign-in link cannot
use Eraya at all.

Hence, in `ops_config`:

| Key | Value | Why |
| --- | --- | --- |
| `activity_digest_daily_cap` | **30** | our own ceiling, across every kind |
| `activity_digest_member_daily_cap` | **5** | the pilot: member digests only |
| `activity_digest_monthly_cap` | **900** | our own monthly ceiling |
| `activity_digest_auth_reserve_daily` | **70** | held back for sign-in, never spent on notifications |
| `activity_digest_provider_daily_limit` | 100 | what the account will accept |
| `activity_digest_provider_monthly_limit` | 3000 | ditto |
| `activity_digest_sends_per_second` | 2 | **a fifth of the measured 10/s**, deliberately |
| `activity_digest_max_attempts` | 2 | a digest is not worth retrying hard |

All are deliberately low — a floor to grow from after the first real send, not
an estimate of demand. `remainingBudget` takes the **smallest** of our daily
cap, our monthly cap and what the provider will still accept once the reserve
and authentication's measured spend are subtracted.

### ❗ The reserve is a reservation we make, not one Resend honours

70 of the 100 is held back for authentication. That is a number this code
subtracts from its own allowance — **Resend knows nothing about it.** There is
no separate auth quota: both kinds come out of the same 100, and the only thing
protecting a sign-in link is that the digest refuses to spend past 30. Nothing
stops authentication itself using 90 on a busy day, and on that day
`remainingBudget` returns a small number because it subtracts auth's *measured*
spend as well as the reserve.

Which means the real daily figure is **30 minus whatever authentication has
already used**, not a flat 30. That is the safe direction and is not a bug to
be fixed.

### Five a day, without silencing the moderator queue

`activity_digest_member_daily_cap` is the pilot, and it exists as a second
ceiling rather than a lower shared one for a specific reason. Setting
`activity_digest_daily_cap` to 5 would also silence the moderator reminder: the
member digest runs first in the same invocation and would take the whole
allowance before the reminder asked for any of it. Moderation is live, a new
photograph is invisible until a person approves it, and nothing else tells that
person one has arrived.

So the member digest is bounded by 5, everything is bounded by 30, and each
claim is told the **shared** ceiling so the reminder is never refused by a
limit meant for member email. Raising the pilot is one `update` with no deploy.

**A separate Resend key**, `RESEND_DIGEST_API_KEY`, never the one Supabase Auth
uses for SMTP. Two keys means the digest can be revoked in one click without
touching authentication, and a digest that misbehaves gets its own key throttled
rather than the front door's.

## How it runs

```
pg_cron (02:30 UTC = 08:00 IST; created by the runbook, not the migration)
  └─ pg_net POST → /functions/v1/activity-digest
       headers: Authorization: Bearer <publishable key>  ← the GATEWAY's gate
                x-digest-secret: <cron secret>     ← the function's gate
       └─ runDigest(ports)
            1. ops_config.activity_digest_enabled false?  → stop, read nothing
            2. shared budget = min(our caps, provider limit − auth reserve − auth spend)
               member budget = min(shared, member cap − digests sent today)
            3. activity_digest_candidates(limit)   ← consent, safety, CONFIRMED
                                                     address, not suppressed
            4. per member: decideDigest → CLAIM (shared cap enforced in SQL) →
                             address → confirmed? → suppressed? → send → finish
       └─ runModerationReminder(ports)   ← its own switch, the same shared budget

Resend  ──→ /functions/v1/resend-webhook   headers: svix-id / -timestamp / -signature
       └─ verify signature over the RAW body, inside a 5-minute window
       └─ email.bounced (Permanent) or email.complained
            → suppress_notification_email()  ← the only way a bounce is learned
```

### ❗ Two headers on the scheduled call, and the first is not optional

Supabase's gateway checks a JWT **before** `index.ts` runs, and `verify_jwt`
defaults to true. The first version of this runbook sent `x-digest-secret`
alone, so the gateway answered **401 `UNAUTHORIZED_NO_AUTH_HEADER`** and the
function never ran. Measured, both ways: secret alone → 401 from the gateway;
publishable key with no secret → 403 from the function; both → 200.

That failure is invisible by construction. A digest that sends nothing looks
exactly like a quiet day, so the only evidence would have been a 401 in a log
nobody reads.

**The fix is the header, not `verify_jwt = false`.** Those look
interchangeable. Turning verification off removes a gate in order to repair a
missing header, and would leave a function that reads every member's activity
and spends the allowance sign-in depends on reachable by anyone on the internet
behind nothing but a guessed secret. The publishable key is public by design — it
ships in every client bundle — so sending it costs nothing and keeping the gate
is free. `supabase/config.toml` now states `verify_jwt = true` for
`activity-digest` out loud, so a plain `functions deploy` does the right thing.

`npm run digest:serve` now serves **without** `--no-verify-jwt` for the same
reason: a harness more permissive than production cannot see a gate production
has. That flag is what let 34 of 34 assertions pass while the schedule was
dead.

### ❗ The cap is enforced in the database, not in the worker

A worker reads the day's usage once and computes a budget. Two workers starting
in the same second compute the **same** budget and would between them send twice
it — and the per-member unique index does not help, because those are different
members. The limit whose entire job is to protect the Resend allowance that
sign-in email depends on would be the one thing concurrency broke.

So `claim_digest_slot` takes the day's absolute ceiling, counts today's
non-`skipped` rows **across every kind** while holding an advisory lock on the
UTC day, and refuses the claim that would exceed it. The worker's own
arithmetic is advisory; this is what makes the ceiling true. Proved with twelve
concurrent claims for one member (exactly one wins) and six concurrent claims
against a cap of three (exactly three granted).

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

### Not twice for the same news — and the case a count cannot see

The decision is made on **arrival time**, against the moment the last digest
actually went out. `interests_pending_since`, `new_connections_for` and
`unread_conversations_since` each return only what arrived after that
watermark; the totals are still carried, because they are what the email
reports, but they are not what it is sent for.

Two earlier versions got this wrong, and both wrong answers are worth keeping:

❌ **"Have the counts changed?"** catches 3 → 2 — the number going *down*
because somebody left — and emails the member about less than they already
ignored.

❌ **"Have the counts increased?"** fixes that and still misses this: a member
is told three people are interested; one of the three deletes their account; a
fourth, different person arrives. The total is three again, nothing has
increased, and somebody genuinely waiting is never mentioned. **A count has no
identity**, so no arithmetic on it can tell "the same three" from "two of those
and someone new".

✅ Arrival time can. The replacement arrived after the watermark, so it is
fresh, and the digest goes. Asserted at both levels: `digest.test.ts` for the
decision, and `npm run digest:local` end to end — withdraw one of three, add a
fourth, and the total reads 3 with 1 fresh.

The fresh counts honour every exclusion the totals do. `digest-invariants.mjs`
compares the two predicate sets term by term and fails if they diverge.

### What is deliberately not stored

No email address, no subject, no body, no rendered copy. The address is already
in `auth.users`; the body is reconstructible from the counts. Storing the
rendered email would turn `notification_deliveries` into a copy of members'
activity history in prose, which is a far more sensitive object than the three
integers it came from.

## Activation — the exact procedure

Steps 2, 3, 5, 6, 6b and 8 are **done** as of 2026-12-01. Step 4 is done with
the wrong key — see its own note. Step 7 is done in the only form available
while the switch is shut: both headers were accepted and the function answered
`200 {"digest":{"skipped":"disabled"}}`, once over HTTPS by hand and once
through `net.http_post` reading both credentials from Vault, which is the
scheduled call itself minus the schedule. Steps 9, 10 and 11 are **not** done,
and nor is 7b. Each step is reversible except where it says otherwise, and the
order matters.

### 1. Take a logical backup first

There is no PITR and no platform backup on this plan, so this is the only way
back.

```sh
supabase db dump --linked --file "eraya-$(date +%Y%m%d-%H%M)-pre-digest.sql"
supabase db dump --linked --data-only --file "eraya-$(date +%Y%m%d-%H%M)-pre-digest-data.sql"
```

Keep both off this machine. Verify the dump by **restoring it into a local
stack**, never by reading it:

```sh
npx supabase stop --no-backup && npx supabase start
docker exec -i supabase_db_eraya psql -U postgres < eraya-...-pre-digest.sql
docker exec supabase_db_eraya psql -U postgres -c "select count(*) from public.profiles;"
```

❗ **Restoring a dump over live production is not a routine rollback.** It is a
last resort for a catastrophe, and it discards every row written since the dump
was taken — registrations, interests, messages, payments. At 61 registrations a
week that is hours of real members' work. The rollback for this feature is a
switch (§Stopping it), not a restore. The dump exists for the case where the
database is damaged, not for the case where the feature misbehaves.

### 2. Apply the migrations

`20261127100100` (moderation) sorts before `20261130100100` (this), so
`db push` applies them in that order, which is correct. The deferred payment
migration `20261125110100` sorts *before* the newest remote migration, so a
plain `db push` refuses until it is temporarily moved out of
`supabase/migrations/`.

```sh
mv supabase/migrations/20261125110100_payment_mode_and_commercial_gate.sql /tmp/
npx supabase db push --linked --dry-run     # must name exactly the two intended
npx supabase db push --linked
mv /tmp/20261125110100_payment_mode_and_commercial_gate.sql supabase/migrations/
```

**Never `--include-all`, never `migration repair`.** See
`docs/18-local-validation.md`.

Applying was inert at the time: no schedule existed, both switches were shut,
nothing sent. (Done 2026-12-01. The pilot has since been activated — see the
table at the top for the state now.)

### 3. Create the extensions, outside a transaction

❗ **Not in the migration, and this is why.** The first version ran
`create extension pg_cron` and then queried `cron.job` forty statements later.
Rehearsed against a local stack it failed:

```
ERROR: permission denied for table job (SQLSTATE 42501)
```

`cron.job` is owned by `supabase_admin` and the grants that let `postgres`
read it are applied out of band — not inside the transaction that created the
extension. Creating it outside a transaction and querying it afterwards works;
doing both in one migration does not. Measured both ways.

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;
```

Both are free on every Supabase plan. Run them from the SQL editor (each
statement on its own), or enable them from Database → Extensions. Installed in
production on 2026-12-01: `pg_cron` 1.6.4, `pg_net` 0.20.4, and `cron.job`
reads cleanly afterwards.

❗ **`pg_net` arrives with `EXECUTE` granted to `PUBLIC`,** which `anon` and
`authenticated` inherit — on `net.http_post` and on `net.http_request_queue`,
which carries the request **headers**, the scheduler's secret among them. It is
not reachable today: PostgREST answers `PGRST106 Invalid schema: net` because
only `public` and `graphql_public` are exposed, and the queue row is deleted as
soon as the worker collects the response (measured: the queue was empty three
seconds after the call). It also cannot be tightened from here — those objects
are owned by `supabase_admin`, so a `revoke` issued as `postgres` warns and
changes nothing. Worth knowing before anybody adds `net` to the exposed schemas,
and worth asking Supabase about if this ever matters more than it does now.

### 4. Create the second Resend key

Sending-only, named for the digest. **Do not reuse the SMTP key** — see
§Sending limits.

❗ **Not done, and `RESEND_DIGEST_API_KEY` currently holds the SMTP key.** The
key was reused on 2026-12-01 so that configuration could be completed without a
dashboard session, and the reason not to reuse it still stands: one key means
revoking the digest also revokes every sign-in link. Creating the second key and
running the one `secrets set` below replaces it with no deploy and no code
change, and should be done before any schedule exists.

### 5. Set the function secrets

```sh
supabase secrets set RESEND_DIGEST_API_KEY=re_...
supabase secrets set ACTIVITY_DIGEST_CRON_SECRET="$(openssl rand -hex 32)"
supabase secrets set ERAYA_SITE_URL=https://eraya.app
# The bounce webhook's signing secret, from Resend → Webhooks (step 6b).
supabase secrets set RESEND_WEBHOOK_SECRET=whsec_...
```

Leave `RESEND_API_BASE` **unset**. It exists only so the local probe can point
delivery at a mock, and it defaults to Resend — so forgetting it cannot redirect
production mail anywhere unintended.

❗ **Secrets, never `ops_config` and never a migration.** `supabase secrets set`
is the only place any of these values is written. A migration is in version
control for ever and `ops_config` is readable by anything holding the service
role; neither is a place for a signing key. The cron job reads what it needs
from **Vault** (step 8), which is the same rule applied inside the database.

### 6. Deploy both functions

```sh
supabase functions deploy activity-digest
supabase functions deploy resend-webhook
```

No `--no-verify-jwt` on either: `supabase/config.toml` states the setting per
function — `true` for the digest, `false` for the webhook, which Resend calls
with no Supabase session.

Deploying was inert at the time: both switches were shut, and the webhook can
only ever *reduce* who is emailed. (Done 2026-12-01.)

❗ `resend-webhook` needs **redeploying** once
[PR #177](https://github.com/Rahul9046/Project-phoenix/pull/177) merges. The
deployed copy subscribes to `email.suppressed` and discards it; that PR adds the
branch, and nothing takes effect until the function is deployed again.

### 6b. Point Resend's webhook at it

In Resend → Webhooks, add an endpoint:

```
https://<project>.supabase.co/functions/v1/resend-webhook
```

Subscribe to **`email.bounced`** and **`email.complained`** and nothing else.
Copy the signing secret (`whsec_…`) into `RESEND_WEBHOOK_SECRET` above.

❗ **`email.suppressed` is subscribed but NOT handled.** The endpoint listens
for `email.bounced`, `email.complained` **and `email.suppressed`**, and
`suppressionsFromResendEvent` reads only the first two — the third is answered
200 and discarded. Resend fires it "whenever the email is suppressed by Resend",
which is the one signal available when the provider's list and Eraya's have
diverged: the send is swallowed, no bounce ever follows, and nothing here
learns. It is a backstop rather than the primary path (a first-time hard bounce
still arrives as `email.bounced`), and the two lists were reconciled by hand on
2026-12-01 so they agree today. Closed by
[PR #177](https://github.com/Rahul9046/Project-phoenix/pull/177), which adds the
branch and four regression tests. **The deployed function still discards the
event** until that PR merges and `resend-webhook` is redeployed.

❗ **Until this exists, a hard bounce is never learned.** A bounce is
asynchronous — the send returns 200 and the rejection arrives minutes later
from the recipient's own server — and the digest key cannot read Resend's own
suppression list. Without the endpoint, the only suppression Eraya can record
is the narrow case where the *send response itself* names the recipient, and a
dead address would be written to every morning for ever.

Other event types are accepted and ignored, so subscribing to more is harmless
— just pointless.

### 7. Dry run, by hand

```sh
curl -X POST https://<project>.supabase.co/functions/v1/activity-digest \
  -H "Authorization: Bearer <publishable key>" \
  -H "x-digest-secret: <secret>" -H "Content-Type: application/json" \
  -d '{"dry_run": true}'
```

❗ **Both headers.** Without the `Authorization` one this answers
`401 UNAUTHORIZED_NO_AUTH_HEADER` from the gateway and the function never runs
— which is exactly how the schedule was dead. The publishable key is the one
in `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_…`); it is public by
design.

❗ **There is no `NEXT_PUBLIC_SUPABASE_ANON_KEY` in this project**, and no
legacy anon key either. An earlier version of this runbook named one, and a
harness that read it sent an **empty** credential — which answers 401 exactly
as a refused valid one does. A credential check that silently sends nothing
confirms whatever you already believed.

A dry run claims nothing, sends nothing and records nothing, and reports the
decision for every candidate.

❗ With the kill switch `false` this answers `{"digest":{"skipped":"disabled"}}`.

That advice no longer applies as written: a schedule now exists and two members
have opted in, so there is no longer a state in which opening the switch is
guaranteed to send zero. To dry-run against the live configuration, leave the
switch alone and send `{"dry_run": true}` — it claims nothing, records nothing
and sends nothing whatever the switch says. To rehearse a real send to one
address, use step 7b.

### 7b. The first real send, to one address, by hand

❗ **A cap of one is not recipient isolation.** Two members have opted in. The
candidate query orders by profile id and `640c2add` sorts before the owner's
`ab998148`, so `activity_digest_member_daily_cap = 1` would send the single
allowed email to the *other* member and none to the owner. The cap bounds how
many; it says nothing about who.

❗ **It was not used on 2026-12-01, and the reason is a real constraint.** A
reservation *is* a consumed slot: the member it is taken for cannot receive a
digest that day. The owner ruled that out — no other member's preferences
modified and no other member's allowance consumed — so the first real send
instead relied on a *checked precondition*: the other opted-in member had
nothing waiting, so `decideDigest` excluded her by her own activity and no row
was written for her at all. That worked, and it is weaker: it holds only for as
long as the check holds, which is seconds, and it stops being available the
moment another opted-in member has something waiting. Both options are below;
the choice is between a guarantee that costs somebody a slot and a check that
costs nobody anything.

The guarantee, for when a precondition is not available:

What isolates is the mechanism that already stops a member being emailed
twice in a day. `activity_digest_candidates` excludes anybody holding an
`activity_digest` row for today whatever its status, so reserving today's slot
for everyone except the owner removes them from the candidate set before the
worker reads it — no address resolved, no decision taken, no send attempted.
Marked `skipped`, the reservation does not spend the daily cap either, because
`claim_digest_slot` counts `status <> 'skipped'`.

All four statements, then the send, in one sitting — the reservation is keyed
to the **UTC day**, so it must not straddle midnight UTC:

```sql
-- 1. Reserve today's slot for every candidate who is not the owner.
select public.claim_digest_slot(c.profile_id, 'activity_digest', 1000) as reserved
  from public.activity_digest_candidates(200) c
 where c.profile_id <> (select id from auth.users where email = 'rahul@eraya.app');

-- 2. Mark each reservation skipped, so it blocks the send without spending
--    the day's cap. A separate statement, deliberately: a reservation written
--    by a volatile function in one statement is not visible to the rest of
--    that same statement, so folding these two into a CTE silently updates
--    nothing.
update public.notification_deliveries
   set status = 'skipped',
       failure_reason = 'owner_only_test_isolation',
       completed_at = now()
 where digest_date = (now() at time zone 'utc')::date
   and kind = 'activity_digest'
   and status = 'claimed'
   and profile_id <> (select id from auth.users where email = 'rahul@eraya.app');

-- 3. The gate. This must return exactly one row, reading `true`.
select c.profile_id = (select id from auth.users where email = 'rahul@eraya.app')
         as is_the_owner
  from public.activity_digest_candidates(200) c;

-- 4. Only then, open the switch.
update public.ops_config set value = 'true'::jsonb
 where key = 'activity_digest_enabled';
```

If step 3 returns anything other than a single `true`, **stop and leave the
switch shut**: somebody opted in between the reservation and the gate.

```sh
curl -X POST https://<project>.supabase.co/functions/v1/activity-digest \
  -H "Authorization: Bearer <publishable key>" \
  -H "x-digest-secret: <secret>" \
  -H "Content-Type: application/json" -d '{}'
```

Then shut it again in the same sitting, and read what happened:

```sql
update public.ops_config set value = 'false'::jsonb
 where key = 'activity_digest_enabled';

select profile_id, kind, status, failure_reason, provider_message_id,
       interests_notified, matches_notified, unread_notified
  from public.notification_deliveries
 where digest_date = (now() at time zone 'utc')::date
 order by id;
```

One `sent` row for the owner with a `provider_message_id`, and one `skipped`
row per reserved member reading `owner_only_test_isolation`. Anything else —
especially a second `sent` row — means the isolation did not hold and is worth
understanding before the switch is opened again.

### 8. Put the secret in Vault and set the url

```sql
select vault.create_secret('<secret>', 'ACTIVITY_DIGEST_CRON_SECRET');
-- The gateway's gate needs a JWT, so the scheduler needs one to send.
select vault.create_secret('<publishable key>', 'ERAYA_PUBLISHABLE_KEY');

update public.ops_config
   set value = '"https://<project>.supabase.co/functions/v1/activity-digest"'::jsonb
 where key = 'activity_digest_function_url';
```

Both in Vault rather than inline in the job body. The publishable key is public and
would be harmless written in the clear, but a job that reads both the same way
has one rule instead of two — and with either secret absent the header is empty
and the call is refused, which is the safe direction.

### 9. Decide the consent question

Either leave the default closed and rely on the opt-in prompt members now see
at the end of onboarding and on the signed-in home, or set
`activity_digest_default_optin` to `true` **after** telling members the email
exists. The first needs no further decision; the second is a decision about
people, not a configuration change.

### 10. Open the switch, then create the schedule

In that order, so the first real run is one that was triggered by hand and
watched.

```sql
update public.ops_config set value = 'true'::jsonb
 where key = 'activity_digest_enabled';
```

```sql
select cron.schedule(
  'activity-digest-daily',
  '30 2 * * *',
  $job$
  select net.http_post(
    url := (select value #>> '{}' from public.ops_config
             where key = 'activity_digest_function_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      -- ❗ The gateway's gate. Without this the call is 401 and the function
      -- never runs -- see "Two headers on the scheduled call" above.
      'Authorization',
      'Bearer ' || coalesce((select decrypted_secret from vault.decrypted_secrets
                              where name = 'ERAYA_PUBLISHABLE_KEY'), ''),
      -- The function's own gate: this is what says "I am the scheduler".
      'x-digest-secret',
      coalesce((select decrypted_secret from vault.decrypted_secrets
                 where name = 'ACTIVITY_DIGEST_CRON_SECRET'), '')
    ),
    body := '{"source":"pg_cron"}'::jsonb,
    timeout_milliseconds := 55000
  );
  $job$
);
```

With either Vault secret absent the corresponding header is empty and the call
is refused — 401 for the missing JWT, 403 for the missing secret. With the url
null, `net.http_post` fails rather than calling something unintended.

**Confirm the first firing actually reached the function**, because a 401 looks
identical to a quiet day:

```sql
select status_code, content::text
  from net._http_response
 order by created desc limit 3;
```

200 is the answer. A 401 means the `Authorization` header is missing or the
Vault secret is empty; a 403 means `x-digest-secret` is.

### 11. The moderator reminder, separately

Only once content moderation is actually switched on and somebody is working the
queue.

```sql
-- The moderator must be in the allowlist already.
update public.notification_settings set moderation_reminder = true
 where profile_id = (select id from auth.users where email = 'rahul@eraya.app');

update public.ops_config set value = 'true'::jsonb
 where key = 'moderation_reminder_enabled';
```

`moderation_reminder` is **not** member-writable, deliberately: being a
moderator is an arrangement the operator makes, so enrolling is a service-role
act and nobody can subscribe themselves to an operational notification.

### Stopping it

| What you want | How | Takes effect |
| --- | --- | --- |
| Stop today's and every future run | `update ops_config set value='false' where key='activity_digest_enabled'` | immediately, no deploy |
| Stop the schedule but keep manual runs | `update cron.job set active=false …` | immediately |
| Stop one member | they unsubscribe, or set their `activity_digest` to false | immediately |
| Stop member digests but keep the moderator reminder | `update ops_config set value='0' where key='activity_digest_member_daily_cap'` | immediately, no deploy |
| Revoke sending entirely | delete the **Eraya Activity Notifications** key in Resend | immediately, and authentication is unaffected |
| Stop the moderator reminder only | `update ops_config set value='false' where key='moderation_reminder_enabled'` | immediately |
| Stop the schedule for good | `select cron.unschedule('activity-digest-daily');` | immediately |

The kill switch is the one to reach for: it is checked before a single profile
is read, it needs no deploy, and it leaves everything else intact.

**The emergency stop, in one statement**, from the Supabase SQL editor:

```sql
update public.ops_config set value = 'false'::jsonb
 where key = 'activity_digest_enabled';
```

That is enough on its own. The schedule keeps firing, the function keeps
answering, and `runDigest` returns `{"skipped":"disabled"}` without reading a
profile or spending a provider request. Disabling the cron job as well is
optional tidiness, not part of stopping the email.

### Recovery, in order of what it costs

1. **A switch.** Covers every case where the feature is behaving wrongly:
   sending too much, sending to the wrong people, failing noisily. No deploy, no
   migration, nothing lost.
2. **Revoke the Resend key.** Covers the provider being the problem. Sign-in
   email is unaffected because it holds a different key.
3. **Drop the schedule.** `select cron.unschedule('activity-digest-daily');`
   Leaves manual runs possible.
4. **A forward migration.** The schema is additive — new tables, new columns,
   new functions — so there is no `down`. Undoing a column means writing a new
   migration that drops it, which is a deliberate change rather than a revert.
5. **❗ Restoring the dump.** Last resort, for a damaged database and nothing
   else. It is **not a routine rollback**: it discards every row written since
   the dump, and at 61 registrations a week that is hours of real members' work
   gone. If this is ever being considered, stop and take a fresh dump of the
   damaged state first — a bad database that still has today's rows in it is
   worth more than a clean one that does not.

## Compatibility

**Email requires no client code to be DELIVERED**, which is the whole argument
for doing email before push: it reaches every member on every build, v0.1.4
included, where a push notification would need `expo-notifications`, a config
plugin and a new release that half the fleet would never be told about.

### ❗ 2026-12-07: "the Android app needs no change" was the most expensive
### sentence in this document

It said the app needed no change and got none. That was true of **delivery** and
false of **consent**, and the gap cost the whole feature.

Read on production 2026-12-06, five days after the pilot went live:

| | |
| --- | --- |
| Cron runs | succeeded every day |
| **Deliveries, all time** | **1** |
| Onboarded members with no recorded answer | **88 of 103 (85.4%)** |
| Members with at least one unanswered positive interest | 29 |
| …of whom could be emailed | **1** |

The other 28 could not be emailed for one reason: nobody had asked them.
`activity_digest_default_optin` is false and stays false, so a member who is
never asked is never emailed — which is the right default and is also why the
asking is the feature. The prompt existed in two places, both web-only; the
app's Settings screen rendered an honest "not built yet" card; and roughly half
of all sessions come from Android.

**So the channel was built, deployed, scheduled, free, and being used once.**

### What the app has now

| Surface | File |
| --- | --- |
| The opt-in card, on the signed-in home | `app/(tabs)/home.tsx` |
| The same card, at the end of onboarding | `app/onboarding/welcome.tsx` |
| A row in You → Settings | `app/you/settings.tsx` |
| The preference screen behind it | `app/you/notifications.tsx` |
| The data layer, mirroring the website's | `src/features/account/notifications.ts` |

Every rule the website keeps, the app keeps, because they are reading and
writing **one column** and neither owns the meaning:

- **Nothing preselected.** Two buttons, neither chosen. Two explicit choices
  rather than a `Switch`, because a switch has no way to look un-answered — an
  off switch is a claim about a decision the member has not made.
- **Declining and dismissing stay different.** "No thanks" writes
  `activity_digest = false`. The close control writes
  `digest_prompt_dismissed_at` and leaves the preference NULL. The distinction
  is held by `dismiss_digest_prompt`, which cannot touch the preference at all.
- **Asked once, then never again, on either client.** The gate is
  `preference === null && !promptDismissed`, read from Postgres — so an answer
  given on the website silences the card in the app, and a member who
  unsubscribed from an email footer is never asked again by a prompt.
- **Nothing is defaulted in and nothing is backfilled.** No existing preference
  is read, rewritten or inferred.
- **The caps are untouched**, and verified against production on 2026-12-07:
  `activity_digest_daily_cap` **30**, `activity_digest_member_daily_cap` **5**,
  `activity_digest_default_optin` **false**. The suppression list, the
  `activity_digest_enabled` switch and the schedule are all server-side and this
  milestone contains no statement that writes any of them.

  ❗ **5 is five PEOPLE a day, not five emails per person.** The pilot cap is a
  count of member-digest recipients across the whole product per UTC day: the
  worker reads `digest_sent_count_for_kind('activity_digest')`, which counts the
  day's digest sends across everybody, and spends
  `min(shared budget, member cap − digests already sent today)`. So the ceiling
  is five members receiving one digest each. Read the other way round — as a
  per-member allowance — it would suggest the pilot can reach the whole opted-in
  population, which is the opposite of what it does. (A member cannot receive two
  in a day regardless: `activity_digest_candidates` only returns somebody who has
  unseen activity and no send claimed today.)

  ❗ Adding the opt-in SURFACE is not widening the pilot — but a real opted-in
  population is now possible for the first time, so the cap should be revisited
  **consciously and separately**.

`set_activity_digest` rather than an upsert, for the privilege reason recorded
in `eraya-postgrest-upsert-needs-pk-update`: `.upsert()` makes PostgREST assign
`profile_id` in the conflict clause, a member has no UPDATE privilege on it, and
every save answers `42501`. Typecheck, lint and the unit tests were all green
over that on the website.

### The window where the app has no table

On the web the gap between a merge and a migration is days. On Android it is
longer and the other way round: a build is published once and then lives on
people's phones, so a version of the app can be running against a database that
predates it and, far more often, one that is ahead of it. The behaviour is
identical either way — `available: false`, render nothing — and the Settings row
itself is not drawn until the schema has answered, so there is never a row
leading to a screen whose writes cannot land.

The web gains two pages — `/unsubscribe` and `/api/unsubscribe` — one panel in
Account → Settings, and a dismissible opt-in prompt on the signed-in home and at
the end of onboarding. Nothing existing changes behaviour.

### ❗ The deploy happens before the migration

Merging deploys the website immediately; the migration is applied separately and
later. For a window measured in days the table does not exist, and every query
against it answers `PGRST205 Could not find the table ... in the schema cache`.

So `readDigestSettings()` treats "the schema is not here yet" as its own answer
and the UI renders **nothing**: no preference panel, no prompt. Verified in a
browser against a 71-migration local stack with a real session — Account →
Settings shows email, member-since, language, log-out and delete-account, with
no notification panel and no console error.

The first version collapsed that case into `null`, which rendered the panel with
neither option selected — a live control whose buttons could not write. A member
would press it, nothing would happen, and the product would look broken for a
reason they could not possibly guess.

`interests_received_count()` is rewritten as a one-line delegation to
`interests_pending_for(auth.uid())`. Same name, same signature, same answer, so
both clients are unaffected — and the badge and the email are now literally the
same query rather than two queries that agree today.
