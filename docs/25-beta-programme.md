# The beta rewards programme

How Eraya recruits testers for the Google Play closed track, what it asks of
them, what it gives them, and — the part that took the most care — what it is
honest about not knowing.

Built 2026-12-21 and corrected the same day before anything was merged. The
migration is `20261221100100_beta_rewards_programme.sql` and the campaign it
seeds is `closed-beta-2`, in **draft**.

## Where it stands (verified 2026-12-29)

| | |
| --- | --- |
| Migration | **applied to production** — 80 migrations, `beta_campaigns` seeded |
| Web | deployed; `/beta-testers` answers 200 and is public |
| Campaign | `closed-beta-2`, **`status = 'draft'`** |
| `beta_open_blockers` | **`[]`** — both Play URLs set 2026-12-22, window current |
| Enrolment | **Google Group**, self-service — `20261229100100` is **written, not applied** |
| Registration window | 24 Dec 2026 00:00 – 10 Jan 2027 23:59:59 IST |
| Testing started by | 12 Jan 2027 23:59:59 IST |
| Final write-up by | 31 Jan 2027 23:59:00 IST — **widened from 26 Jan**, so a last-day starter now has 5 days of slack rather than one |
| Participants / feedback | **0 / 0** |
| `beta_rewards_activation_enabled` | **false** |

Because the campaign is `draft`, `beta_public_campaign` returns no rows and
`/beta-testers` renders "No testing programme is running just now". That is
the portal working, not failing. The single remaining step to recruit is
`admin_beta_set_status('open')` from `/admin/beta` — a deliberate human act,
and the one thing nothing in this repository will do on its own.

❗ A report that `/beta` "redirects to the download page" is **not a defect**.
See the routes table below: the programme has always been `/beta-testers`.

---

## Why it exists

Google Play has refused Eraya production access twice. Both refusals pointed at
the same thing: not enough testers doing enough testing, and no evidence that
what they said changed anything. Closed Beta 2 — Android v0.1.10,
versionCode 12 — is on the alpha track, and the missing half was a way to
recruit people, tell them what is being asked, collect what they find and
reward them for it, without the whole exchange living in one person's Instagram
inbox.

The reward is twelve months of Eraya Premium. Premium is not on sale, so the
offer is written with that attached rather than beneath it.

---

## The three promises the schema keeps

### 1. What somebody agreed to cannot be changed under them

Every requirement that decides whether a participant earns the reward is
snapshot onto their row at registration: `agreed_min_testing_days`,
`agreed_min_interim_days`, `agreed_final_feedback`, `agreed_reward_months`,
`agreed_final_deadline`.

`beta_agreed_terms(participant)` then returns **the kinder of the snapshot and
the campaign**, field by field:

| Field | Rule | Effect |
| --- | --- | --- |
| testing days | `least` | relaxing reaches everybody; tightening reaches nobody enrolled |
| feedback days | `least` | the same |
| final write-up | `and` | dropping it relaxes for everybody |
| reward months | `greatest` | lengthening reaches everybody; shortening never shortens an agreed reward |
| final deadline | `greatest` | pulling it forward leaves existing participants with the later one |

So an operator can relax a requirement for everybody and cannot tighten one for
anyone already registered. There is no column recording which direction an edit
went, because the comparison makes the question moot.

### 2. Closing registration is not closing the programme

`status` gates **new registrations only**. `beta_report_step` and
`beta_submit_feedback` check the participant's own agreed deadline and never
the campaign status. Pausing or closing stops people joining; everybody already
in carries on and keeps the deadline they registered under.

`admin_beta_set_status` refuses a return to `draft` once anybody has
registered, because a draft is invisible to the public and that transition
would make a live campaign vanish from under the people in it.

### 3. ❗ Eraya cannot see Google Play, and neither can the Play Console

There is no Play Console API here and there is not going to be one. More to
the point, **the Console does not hold the fact anybody would want from it.**
Testing → Closed testing → Testers reports *how many* testers are opted in —
the figure Google's own twelve-testers-for-fourteen-days requirement is
measured against — and it does not say *which*. There is no per-tester opt-in
status on any screen, with or without an API.

So five different kinds of knowledge are kept in five different places and
never merged:

| What | Where | Strength |
| --- | --- | --- |
| "I added their address to the Play list" | `invited_at` / `invited_by` | an administrator's act. ❗ **Not** evidence anybody opted in — the list is addresses a developer typed |
| "I opted in" | `enrolment_self_reported_at` | the participant's word |
| "I installed it" | `install_self_reported_at` | the participant's word |
| "I looked at what they sent" | `evidence_reviewed_at` / `_by` | an administrator judging evidence the **participant** supplied |
| "The app was opened" | `product_events.session_opened`, read live, inside the testing window | evidence of **use** — never of opt-in, and never of where the build came from |

The one Console figure that exists is an aggregate, and it lives on the
campaign as `play_optin_count` with `play_optin_count_at` recording when a
moderator read it. It is never divided across participants.

The dashboard renders each as a different sentence — "You told us", "We added
you to the Google Play list", "We looked at what you sent us", "We have seen
the app open on N days" — and says in the reader's own language that Eraya
cannot check continuous opt-in by itself.

❗ **This column was called `enrolment_confirmed_at` and meant "a moderator
read the Console and saw this person opted in".** That workflow is impossible,
so an administrator asked to tick it could only have guessed or copied the
self-report — turning the strongest column in the schema into a laundered
version of the weakest. It was renamed rather than reworded.

### 4. Observed activity is the testing window, and nothing else

`beta_observed_activity(profile, from, to)` counts `session_opened` rows
between the participant's recorded start date and their own final deadline:

- **No window, no count.** A null start date returns zeroes. A member who has
  used Eraya since September and registered yesterday contributes nothing
  until their clock starts — historical use is not programme participation.
- **The window closes.** Activity after the agreed final deadline is outside
  it, so a figure read in March does not keep growing against a campaign that
  ended in January.
- **One day is one day.** `days` is distinct calendar days across every
  platform *together*; `android_days`, `web_days`, `ios_days` and
  `unattributed_days` are reported beside it. Somebody who opens the app and
  the website on one Tuesday has tested on one day, and the per-platform
  numbers will not sum to the total — which is the point, and is why both
  screens label them separately.
- ❗ **An Android session is not proof of a Play install.** The Play build and
  the APK this website has served since v0.1.4 open identically; nothing in
  the event distinguishes them, and both screens say so.

---

## Routes

| Route | Who | What |
| --- | --- | --- |
| `/beta-testers` | anyone | the recruiting page; **and** the tester dashboard above it for a participant |
| `/beta-testers/register` | signed in | the form; redirects a participant to the portal, and anybody if the phase is not `open` |
| `/beta` | anyone | unchanged: still a 308 to `/download` |
| `/admin/beta` | moderators | counts, campaign configuration, announcements, the participant list |
| `/admin/beta/feedback` | moderators | everything testers have written, with replies |
| `/admin/beta/emails` | moderators | the CSV of Play addresses, `?all=1` for everybody. ❗Not offered on a `google_group` campaign — the Console reads the group, so an exported list has nowhere to be pasted. The route still works for a historical `email_list` one |

❗ **`/beta` is not the programme, and a first draft of this feature made it
one.** That address was the Android download page while the app was offered to
testers, and it has 308'd to `/download` ever since, because it is in
Instagram bios, WhatsApp messages and browser histories nobody can go back and
edit. Taking it for the campaign would have landed everybody following an old
download link on a fourteen-day testing commitment. A URL is cheap and a
promise is not, so the programme moved to `/beta-testers` and the redirect
stayed. `npm run positioning:probe` asserts both the status and the target.

`/beta-testers` is deliberately **not** in `sitemap.ts`. It is a campaign page
with an end date, and that file is a written list of pages Eraya would be glad
to have found months from now. `npm run locale:probe` lists it instead.

---

## How somebody reaches the Play tester list

Google Play accepts a closed-track tester list in two shapes, and the campaign
records which one it runs on. `beta_campaigns.enrolment_mode`:

| Mode | What happens | Who does the work |
| --- | --- | --- |
| `email_list` | an administrator exports a CSV from `/admin/beta` and pastes the addresses into the Console | Eraya |
| `google_group` | participants join a Google Group and the Console reads it | the participant |

`email_list` is the column default, so **every campaign written before
December 2026 reads back as exactly what it was.** `invited_at`, `invited_by`,
`admin_beta_mark_invited` and `admin_beta_play_emails` are all untouched and
all still work. Nothing historical changed.

`closed-beta-2` runs on **`google_group`**, because the Console for
`app.eraya.mobile` has been switched to one. There is no invitation step on
it at all: `/admin/beta` hides the CSV exports and the two invitation filters,
and the dashboard replaces "Wait for your invitation" with "Join the testers'
group".

### ❗ Self-service changed who does the work, not what Eraya can see

This is the part that is easy to get wrong in the flattering direction. A
journey with no administrator in it reads as though the system must be
checking — and it is not, because it cannot.

- There is **no Google Groups API here** and there is not going to be a paid
  one, so Eraya cannot see who is in the group.
- The Play Console **still reports only how many testers are opted in**, never
  which. That finding has not changed; see promise 3 above.

So `group_join_self_reported_at` sits in `self_reported` beside the other two
claims, the dashboard renders it as "You told us", and a sentence under
"What we know, and how" says in all six languages that the membership was not
checked. Nothing moved into the `administrator` object, where observed fact
lives.

**The reward's terms are unchanged.** `ready_for_review` is installed, tested,
interim feedback, final write-up — and never the group join. Gating a reward
on a claim Eraya cannot verify is the same mistake as gating it on an
administrator's tick, pointed the other way.

### The fifth open blocker

`beta_open_blockers` returns `group_url` when `enrolment_mode` is
`google_group` and no group is set. It is conditional on the **mode**, not on
the column alone: an unconditional check would make every historical
`email_list` campaign permanently unopenable. Both directions are asserted by
`npm run beta:local` §17b and both have a mutation against them.

### Where the group URL is, and is not

`group_url` is withheld from the public read, from the anon column grant and
from any signed-in visitor who has not registered — the same boundary the two
Play URLs sit behind, and for the same reason. Joining the group is what puts
an address on Google's tester list, so a published group URL opens the closed
test to anybody who reads the page source. `beta_my_status` hands it to a
registered participant and nothing else does.

What the public page *does* get is `enrolment_mode`, so it can list the right
steps to somebody deciding whether to volunteer. Joining a group means handing
Google an address and appearing on a membership list; that belongs in "what is
being asked", before registration, not on the dashboard afterwards.

### Troubleshooting is on the install step, not in a help article

"The store says the app is not available" is the most common thing that goes
wrong, it looks exactly like a broken programme, and it is almost always one
of five ordinary causes — wrong Google account, group request still pending,
opt-in not accepted, Play not caught up yet, or a stale Play Store cache. The
list is rendered on the install step, with the participant's own Play address
spelled out, because the person who needs it is standing in the store right
now and the alternative is that they write to support or give up.

❗ **The same Google account for both** is called out separately, in its own
box, with the address they gave us printed under it. Joining the group with
one account and opening Play as another is the single failure that produces no
error anybody can act on.

---

## Recruitment source

`/beta-testers?source=instagram` records which campaign link brought somebody.
Four things make that a label rather than a tracking parameter:

1. **A closed list.** `instagram`, `website`, `invite`, `whatsapp`,
   `email`, `other` — and `unknown` for everything else. The value is
   narrowed in `features/beta/source.ts` before a cookie is written, narrowed
   again by `beta_register`, and constrained a third time by a `check` on
   the column. An edited link records `unknown`; it never records what it
   said, and it never refuses the registration.
2. **A first-party cookie, not a URL parameter.** Somebody arriving from
   Instagram who has to create an account is four navigations past the query
   string by the time they register. `eraya_beta_source`, `SameSite=Lax`,
   sixty days, **first arrival wins** — so a return visit through a
   confirmation email does not relabel them.
3. **Written by a client component**, not the proxy. `proxy.ts` is the
   session refresh and the auth guard, with a fast path, two cookie-copying
   redirects and a 10 ms CPU budget it has been killed by before; a
   recruitment label does not belong inside it.
4. **Nothing is written to `profiles`.** The source lives on
   `beta_participants` and nowhere else.

### Existing member or new account

`account_created_at` is snapshot from `profiles.created_at` at registration —
written by the `after insert on auth.users` trigger, so it is the moment of
signup. `beta_participant_state` derives one of three values from it and the
campaign's opening date:

| `account_origin` | Rule |
| --- | --- |
| `existing` | the account predates `registration_opens_at` |
| `joined_to_register` | created on/after the window opened **and** within 24 hours of registering |
| `joined_during_campaign` | created after the window opened, more than a day before registering |

It is a classification **of the registration**, never of the member: nothing is
written back, and the terms already say that being an existing member earns
nothing. `/admin/beta` shows the breakdown, filters by source, and filters by
existing-versus-new.

---

## Leaving

`beta_withdraw(p_confirm => true)` — a button at the bottom of the dashboard,
behind an explanation rather than an "are you sure?".

| | |
| --- | --- |
| **Does** | stop the programme asking anything further; take them out of the uninvited export; free a place against a participant limit |
| **Does not** | delete the registration, the feedback or the screenshots — deleting the Eraya account is still the way to do that, and is unchanged |
| **Does not** | touch `beta_rewards`. ❗ A reward already approved or activated survives untouched. It was earned before they left, and revoking it would be a penalty the terms do not provide for |
| **Does not** | remove anybody from the Google Play tester list. Eraya cannot, and the dialog says so |

`p_confirm` has to be true, checked in SQL and not only in the component: a
prefetch or a mis-wired button must not be able to end somebody's fortnight.
`withdrawn_source` records `participant` or `administrator`, because a
screen must never show an administrator's act as the member's own decision.

`admin_beta_set_withdrawn` works in both directions. Reversal is the half that
matters — `beta_participants_one_per_member` means somebody who taps Leave by
mistake cannot register again, so a moderator is their only way back.

---

## Campaign states

`status` is the operator's decision; **phase** is that decision plus the clock,
computed by `beta_phase(status, opens_at, closes_at)`.

| status | clock | phase | page |
| --- | --- | --- | --- |
| draft | — | `draft` | nothing public at all; `beta_public_campaign` returns no rows |
| open | before the window | `upcoming` | "Registration opens on …", everything else shown |
| open | inside the window | `open` | the registration button |
| open | after the window | `closed` | "Registration has closed" |
| paused | — | `paused` | "Registration is paused" |
| closed | — | `closed` | "Registration has closed" |

A campaign with a participant limit that is full stays `open` — an
administrator may raise the limit — but the page says it is full rather than
offering a button the server would refuse.

---

## Dates and the Indian day

Every instant is `timestamptz`. The two places a **calendar day** matters use
Asia/Kolkata, because the campaign is India-only:

- `beta_feedback.submitted_on` is a stored generated column,
  `(submitted_at at time zone 'Asia/Kolkata')::date`. It is what the
  three-distinct-days requirement counts, and it is generated rather than
  passed so the answer cannot depend on the caller.
- `testing_started_on` is an IST date, and `days_done` counts **full days
  elapsed**: a start on the 1st makes the 15th the fourteenth day.

  ❗ This counted inclusively at first — the 14th was "day 14" — which let a
  final write-up be filed after thirteen days and a few hours against a stated
  requirement of fourteen. `beta_submit_feedback` reads the same
  `testing.complete` the form does, so the gate and the form cannot disagree,
  and `beta_open_blockers` refuses to open a campaign whose deadlines do not
  leave a last-day registrant room for the full period.

The admin form's `datetime-local` inputs are labelled IST and are converted
explicitly — the browser's own timezone is never used, because a laptop set to
UTC would silently move every campaign date five and a half hours.

---

## The reward, and why nothing is granted yet

`beta_rewards` is a ledger of **decisions**. Approving one grants nothing.

`admin_beta_review_reward` refuses to approve somebody who has not met the
published criteria — not because an administrator cannot be trusted, but
because the criteria everybody was shown stop being true the moment one reward
is handed out against them. Relaxing a requirement for everybody is the
supported way to be generous, and it is visible.

`admin_beta_activate_reward` is the future path, written now so it is reviewed
now:

- plan: the existing twelve-month `premium` plan, matched on `period_months`
- provider: `none` — whose column comment already says such a row "records
  intent and must never be read as money received"
- status: `active`, `current_period_end` twelve months from **activation**, so
  the term ends by itself against Postgres's own clock
- **no `payments` row, no provider order, no checkout** — a reward is not
  revenue and must never appear in the sales figures
- ❗ **it stacks onto a paid term rather than replacing one.**
  `subscriptions_one_live_per_profile` is a partial unique index over the four
  entitling statuses, so the first version's unconditional insert would have
  raised `unique_violation` for any member who already pays — the activation
  failing outright for the most enthusiastic participant in the programme. It
  now locks the live row and takes `greatest(now(), its end)` as the base,
  the same shape `settle_payment` already uses, so the member keeps every day
  they paid for and gains the full twelve months on top. `provider`,
  `plan_id`, `is_introductory` and `periods_billed` are left alone on an
  existing row: they describe a purchase that really happened

### ❗ What Premium actually is today

One capability differs by tier: **fifteen profile reverts a session instead of
three.** `canSeeInteresters` was deleted in September 2026 and
`canUseIncognito` and `canUsePriorityVisibility` in October, all because
nothing implemented them. "A year of Premium" is true and, unqualified, invites
a reader to imagine a feature set that does not exist — so the recruiting page
and the programme terms both say what Premium is now, and that the reward is a
*period* of Premium rather than a fixed list of features.

This is worth a decision before the campaign goes out, not after.

It refuses while `ops_config.beta_rewards_activation_enabled` is `false`, which
is how it ships. Turning it on is one `UPDATE` and no deploy.

```sql
update public.ops_config set value = 'true'::jsonb
 where key = 'beta_rewards_activation_enabled';
```

---

## Communication: the portal, and nothing else

**No email is sent by this milestone**, and that is a decision rather than an
omission.

The existing notification path is an edge function on a cron schedule with a
suppression list, a per-member cap and a product-wide pilot cap of five
recipients a day. Adding beta mail to it would either contend with that cap or
go around the safeguards, and either would need a deploy and a new cron entry
that cannot be tested before production.

So the portal is the channel, which is what the brief asks for:

- **Announcements** — written by a moderator, read in the dashboard. Drafts are
  invisible to participants until published.
- **Replies to feedback** — written by a moderator, read by that participant
  and nobody else.
- **Status** — the dashboard changes when an administrator marks somebody
  invited, so there is nothing to chase.

If transactional mail is wanted later, the shape is a `beta_notice` kind in
`notification_deliveries` (the `kind` column is free text for exactly this
reason) and a worker beside `activity-digest` that reuses
`_shared/suppression.ts`. The data model needs nothing added.

---

## Screenshots

A private bucket, `beta-screenshots`, 5 MB a file, three image types, one
folder per member named for their id — the same arrangement as
`profile-photos` and for the same reason.

Two layers hold "a screenshot belongs to its owner": the storage policy, about
bytes, and the `beta_feedback_screenshot_belongs_to_owner` trigger, about the
reference. A moderator may read any of them (`is_moderator()` in the policy)
and may not write or delete any.

Signed URLs live ten minutes. A signature cannot be withdrawn once issued, so
the life of one is the window a mistake stays open in.

**Cost.** The free tier includes 1 GB. A hundred testers at ten phone
screenshots each is a few hundred megabytes in practice; the 5 MB ceiling exists
to stop one upload being a video.

---

## Validation

| Command | What it proves |
| --- | --- |
| `npm run beta:local` | 189 runtime assertions against a real Postgres, real JWTs and real Storage |
| `npm run beta:local:mutations` | that 23 reinstated defects each make the probe fail **the assertion that names it** |
| `npm run security:invariants` | structure only; 63/63 including the photograph policies |
| `npm run beta:local` | 205 live assertions, §17b being the Google Group journey |
| `npm run beta:local:mutations` | 28 mutations, five of them against §17b |
| `npm run locale:probe` | `/beta-testers` renders in all six languages |
| `npm run positioning:probe` | `/beta` still 308s, **and still to `/download`** |

Both beta commands refuse any target that is not localhost, with no override.
`beta:local` grants a complimentary subscription as part of §12 — on production
that sequence would grant a real twelve-month membership.

❗ Two assertions in the probe were measuring nothing when first written, and
the mutation check is what said so:

- **The participant limit** passed against a function that counted before it
  locked. Six racers against **two** free places over-admitted only sometimes,
  because PostgREST answers a cold pool with one or two connections. It now
  uses **one** free place and **four** rounds, and warms the pool first.
- **The column grant.** The first draft granted `select` on the whole
  `beta_campaigns` table, reasoning that `beta_public_campaign` withholds the
  Play URLs. PostgREST does not care what a function withholds, and
  `/rest/v1/beta_campaigns?select=play_optin_url` returned it to an anonymous
  caller. The grant is column-level now, and the probe asserts on the absence
  of the value rather than only on the status.

---

## Operating it

### Opening registration

1. Set the dates in `/admin/beta`, in IST.
2. Paste the Play **opt-in** URL and the **install** URL from the Console.
3. Press **open**, and confirm. Nothing else opens registration.

❗ The Open button is **disabled, and the function refuses,** while
`beta_open_blockers` has anything to say. There are four possible entries and
each is a way the campaign would fail the people in it:

| Blocker | Why |
| --- | --- |
| `play_optin_url` | the dashboard would show the steps with no link to follow |
| `play_install_url` | somebody who opts in would have nowhere to install from |
| `testing_window_too_short` | somebody starting on `testing_start_deadline` could not complete `min_testing_days` full days before `final_feedback_deadline` — the campaign would be advertising a reward a late registrant cannot earn |
| `registration_window_passed` | opening would produce a `closed` phase |

The admin screen lists them in full before the button, and
`admin_beta_set_status` re-checks them inside the campaign's row lock.
Pausing and closing are **never** blocked by any of this: stopping must always
be possible.

### The weekly loop

1. `/admin/beta` → **Export uninvited addresses (CSV)**.
2. Paste them into the Play Console tester list by hand. There is no API
   integration and the brief rules one out; a service account that can fill a
   tester list can also empty it.
3. Back in `/admin/beta`, select those people and **Mark invited**.
4. Read the Console's **opted-in tester count** (Testing → Closed testing →
   Testers) and record it in `/admin/beta`. That is an aggregate about the
   campaign; the Console will not tell you which addresses it covers, so
   nothing here asks you to tick people off against it.
5. When a participant sends evidence of their own — a screenshot of Play's
   tester page, a build number, an answer in a thread — select them and
   **Evidence reviewed**. A different fact and a different column from
   "added to the Play list".
6. `/admin/beta/feedback` → read, and reply. The reply is the only thing the
   tester will see.
7. When somebody is finished, **Approve reward**. The button is disabled until
   the published criteria are met.

### Pausing or closing

Press **paused** or **closed**. Nobody new can join; everybody already in
carries on, keeps their deadline, and can still report steps and send feedback.

---

## Google Play policy

Incentivised testing is the thing to be careful about, and the programme is
built not to cross it:

- Nothing asks for a review, a rating, or anything at all on the Play Store,
  and the recruiting page says so out loud (`beta.noReview`).
- The reward depends on **testing and feedback**, including critical feedback,
  and the terms say critical feedback never counts against anybody.
- Existing membership does not earn it. Everybody completes the same programme.
- The terms state plainly that Google is not a party to the programme and has
  not endorsed it.

### What Google's own documentation says, and does not

Reviewed 2026-12-21:

- Production access for a new personal developer account needs **"a minimum of
  12 testers who have been opted in continuously for at least 14 days"**, and
  testers who opt in, test for fewer than 14 days and opt out **do not count**.
- The Console reports that as a **count**. Nothing in Google's published help
  describes a per-tester opt-in status a developer can read, and Google's own
  developer community confirms there is no way to see *which* testers have
  opted in — only how many.
- Opt-in links appear only once an app's status is Published; Draft and Pending
  publication show none.

**The limitation that remains, stated rather than implied:** Eraya cannot
verify that any named person opted in, stayed opted in, or installed from Play
rather than from this website. The strongest evidence the programme can produce
about an individual is a moderator looking at something that person sent. The
schema, the dashboard, the terms and this document all say so, and no screen
claims otherwise.

What remains for a human to decide before launch is whether offering a year of
a paid tier to closed-track testers needs disclosing anywhere in the Console
listing. Nothing in Play's published policy requires it for a closed test, and
nothing here can settle it.

---

## Deleting an account

Unconditional, and it takes the programme with it: `beta_participants`,
`beta_feedback`, `beta_rewards` all cascade from `profiles`. A beta programme is
not a reason to keep a record of somebody who has left, and `npm run beta:local`
§19 measures it.

Withdrawing is the lighter exit and deletes nothing — see **Leaving** above.

The audit (`beta_events`) keeps `actor` as a bare `uuid` with no foreign key —
the lesson of the moderator who could not be deleted. An `on delete set null`
erases the attribution the audit exists for; an `on delete restrict` makes the
operator's own account undeletable.
