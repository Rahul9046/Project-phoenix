# The beta rewards programme

How Eraya recruits testers for the Google Play closed track, what it asks of
them, what it gives them, and — the part that took the most care — what it is
honest about not knowing.

Built 2026-12-21. The migration is `20261221100100_beta_rewards_programme.sql`
and the campaign it seeds is `closed-beta-2`, in **draft**.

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

### 3. ❗ Eraya cannot see Google Play

There is no Play Console API here and there is not going to be one. So four
different kinds of knowledge are kept in four different places and never
merged:

| What | Where | Strength |
| --- | --- | --- |
| "I opted in" | `enrolment_self_reported_at` | the participant's word |
| "I installed it" | `install_self_reported_at` | the participant's word |
| "I added them to the list" | `invited_at` / `invited_by` | an administrator's act |
| "The Console shows them opted in" | `enrolment_confirmed_at` / `_by` | an administrator reading a page |
| "The app was opened" | `product_events.session_opened`, read live | evidence of **use**, never of opt-in |

The dashboard renders each as a different sentence — "You told us", "We
confirmed this", "We have seen the app open on N days" — and says in the
reader's own language that Eraya cannot check continuous opt-in by itself.

---

## Routes

| Route | Who | What |
| --- | --- | --- |
| `/beta` | anyone | the recruiting page; **and** the tester dashboard above it for a participant |
| `/beta/register` | signed in | the form; redirects a participant to `/beta`, and anybody if the phase is not `open` |
| `/admin/beta` | moderators | counts, campaign configuration, announcements, the participant list |
| `/admin/beta/feedback` | moderators | everything testers have written, with replies |
| `/admin/beta/emails` | moderators | the CSV of Play addresses, `?all=1` for everybody |

❗ **`/beta` used to 308 to `/download`.** It was the Android download page
while the app was offered to testers, and the redirect was kept because the
address is in Instagram bios and messages nobody can go back and edit. That
redirect is gone. Every state of the new page — including "no campaign is
running" — carries a plain link to `/download`, which is the only mitigation
available short of choosing a different address.

`/beta` is deliberately **not** in `sitemap.ts`. It is a campaign page with an
end date, and that file is a written list of pages Eraya would be glad to have
found months from now.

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
- `testing_started_on` is an IST date, and `days_done` counts **inclusively**:
  a start on the 1st makes the 14th the fourteenth day.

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
| `npm run beta:local` | 128 runtime assertions against a real Postgres, real JWTs and real Storage |
| `npm run beta:local:mutations` | that 14 reinstated defects each make the probe fail **the assertion that names it** |
| `npm run security:invariants` | structure only; 63/63 including the photograph policies |
| `npm run locale:probe` | `/beta` renders in all six languages |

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
   Until these are set, the dashboard shows the steps without links.
3. Press **open**, and confirm. Nothing else opens registration.

### The weekly loop

1. `/admin/beta` → **Export uninvited addresses (CSV)**.
2. Paste them into the Play Console tester list by hand. There is no API
   integration and the brief rules one out; a service account that can fill a
   tester list can also empty it.
3. Back in `/admin/beta`, select those people and **Mark invited**.
4. Later, read the Console's list and **Confirm enrolment** for whoever is
   actually opted in. This is a different fact and a different column.
5. `/admin/beta/feedback` → read, and reply. The reply is the only thing the
   tester will see.
6. When somebody is finished, **Approve reward**. The button is disabled until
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

What remains for a human to decide before launch is whether offering a year of
a paid tier to closed-track testers needs disclosing anywhere in the Console
listing. Nothing in Play's published policy requires it for a closed test, and
nothing here can settle it.

---

## Deleting an account

Unconditional, and it takes the programme with it: `beta_participants`,
`beta_feedback`, `beta_rewards` all cascade from `profiles`. A beta programme is
not a reason to keep a record of somebody who has left, and `npm run beta:local`
§14 measures it.

The audit (`beta_events`) keeps `actor` as a bare `uuid` with no foreign key —
the lesson of the moderator who could not be deleted. An `on delete set null`
erases the attribution the audit exists for; an `on delete restrict` makes the
operator's own account undeletable.
