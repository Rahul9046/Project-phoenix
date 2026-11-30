# Moderation and analytics

Two things that had the same shape of problem: a member could report somebody
and nothing read the row, and the product could take money but could not say how
many people got close. Both were writes with no reader.

## Moderation

### Who can moderate

An allowlist of email addresses, held in `ops_config` under the key
`moderation_admins`, and read by `public.is_moderator()`. The function compares
the lower-cased, trimmed `email` claim from the session against that list.

Adding or removing a moderator is an update to that one row. It is not a role,
not a column on `profiles`, and not an environment variable — so nobody has to
deploy anything to take somebody's access away, and a moderator's access does
not survive in a build artefact after it is revoked.

```sql
update public.ops_config
   set value = '["tech@eraya.app", "rahul@eraya.app"]'::jsonb
 where key = 'moderation_admins';
```

### The queue

`/admin/reports` on the web. It is not linked from anywhere, not in the
signed-in shell, and carries `robots: { index: false }`.

`requireModerator()` answers with a **404, not a 403**. A 403 tells whoever is
probing that the page exists and that they merely lack the rank; a 404 tells
them nothing. The page is reached by typing the address.

Three actions, and deliberately no fourth:

| Action | What it does |
| --- | --- |
| Dismiss | Marks the report resolved. The member is unaffected. Reversible in the sense that matters — the report stays readable under "Resolved". |
| Suspend | The member stops appearing in discovery and cannot express interest or send messages. Their account and data stay. Asks for confirmation first. |
| Restore | Undoes a suspension. |

There is no "Warn" button, because there is nothing that sends a warning. A
control that does not do what its label says is worse than a missing feature.

There is no "Remove account" button either, and that one is a gap rather than a
decision: removal is real but is carried out by hand in the Supabase dashboard.
`/child-safety` says so in those words, and `docs/17-child-safety.md` §6 has the
order to do it in — which matters, because removing an account before
`20261101100300` was deployed destroyed the reports that justified it.

### Child safety reports come first

Added 2026-11-01. `/child-safety` had been telling the public that "a child
safety report is the highest priority thing in the queue" while
`admin_list_reports` ordered by open-ness and then by age — so a report that
somebody is a child sat between two reports about unwanted promotion.

Two things now make the claim true:

- **`csae`** is a report category in its own right (`20261101100100`), offered
  first in both clients. Before it, the published page had to tell people to
  choose "Under 18" or "Threats or safety concern" instead.
- **`admin_list_reports` returns `is_child_safety`** and sorts on it
  (`20261101100200`). The order is four clauses — open-and-child-safety, then
  open, then child-safety, then newest — because "child safety first" alone
  would float a dismissed CSAE report above an open harassment report filed this
  morning. Priority is about what needs doing.

**The category pair lives in two places on purpose, and they must agree:**
`reason_code in ('csae', 'underage')` in the database, and `CSAE_REASONS` in
`packages/i18n/src/report.ts` for the clients. The database decides the queue;
the shared constant decides which reasons show the emergency notice. A report
filed as `safety_threat` is not sorted as child safety even if its description
describes a child — `docs/17` §3 tells the operator to read for that.

### Reports outlive the accounts they were about

`member_reports` cascades from `profiles`, which cascades from `auth.users`. So
deleting an account used to delete every report filed about it — and
`delete_my_account()` has no guard, so **a member who had been reported could
erase the reports about them by pressing a button in the product.** Every other
deletion route did the same: the dashboard, the admin API, `demo:remove`, and
the probes.

`20261101100300` fixes it with a `before delete` trigger on `profiles` that
copies the rows into `member_reports_archive` on the way past. Both directions:
reports about the departing member and reports they filed, because a report with
no reporter is still evidence about the person reported.

Three things worth knowing before touching it:

- **It is `before delete`, not `after`.** Referential actions run as AFTER
  triggers on the referenced table, so BEFORE DELETE on `profiles` is the only
  point at which `member_reports` is still populated.
- **A trigger on this table has broken account deletion before.**
  `20260920120100` added an AFTER DELETE trigger for photographs and deletion
  started answering "Database error deleting user" with a 500, because a raise
  inside the cascade takes the transaction with it; it was backed out one
  migration later. So the archive table has **no constraint that can fail** — no
  foreign keys, no NOT NULLs beyond the primary key, and the insert carries
  `on conflict do nothing`. There is deliberately **no exception handler**: a
  silent failure here loses the evidence the thing exists to preserve, which is
  the `record_product_event` trap described further down this document.
- **Deletion is never refused.** Not while suspended, not while a report is
  open. The investigation record survives instead of the member's right being
  taken away.

Reading the archive is a fourth view on `/admin/reports` — "Preserved" — behind
`admin_list_archived_reports()`, which checks `is_moderator()` and **writes a
`moderation_actions` row on every call** (`archive_viewed`). Reading a departed
member's report is itself an act worth having on the record, which is why the
function is not called when any other view is rendered.

Retention is disclosed on `/delete-account` and `/privacy`: safety reports are
named there as kept, and as the one thing that is **not** unlinked from the
account. **No retention period is set** — that is an open legal question in
`docs/17-child-safety.md` §13, and no number has been invented for it.

### Why the checks are doubled

Every action calls `requireModerator()` in the server action **and** the RPC it
calls re-checks `is_moderator()` in its own body. This is not belt and braces
for its own sake:

- The guard in the action gives an honest 404 to somebody browsing.
- The check inside the function is the one that actually holds. A server action
  is a public endpoint. An RPC is callable by name by anything that can sign in.
  A page guard protects a page; it does not protect a database function.

`npm run moderation:probe` proves this by signing in as an ordinary member and
calling every admin RPC by name. It runs as a real member session, never as the
service role — a probe that uses the service role proves nothing about the
boundary, because the service role is meant to get through.

Every action is written to `moderation_actions`, attributed to the moderator
from their session. No function takes an admin identity as an argument, so there
is no field a caller could use to act as somebody else.

### What moderation is not

No profile review, no photo review, nothing automated. Reports are read by a
founder, by hand, with no staffing and no SLA. **Copy anywhere in the product
must not imply review that is faster or more certain than that.**

### Content moderation: two policies, and why (Stage 5B.1)

⏳ **Unapplied in production.** `20261127100100_content_moderation.sql` is on an
open PR. What follows describes what it does when applied.

Photographs and text fail differently, so they are handled differently:
photographs are reviewed by a person **before publication**, text is screened
**at the moment of posting** by a pattern list. Holding every message for review
would make conversation impossible, and conversation is the product.

Both are enforced in the database — `before insert` triggers and a storage
policy that reads moderation state — because two clients are already in the wild
and anything enforced in application code is enforced only for builds that ship
afterwards.

#### Profiles and conversations get different rules

| | Public profile | Private conversation |
| --- | --- | --- |
| Phone number, email, social handle | ❌ Refused | ✅ **Allowed** |
| Links | ❌ Refused | ❌ Refused |
| Abuse, prohibited, sexual solicitation | ❌ Refused | ❌ Refused |

A profile is read by every member shown the card; nobody consented to receiving
it, and a phone number in it is a broadcast to strangers. A conversation is two
adults who have each expressed interest — the only way a conversation can open —
and two divorced adults deciding to move to a phone call are doing the ordinary
thing this product exists to lead to. Refusing that teaches them the app is
broken and sends them elsewhere, having protected nobody.

**Links stay refused in both.** Unlike a phone number, a link carries nothing
the sender could not type, and it is the delivery mechanism for most scams and
all malware that arrive by message.

✅ **Checked against the published policy.** `packages/legal/src/safety.ts` tells
members not to *"push for a phone number, an address or any other contact
detail"*. That is about pressure, not voluntary exchange, so the policy above
does not contradict owner-approved copy. The guidance a member reads is
`help.shareContactTitle`, in the help screen — read once, not stapled to every
message.

❗ **No message content is logged, anywhere.** The triggers raise with the reason
only (`content_rejected:<reason>`) and write no row. A moderation feature that
accumulated a table of refused private messages would be a worse privacy problem
than the one it set out to solve.

#### Native script: Devanagari only, and flagged

Patterns exist in Devanagari (Hindi, Marathi) for terms already on the list in
transliteration. Bengali, Tamil and Telugu have **none** — this side cannot
judge which spelling of a slur in those scripts is unambiguous, and a wrong
pattern in a script nobody here reads is a false positive aimed at a grieving
stranger. Every native row carries `needs_native_review = true` until a speaker
confirms it.

⚠️ **Two things to know before adding a native-script pattern.** PostgreSQL
treats Indic combining marks as non-alphanumeric, so the normaliser must name
the Unicode blocks explicitly or it shatters every word; and `\m` / `\M` word
boundaries never match a word ending in a matra, so native patterns anchor on
spaces. Both failed silently before they were measured. See `docs/16-ios.md`.

#### False positives are the expensive direction

Eraya's members write about marriage, children, bereavement, illness, religion
and sex, in six languages. A filter that refuses *"my husband died of cancer"*
has not made anybody safer — it has told a grieving person their words are
obscene. So matching is on word boundaries rather than substrings, the lists are
short and specific, nothing medical or religious is in them, and the terms live
in a **table** so a false positive found in production is a row to disable
rather than a migration to write.

`npm run moderation:local` asserts both halves: that the refusals fire, and that
bereavement, children, religion, health, ordinary Hindi and ordinary Tamil are
all allowed.

### Demonstration accounts (Stage 5B.1)

⏳ **Unapplied.** `20261128100100_demonstration_accounts.sql`.

`profiles.account_kind` is `member` or `demonstration`, and **an account meets
only accounts of its own kind** — enforced in `discover_members`,
`member_profile`, `express_interest`, and `before insert` triggers on
`member_interests` and `messages`. Symmetric: a demonstration account cannot
reach a member, and a member cannot reach a demonstration account.

It exists so an Apple reviewer can exercise discovery, interests, messaging,
reporting and blocking without any of it landing on a real person. A
demonstration account is an ordinary member in every other respect — same
sign-in, same RLS, no moderator rights — and can see **less** than a member,
never more.

Only the service role may set it: `update (account_kind)` is revoked from
`authenticated` and a trigger refuses it when `auth.uid()` is not null. Applying
the migration changes nothing, because every existing row defaults to `member`.

### Switching content moderation on

`20261127100100_content_moderation.sql` is written, reviewed and **unapplied**.
Everything below is what stands between it and being live. Nothing here is a
code change; the code is done.

**The two addresses the moderator needs**

| | |
| --- | --- |
| Photograph queue | **https://eraya.app/admin/photos** |
| Report queue | **https://eraya.app/admin/reports** |

Neither is linked from anywhere, both carry `robots: { index: false }`, and
`requireModerator()` answers a 404 rather than a 403 — so they are reached by
typing the address, and they do not confirm their own existence to anyone else.
Images in the photograph queue load through five-minute signed URLs from a
private bucket, so a URL copied out of the page is useless by the time it
arrives anywhere.

**Checklist, in order**

1. **Apply the migration, and only it.** `supabase db push --linked` refuses
   while `20261125110100_payment_mode_and_commercial_gate.sql` is present and
   unapplied, because that file sorts *before* the newest remote migration —
   which is the deferred payment work failing closed, and is the behaviour you
   want. To apply the moderation migration alone: move the payment file out of
   `supabase/migrations/`, run `--dry-run` and confirm it names
   `20261127100100` and nothing else, push, then **put the file back**. Never
   reach for `--include-all`, and never `migration repair`. See
   `docs/18-local-validation.md`.
2. **Take a dump first.** There is no PITR and no backup on this plan, so
   `supabase db dump --linked` is the only way back. The migration adds columns
   and types; it does not drop anything, but a dump costs nothing and is the
   difference between a mistake and an incident.
3. **Expect the existing photographs to stay visible.** All of them become
   `grandfathered` in the same statement that adds the column — visible, and
   never claimed to have been reviewed. **57 rows across 39 profiles** as of
   2026-11-30 (43 belonging to real members, 14 to demonstration accounts). The
   *pending* queue starts empty; the "Not yet reviewed" view is the
   grandfathered backlog, and it has no deadline attached to it.
4. **Know what changes for members the moment it lands.** Every photograph
   uploaded *after* this point is `pending` — invisible to everybody but its
   owner and a moderator — until a human approves it. There is nothing that
   tells a moderator a photograph is waiting: no email, no push, no alert. The
   queue is only as fast as somebody opening that page.
5. **Staff it before you need it.** `ops_config.moderation_admins` holds one
   address today. Adding a second is one `update` (see "Who can moderate"
   above) — and anyone added becomes a person the Privacy Policy's moderation
   retention bullet is about, so show it to them first.
6. **Clients are ready.** Android **v0.1.5** is published and moderation-aware:
   it reads `my_photos()` and tells a member their photograph is waiting. The
   website has done the same since the moderation work merged. Neither needs a
   rebuild.

### The owner's minimum daily duty, once moderation is on

Not a target, a floor. Below this, switching moderation on makes the product
worse than leaving it off: a member uploads a photograph, is told it is waiting,
and nothing happens.

**Every day, once:**

1. **Open https://eraya.app/admin/photos.** There is no notification — see
   below. If nobody opens the page, nothing is reviewed.
2. **Clear the "Waiting" view.** These are photographs uploaded since moderation
   began, invisible to everybody but their owner. **This is the one that has a
   person waiting on it.** At present volume — 61 registrations in the last
   seven days, 45% of members with a photograph — expect single digits.
3. **Glance at https://eraya.app/admin/reports.** Child-safety reports come
   first; `docs/17-child-safety.md` §6 has the order.

**Not daily, and deliberately not:** the "Not yet reviewed" view. That is the
57-photograph grandfathered backlog, and those photographs are **already
visible**. They carry no deadline and no member is waiting on them. Working
through them at any pace is fine; letting them crowd out the Waiting view is
not.

**If a day is going to be missed**, shut moderation off rather than let a queue
build — see the rollback section below. A photograph invisible for a day is a
small disappointment; invisible for a week with no explanation is a member
concluding the product is broken.

### A moderator email digest — assessed, not built

Worth doing, and cheap now, because the activity-digest work in
`20261130100100_activity_digest.sql` built everything it would need. **It is
deliberately not in that migration**, because moderation is not switched on and
a notification about an empty queue is noise.

**What it would reuse, with no new infrastructure:** `notification_deliveries`
and its one-per-day unique index (the `kind` column is text precisely so a
second notification needs no type migration), `claim_digest_slot`,
`finish_digest_delivery`, `digest_sent_counts`, the budget arithmetic in
`_shared/digest.ts`, the `pg_cron` + `pg_net` schedule, and the shared-secret
authentication. `photo_queue_health()` already exists and already computes
exactly the number such an email would carry.

**What it would need:** one `kind` value (`'moderation_queue'`), one candidate
query over `ops_config.moderation_admins` rather than over members, and a
handful of strings. **English only** — the moderator roster is the operator, and
inventing five translations for an internal email would be the inaccuracy
`packages/legal`'s header warns about.

**What it must not do**, and this is the half worth writing down: it must not
carry a photograph, a member's name, or a thumbnail. An email saying *"4
photographs are waiting, the oldest for 2 days"* with a link to
`/admin/photos` is the whole product. Anything more turns an operational
reminder into a copy of the queue in somebody's inbox, which is a far more
sensitive object — and the signed URLs the dashboard uses expire in five
minutes precisely so that a copy cannot escape.

**Effort:** well under a day on top of what exists. **Cost: ₹0** — it is one
more recipient per day against an allowance measured in thousands.

**Recommendation:** build it in the same change that switches moderation on, not
before. Until then, the daily duty above is the mechanism, and it depends on a
person remembering.

### ❗ Removing a moderator is not rolling back moderation

These are different operations with different blast radii, and confusing them at
2am is how a photograph queue ends up frozen with members waiting on it.

| | Emptying `moderation_admins` | Rolling back enforcement |
| --- | --- | --- |
| What it does | Nobody can open either dashboard | Photographs stop being withheld |
| Pending photographs | **stay pending, stay invisible, for ever** | become visible |
| New uploads | still land as `pending`, still invisible | visible immediately |
| Takes | one `update` | a migration or a dump restore |
| Reversible | yes, instantly | not cleanly |

**Emptying the allowlist makes things worse, not safer.** Enforcement lives in
the storage read policy and `photo_is_publishable()`, not in who can sign in to
review. Remove the reviewers and you have kept every consequence of moderation
and removed the only thing that resolves it — a queue nobody can clear, growing,
with a real person behind each row.

Use it for what it is for: revoking one individual's access, promptly, without a
deploy.

**Actually rolling back enforcement**, if it ever has to happen:

1. The honest option is **forward**: mark the pending backlog `grandfathered` as
   the service role, which makes those photographs visible and records honestly
   that nobody reviewed them. The schema already carries that state for exactly
   this shape of problem, and it keeps the audit trail truthful.
2. The migration is additive — new types, new columns, a replaced storage policy
   — so there is no `down`. Reverting the policy means writing a new migration
   that restores the previous one, which is a deliberate change and not an
   undo.
3. `supabase db dump --linked`, taken before applying, is the only true
   rollback. Take it.

Shutting the till and shutting moderation are not comparable: a payment gate can
be closed with an environment variable because no member is mid-transaction for
days. A photograph queue has people in it.

**❗ The older-Android limitation, stated plainly**

A member still on **v0.1.4 or earlier** uploads a photograph, sees it in their
own grid, and is told nothing. The photograph is `pending` and invisible to
every other member, and that build has no way to say so — it never calls
`my_photos()`. Worse, **v0.1.4 contains no version check at all**, so it will
never read `app-version.json` and will never offer the member the upgrade that
would fix it. There is no force-update mechanism and deliberately none, so the
only levers are the website (which is always current) and a direct member
message. How many members are on which build is **not measurable**: no table
records an app version, and `product_events.platform` distinguishes only
`android` from `web`.

## Analytics

### The one thing to know before adding an event

`product_events` constrains `event` to a known list. `record_product_event`
catches every exception and returns, so that a measurement can never break a
purchase.

Both decisions are correct. Together they mean **an event name that is not on
the list is discarded in silence** — the trigger fires, the function runs, the
insert fails the check, the handler swallows it, and the table looks exactly as
it did before. No error, no log, no row.

The entire pre-paywall funnel shipped that way once and measured nothing.
Nothing failed, which is the problem: a broken pipeline looks identical to a
product nobody is using, and the second explanation is the easier one to reach
for.

**So adding an event is two changes, never one:** the instrumentation, and the
allowlist in the `product_events_known_event` constraint. Then run
`npm run analytics:probe`, which performs each transition against the live API
and goes looking for the row.

### Where events are recorded

Everything before the paywall is recorded **by the database, on the write
itself** — inside `express_interest`, or by a trigger on the table. Three
reasons, and the third is the one that matters:

1. The clients cannot double-count. A component that re-renders fires nothing,
   because the event belongs to the write and not to the screen.
2. Web and mobile cannot drift. One definition of "expressed interest".
3. **Nothing personal can be attached by accident.** There is no parameter for a
   message, a name, a number or a date of birth, so none can be passed.

The payment funnel is still recorded by the clients, because those steps happen
in a payment sheet and never reach the database at all.

| Event | Recorded by |
| --- | --- |
| `registration_started` | trigger on `profiles` insert |
| `onboarding_completed` | trigger on the stage transition, once |
| `discovery_viewed` | `record_discovery_view()`, called per fetch |
| `profile_viewed` | `record_profile_view()`, called when a full profile opens |
| `interest_expressed` | inside `express_interest` |
| `connection_created` | inside `express_interest`, when it is mutual |
| `conversation_started` | trigger on the first message in a connection |
| `membership_screen_viewed` … `premium_activated` | the clients |

### Attribution inside a trigger

`record_product_event` reads the actor from `auth.uid()`, which is right for a
client and useless inside a trigger. A profile row is created by a trigger on
`auth.users`, which runs on GoTrue's own connection where there is no session —
so `registration_started` landed with a null actor, and `actor` is nullable, so
it failed by writing an unusable row rather than by raising anything.

The `profiles` and `messages` triggers therefore insert directly and attribute
explicitly to `new.id` / `new.sender_id`. They do not need to ask who it is.

### What is deliberately not counted

- Passing on somebody. That is a private act, and counting it turns discovery
  into a scored experience.
- Reading a message or opening a thread. Counting how often somebody reads their
  own conversations is surveillance of the private half of the product.
  `conversation_started` already says the connection turned into talking.
- Which profile was viewed. `profile_viewed` records that one was, never whose,
  so who looked at whom cannot be reconstructed from this table.

Members cannot read `product_events`, and no client can either.
