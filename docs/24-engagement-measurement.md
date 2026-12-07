# Engagement measurement, profile completeness, and the email door

What this document is for: three of the four things the 2026-12-07 milestone
changed, each of which is easy to get subtly wrong later. The fourth — the
Android notification opt-in — is in
[21-activity-notifications.md](21-activity-notifications.md), where the rest of
the digest lives.

---

## 1. Telling a quiet visit from an abandonment

### The hole

Every event in `product_events` was an **action**. A member who opened Eraya,
read their home screen, decided about nobody and closed it again wrote nothing
at all, and was indistinguishable in the data from a member who never came back.

That is not a small gap. The whole case for notifying anybody rested on "86 of
102 never returned after their first day", and that figure could only ever have
been a ceiling. It was also internally inconsistent with its own table — see the
reconciliation appended to
`artifacts/ERAYA-ENGAGEMENT-AND-CONVERSION-ANALYSIS.md`.

Separately, `product_events.platform` was NULL on 4158 of 4248 rows: only the
payment funnel ever passed one, and almost nobody reaches it. So the web/Android
split of the **member base** was not known at all. The only proxy was
`auth.sessions.user_agent`, which counts sessions rather than people — and
`eraya-auth-ip-is-cloudflare` records what happens when a Worker-shaped proxy is
mistaken for a member-shaped fact.

### What was added

## What has been executed, and what has only been read

`npm run engagement:invariants` reads the migrations and both clients and
asserts the structure is right. It is not evidence that anything behaves that
way, and it says so in its own header.

`npm run engagement:local` is the one that executes it, against a disposable
local stack built the way `docs/18-local-validation.md` describes. It found one
defect that six static gates had passed over:

> **The deduplication was raceable.** `record_session_open` checked with
> `if exists (...) then return; end if;` and then inserted — two statements, so
> at READ COMMITTED two calls arriving together both saw no row and both
> inserted. Eight simultaneous calls wrote **three** rows. Fixed with a
> `nulls not distinct` unique index on `(actor, UTC day, platform)` and
> `on conflict do nothing`; the same burst now writes one. Both halves are
> mutation-tested — dropping the index fails the burst, and recreating it
> without `nulls not distinct` fails only the platform-less burst.

❗ That mattered more than a stray row: a **session** is defined below as one
row per member per platform per UTC day, so a duplicate inflates the single
figure this event exists to produce.

The web half was additionally driven in a real browser against the local stack:
signing in wrote one `session_opened` row carrying `web` and no more across
repeated navigation, the home prompts rendered with nothing preselected,
closing the email prompt left `activity_digest` NULL rather than `false`,
both dismissals survived a reload from Postgres, and skipping both story
questions completed onboarding with both columns NULL.

One event. `session_opened`, written by `record_session_open(p_platform)`:

- at most **one row per member, per platform, per UTC day**
- carrying the day, the platform and the actor, **and nothing else**
- never raising; a measurement must not be able to break the screen it measures

**It records no screen, no route, no duration, no session length, no device
model and no address.** The question is "did this person come back today", and
one row answers it. `20260911100200` already refused to count how often a member
reads their own conversations, for the same reason: this product's members are
rebuilding after a divorce or a death, and a log of how they spend their
evenings is not something it should hold.

### ❗ The deduplication is in Postgres, and has to be

Both clients call the recorder on **every return to the foreground** — a phone
keeps an app alive for days, so somebody who opens Eraya on Monday and comes
back on Thursday mounts the component once and foregrounds twice, and Thursday
is the visit worth counting.

That is only safe because the function itself is the bound. A guard in a React
effect would be defeated by a remount, a fast refresh, a relaunch or a second
browser tab, and the table would fill with one row per app switch.

The web adds a `sessionStorage` guard as well, which stops the request repeating
on every full page load in one sitting. It is a courtesy, not a control: a
private window, cleared site data or a throwing accessor all defeat it, which is
why it is wrapped in try/catch and why the server's per-day check is the one that
matters.

### What it costs

132 members × 3 platforms = 396 rows a day in the absolute worst case; in
practice about one row per active member per day, so under 30. The table held
4248 rows in fifteen months. `product_events_actor_event_idx` — the first index
on the table that leads with the actor — is what makes the per-day `exists`
cheap, and it also serves the funnel queries that previously had to full-scan.

### ❗ Why the other events still carry no platform

`express_interest`, `record_registration`, `record_onboarding_completed` and
`record_first_message` cannot gain a platform parameter. APKs already on
people's phones call them; `create or replace` cannot add a parameter, so a new
signature means a **second overload**, and a two-argument call against two
overloads is `42725 function is not unique`. Interest would stop working for
every member who has not updated.

The two client-called view functions are in the same position:
`record_discovery_view()` and `record_profile_view()` take no arguments and must
keep taking none. So new client code calls `record_product_event` with the same
event name and a platform, and the old zero-argument functions are left in
place, granted, and called by old builds. `engagement:invariants` asserts that
neither is dropped and that neither has gained a parameter.

**The consequence, stated plainly:** platform is knowable per *member per day*
from `session_opened`, and is not stamped on the funnel events themselves. A
query that needs "which client expressed this interest" has to join through the
session rows for that actor and that day, and may find two.

### The words a report may use

"Active" is banned without a qualifier. It meant "wrote an event" throughout the
analysis, which is why that document's retention figures were bounds.

| Word | Means | Count on 2026-12-07 |
| --- | --- | --- |
| **member** | `profiles` row with `account_kind = 'member'` | 132 |
| **onboarded member** | …and `onboarding_stage = 'onboarding_completed'` | 103 |
| **session** | one `session_opened` row: one member, one platform, one UTC day | 0 (not yet applied) |
| **event** | one `product_events` row | 4248 |
| **interaction** | one `member_interests` row — a decision about somebody | 721 |

Every figure names which of these it counts, and no table mixes two.

---

## 2. Profile completeness

### What it used to measure

The website counted the name, the age, the city, the chapter and the languages —
five answers onboarding will not let anybody past. So it scored 5 of 5 for all
103 onboarded members, and the home page said "Your profile is complete" to
every one of them while 90% had nothing written and no photograph. **A progress
indicator that is always full is worse than none**: it tells somebody there is
nothing left to do.

The app was worse in the other direction: its nudge card rendered for anybody
with a profile, unconditionally, and the dismissal lived in component state — so
a member who had filled everything in was asked again every time the tab
regained focus.

### What it measures now

`@eraya/completeness`, shared by both clients, over the three things a member
can still act on: `about`, `looking_for`, and a visible photograph.

| | Onboarded members (of 103) |
| --- | --- |
| Has written `about` | 8 |
| Has written `looking_for` | 7 |
| Has a **visible** photograph | 34 |
| Has **only** a pending photograph | 9 |
| Has no photograph at all | 60 |
| **Scores 0 of 3** | **66** |

This is deliberately **not** the score out of four in the analysis, which
counted the city as a fourth item — that is why 92 members scored exactly 1,
and the 1 was the city onboarding had required of them.

### ❗ Two rules it must never break

**A restricted photograph is complete.** `photo_visibility` is not an input and
must never become one. A member who chose `connections_only` has made a
decision about who sees their face, and marking their profile incomplete for it
would be the product arguing with a privacy setting it offered them. The phone
has been off every completeness list since verification became optional, for the
same reason: a choice is not an omission.

**A photograph awaiting review is not a missing one.** 11 of the 54 member
photographs are `pending` and 9 members have nothing else — they uploaded a
picture and nobody can see it. Those 9 score 0 for the photograph, because that
is the truth, and are **never asked for one**: the item moves from `missing` to
`awaiting`, and the card says "we are looking at it" instead.

Both rules are asserted by `engagement:invariants` and both assertions were
proved non-vacuous by `engagement:invariants:mutations`.

### Where it is read from

`profile_photos` directly, through the owner's own select policy. **Never
`member_photos`**: that view hides a pending photograph from everybody but a
moderator, so it would report an empty set for exactly the 9 members this
calculation exists to be careful about, and they would be asked for another
photograph.

### The dismissal

`profiles.profile_prompt_dismissed_at`, nullable, no default, nothing
backfilled. Written through "Members can update their own profile" — the same
route as religion, the city, the photograph visibility and the openness
preference — with the id from the session and no parameter.

It is in the database rather than on the device because the same person on a
laptop and on a phone is one person. It is deliberately **not** in
`notification_settings`: that table holds consent, and "stop showing me this
card" is not the same kind of answer as "do not email me".

❗ It is read in a `select` of its own. The column arrives with a migration that
is applied **after** the code deploys, so for a window measured in days it does
not exist — and selecting it beside `about` would fail the whole statement with
`42703` and lose both. Read apart, its absence costs only the dismissal, which
degrades to "not dismissed": the card is shown, which is the direction that
cannot mislead anybody.

---

## 3. The two optional questions, finally asked

`about` and `looking_for` have existed since the first migration. The website
had **no path to either of them** — the account area was read-only apart from
religion, and onboarding never asked — so every one of the 8 members with
anything written did it in the Android app, from an Edit profile screen they had
to go looking for.

Both clients now have a `story` step between languages and the photograph, with
concrete hints, a real placeholder, and three one-sentence suggestions.

### ❗ It can never become a gate

`nextRoute` (web) and `nextRouteFor` (app) deliberately do not know about this
screen, exactly as they do not know about the photograph step. Every other step
is derived from what is missing, which works because each one is required.
"Has written nothing" must never mean "unfinished" — the 95 onboarded members
with nothing written would be pulled back into onboarding on their next
sign-in, with no way out.

It is reached by the languages step navigating to it, once, and it hands on to
the photograph step. Somebody who closes the tab or the app on either screen and
returns lands past both. `engagement:invariants` asserts this on both clients
and `engagement:invariants:mutations` turns each one into a gate to prove the
assertion fires.

### Blank is NULL, not ""

`saveStory` trims and stores `null` for an empty result, on both clients. `""`
and `NULL` read identically to a person and completely differently to
`profileCompleteness`, to `member_card` and to every count in a report — a
member who typed a space would have scored as having written about themselves.

Skipping writes **nothing at all**, so somebody who typed a paragraph, changed
their mind about the screen and pressed Skip keeps the paragraph.

`saveStory` does not advance `onboarding_stage`. Typing into an optional box on
the account screen is not starting onboarding, and the stage is what every guard
on both clients routes from.

### The photograph step says what happens next

11 photographs are pending and the onboarding screen said nothing about a review
existing. It now says, **before** anybody chooses a picture, that a person looks
at every photograph first, that it takes a day or two, that the owner can see
theirs throughout — and that the visibility choice exists. A member who would
only show their face to a connection should learn that while they are weighing
the upload, not discover it on the privacy screen a week later.

**Nothing auto-approves a photograph and the moderator reminder stays off.**
Neither was asked for, and `engagement:invariants` asserts that this milestone
touches neither.

---

## 4. The email door

Measured on 2026-12-06 over 128 members:

| Provider | Signups | Completed onboarding | Rate |
| --- | --- | --- | --- |
| Google | 92 | 82 | **89.1%** |
| Email | 36 | 20 | **55.6%** |

19 of the 26 accounts that never finished came in by email. 10 never confirmed
an address, and **6 of those 10 addresses hard-bounced** — the mailbox does not
exist. All 10 were sent a code, so for 4 of them it arrived somewhere they did
not look and for 6 it could not arrive at all.

### What changed

**Google is emphasised on signup.** The first provider wears the primary skin on
both clients, with one line saying why — one tap, no code to wait for. ❗
Emphasis only: the email field is unchanged, in the same place, still one tap.
A product that hid the way in that needs no Google account would have decided
who is allowed to join. **Login is not re-weighted**, because somebody signing
in already knows which door they use.

**A mistyped address is questioned, never corrected.** `@eraya/email-hints`
notices a near-miss of a known provider and the clients put it to the member
with two real buttons. Accepting fills the field; the ordinary Continue does the
sending, so there is one code path that sends rather than two, and no code can
reach an address the member did not choose.

> ❗ Somebody really does own `rahul@gmil.com`. A product that silently
> redirected their sign-in code to Gmail would have locked them out of their own
> account and told them nothing.

**A country suffix is never replaced.** The first version of the matcher offered
`yahoo.in` for `yahoo.cn` — a real Yahoo domain, one edit from another real
Yahoo domain. The unit test caught it before it shipped. Only strings that are
`com` typed badly (`co`, `cm`, `con`, `comm`, `cmo`, …) may be rewritten; `cn`,
`ru`, `in` and `uk` may not, and `mail.ru` is left entirely alone.

**❗ It can say nothing about accounts.** The module is a pure function over a
hardcoded list, with no imports at all. It runs before anybody is
authenticated, so an answer that varied with what Eraya knows about an address
would be an account-existence oracle for anyone who could type. The 6
hard-bounced addresses are recorded in `notification_suppressions` and are not
reachable from it.

**The sent state says where to look.** Spam and Promotions are named, and "use a
different address" is pointed at rather than left as a link at the bottom —
somebody who has mistyped their own email does not go looking for something
called "Use a different email address".

**The app's resend now waits 60 seconds.** The website has had this since PR
#95; the app had only an in-flight guard, and the email rate limit is
**account-wide**. One impatient member on a slow inbox could spend a budget
every other member shares, and the people refused next are the new ones on their
first contact with the product. The wait starts only on a **confirmed** send, so
a failed attempt does not cost a minute for an email that was never sent.

### Investigated and deliberately not built: recovering an unconfirmed account

The six hard-bounced addresses belong to accounts that can never be signed into,
because the code goes to a mailbox that does not exist. The obvious repair —
let somebody correct the address on an unconfirmed account — was investigated
and **refused**, for a reason that is not about effort:

Any such flow is reachable without a session, by definition: the person cannot
sign in. So every version of it either

- **tells an unauthenticated caller whether an address has an account** — an
  enumeration oracle over the whole membership, which
  `eraya-number-taken-disclosure` shows is a decision to be taken deliberately
  and in public, not smuggled in as a convenience; or
- **accepts a new address for an old one on nothing but a claim**, which is
  account takeover with extra steps.

What is already true and sufficient: an unconfirmed account holds **no profile
data at all** — the 10 are all at stage `authenticated` and none has ever signed
in. There is nothing to recover. Signing up again with the correct address
creates a working account and costs the member one screen, which is what the
typo check above now helps them reach on the first attempt.

So the remedy for the six is **prevention**, which has shipped, plus an operator
path that already exists: the service role can delete a stranded unconfirmed
account on request, with the request arriving through a channel that proves who
is asking. Nothing new is needed and nothing new is exposed.

---

## 5. How to check any of this

| Command | What it establishes |
| --- | --- |
| `npm test` | The pure logic: **324** assertions, 25 of them new, covering every completeness rule and every email-hint case |
| `npm run engagement:invariants` | **83** structural promises across the migration, both clients and all six locales |
| `npm run engagement:invariants:mutations` | That those promises are **not vacuous** — 22 mutations, each required to fail a named assertion |
| `npm run i18n:check` | All six locales in parity, placeholders included |
| `npm run typecheck` / `lint` / `mobile:lint` | Both apps |

❗ **None of it runs the migration or renders a screen.** There is no Docker on
the build machine, so `20261207100100` cannot be executed here, and
`eraya-client-guards-need-a-browser` and `eraya-verify-gestures-on-device` are
both in this repository's history because every static check passed while the
thing was dead. A green suite means the structure is right, never that the
behaviour is verified.
