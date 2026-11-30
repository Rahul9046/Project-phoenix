# Moderation attribution, and what survives an account deletion

Why `profile_photos.moderated_by` keeps a uuid after the moderator's account is
gone, what that uuid is, and how the Privacy Policy came to say so.

Written for Stage 5B.3B.2, along with the removal of the foreign key on that
column. The schema half is still not live: `20261127100100_content_moderation.sql`
is unapplied and content moderation has never been switched on. The disclosure
half **is** live as of 2026-11-30 — see "The correction, as applied" below.

---

## What is retained

One column, on one table.

| | |
| --- | --- |
| Column | `public.profile_photos.moderated_by` |
| Type | `uuid`, nullable, **no foreign key** |
| Written by | `approve_photo()` / `reject_photo()`, as `auth.uid()` |
| Null when | the photograph is `pending` or `grandfathered` — nobody has decided |
| Survives | the deletion of the account it names |

Alongside it, `moderation_state`, `moderated_at` and `rejection_reason` — what
was decided, when, and why a rejection was a rejection.

The photograph itself does **not** survive its owner's deletion:
`profile_photos.profile_id` is `on delete cascade`, so a member deleting their
account takes their photograph rows and files with them, moderation columns
included. What survives is only the attribution on photographs belonging to
**other** members, reviewed by a moderator who has since left.

## Why it survives

A moderation decision is a safety record. The question it has to be able to
answer later is *who allowed this, and when* — a question that matters most
precisely when a decision turns out to have been wrong. An attribution that
erases itself when the reviewer closes their account cannot answer it.

That is the same reasoning the Privacy Policy already gives for keeping safety
reports: *"a safety decision has to remain checkable and correctable
afterwards."*

The alternatives were considered and are worse:

- **Null the attribution on deletion.** Erases the one fact the column exists
  to hold, and requires permanently relaxing
  `profile_photos_decision_is_attributed` to accommodate a single delete path.
- **A sentinel "deleted moderator" id.** Needs a row that must exist for ever,
  and still trips the moderation guard trigger.
- **Keep the foreign key and special-case the guard.** This was the first fix
  expected to work. It does not: see below.

## ❗ A uuid is not anonymous

It identifies the individual who made each decision, and it **remains personal
data after the account is deleted**. The authentication row being gone does not
change what the value is for; it only makes the value harder for an outsider to
resolve. Within Eraya it is still linkable — to the other decisions that
carry the same id, to `auth_events`, and to the operator's own knowledge of who
their moderators were.

This document does not claim the retained uuid is anonymised, pseudonymised in
any regulatory sense, or outside the scope of a deletion request. It is retained
because the safety record needs it, not because it has stopped being about
somebody.

## The gap in the Privacy Policy — CLOSED

`packages/legal/src/privacy.ts`, section `deletion`, promises:

> Deleting your account deletes or de-identifies the personal information
> associated with it, including your profile, your answers, your photos, your
> interests and your connections.

and then lists four things that survive it. One is about safety reports:

> Safety reports made about you, or by you, are kept after your account is
> deleted — the category, what was written, when, and the account identifiers
> of both people.

**Moderation decisions are not safety reports, and were not covered by that
bullet or any other.** A report is something a member files; a photograph
decision is something a moderator makes. Until 2026-11-30 nothing in the policy
told anybody that reviewing a photograph leaves an identifier behind which
outlives their account.

This is not academic. The only moderator configured in production today
(`ops_config.moderation_admins`) is an **ordinary onboarded member account** —
`account_kind = 'member'`, onboarding completed — not an operator-only login. So
the deletion promise in the policy applies to that person in full, and a
moderator who is also a member is the normal case rather than an edge one.

### The correction, as applied

Closed on **2026-11-30** by one more bullet in the existing `deletion` list,
directly beside the reports bullet. The owner supplied the wording; it is in
`packages/legal/src/privacy.ts`, section `deletion`, and reads:

> Moderation records, including moderation decisions, reasons where recorded,
> timestamps and the account identifiers of moderators who made those
> decisions, may be retained after account deletion where necessary to maintain
> safety, accountability and the integrity of our moderation process

It is stored without a trailing full stop, which is the house style every one of
the other thirty-six list items in that file follows. Nothing else about the
sentence was altered.

Both clients pick it up with no code change: the documents are structured data
in `packages/legal`, rendered by the website's `LegalDocumentView` and the
app's `LegalDocumentScreen`, so the bullet appears on `/privacy` and in
Account → Privacy from the same source.

**`LEGAL_VERSION` moved `2026-09-16` → `2026-11-30`, and
`LEGAL_EFFECTIVE_DATE` `16 September 2026` → `30 November 2026`.** That is
the versioning mechanism this repository already has, and the bump is correct
under its own rule — the substance changed, this is not a typo.

### ❗ What the version bump does NOT do

It does not ask anybody to accept anything again, and it is important not to
read it as though it had.

`profiles.legal_version_accepted` is written **once**, when onboarding
completes, by `apps/web/src/features/auth/actions.ts` and
`apps/mobile/src/features/onboarding/data.ts`. Nothing anywhere compares a
stored value against the current `LEGAL_VERSION`; there is no re-acceptance
gate, no interstitial, and no screen that can be shown to a member who already
finished onboarding. Measured in production on 2026-11-30: **76 accounts hold
`2026-09-16` and 19 hold null** (the null ones never finished onboarding), and
all 76 will keep `2026-09-16` for ever. Only accounts completing onboarding
after this deploys will record `2026-11-30`.

So the practical position is:

| | |
| --- | --- |
| New members | see the new wording before signing up, and record `2026-11-30` |
| Existing members | see the new wording whenever they open the policy, and keep the version string they actually accepted |
| Renewed acceptance | **not implemented, and not implementable without new code** |

Whether renewed acceptance is *required* is a judgement about one disclosure
that this document will not pretend to settle. Two facts bear on it. The
policy's own `changes` section already commits to *"update the date on this
page and, where the change is significant, tell members directly"* — the date is
now updated, and the direct telling is a decision the owner has to make and an
action nobody has taken. And the disclosure's subject matter reaches a member
only if that member **moderates photographs**, which today is one person: the
sole entry in `ops_config.moderation_admins` is the operator's own address,
confirmed in production on 2026-11-30 as an `account_kind = 'member'`,
onboarding-completed account that last signed in on 2026-10-31.

❗ That narrowness is a reason the disclosure was cheap to make, **not** a reason
to skip the notice. The moment a second moderator is added to that row — and
the row is the whole access-control mechanism, so adding one is a single
`update` — an ordinary member becomes somebody the bullet is about, and they
should have met it before they agreed to help rather than afterwards.

### What the wording deliberately avoids

- **No retention period is promised, and none is claimed to be indefinite.**
  The existing policy already covers duration generically — *"kept for as long
  as that reason applies"* — and that is the honest position here too. Adding
  "for ever" would be a new commitment; adding a fixed number would be one
  nobody has yet decided to honour.
- **No claim that the identifier is anonymous**, for the reason above.
- **No new rights language.** Whether a deletion request can compel removal of
  a moderation attribution is a question for whoever advises on it, not one to
  settle in a schema comment.

## The member notice — DRAFTED, NOT SENT

The policy's `changes` section promises to *"update the date on this page and,
where the change is significant, tell members directly."* The date is updated
and live on eraya.app as of 2026-11-30. **The direct telling has not happened**,
and it is the owner's to send.

### What the notice has to get right

**It is not an apology and not an alarm.** Nothing was done wrongly and nothing
members did is affected. One clause was added to describe a record that will
exist when photograph review goes live, and the honest framing is "here is what
changed and where to read it", not "please review our updated terms" — which is
the phrasing everybody has learnt to delete unread.

**It must not imply re-acceptance.** There is no re-acceptance gate and none can
be built without new code, so a line like "by continuing you accept" would be
describing a mechanism that does not exist. The 76 accounts holding
`2026-09-16` keep it.

**It must not be the first time a moderator hears this.** Anybody added to
`ops_config.moderation_admins` should meet the clause before agreeing to help,
not in a broadcast afterwards.

### Draft, for the owner to accept, reword or reject

> **Subject:** A small update to Eraya's Privacy Policy
>
> Hello,
>
> We have added one line to Eraya's Privacy Policy, and we would rather tell you
> about it than let you find it.
>
> Eraya is introducing review of profile photographs before they become visible
> to other members. When somebody reviews a photograph, we keep a record of what
> was decided, when, and which account decided it — and we keep that record even
> if that person later deletes their account, for the same reason we already keep
> safety reports: a decision about whether something was allowed has to remain
> checkable afterwards.
>
> This only ever concerns someone who reviews photographs on Eraya's behalf. If
> that is not you, nothing about your account, your profile or your information
> changes.
>
> You can read the clause under "Keeping and deleting your information" at
> https://eraya.app/privacy. The policy is dated 30 November 2026.
>
> Nothing is required of you, and there is nothing to agree to.
>
> — Eraya
> support@eraya.app

### Practicalities

**English only, and say so.** The policy is English-only and governs in
English — `packages/legal`'s header explains why, and a machine-translated
privacy notice reads exactly like a reviewed one to the person relying on it.

**Send it by hand.** 95 recipients is a morning's work in the Resend dashboard
or an email client, and the activity-digest machinery in
`20261130100100_activity_digest.sql` is deliberately **not** the vehicle: that
is an opt-in engagement channel, nobody has opted in, and using it to deliver a
policy notice would be exactly the conflation of service and marketing mail the
consent model exists to avoid.

**It can be folded into the Stage 5B.2 member announcement**, which is drafted
and also unsent. One email is better than two, provided the policy line is not
buried under the release notes.

## Sequencing

| | |
| --- | --- |
| Removing the foreign key | done, in `20261127100100` (unapplied) |
| The policy bullet | **applied 2026-11-30**, wording above, with `LEGAL_VERSION` bumped |
| Prerequisite for activating content moderation | **the policy bullet** |

The migration can be applied without the policy change, because an unapplied
moderation feature retains nothing. The policy bullet is a prerequisite for
**switching moderation on**, not for landing the schema.

---

## Appendix: the two failures the foreign key caused

Kept because the shape of the bug is reusable, not just its fix.

The column was `references auth.users (id) on delete set null`. Deleting any
account that had reviewed a photograph failed **twice over, independently**:

1. The referential action issues `UPDATE profile_photos SET moderated_by =
   NULL`. `profile_photos_guard_moderation()` is a `before update` trigger that
   raises unless the caller is a moderator or `service_role` — and **a
   referential action carries no JWT**, so `auth.role()` is neither:

   ```
   ERROR:  photo moderation state is not yours to set
   CONTEXT:  PL/pgSQL function profile_photos_guard_moderation() line 26 at RAISE
   SQL statement "UPDATE ONLY "public"."profile_photos" SET "moderated_by" = NULL …"
   ```

2. With that trigger disabled, the same UPDATE violates the attribution
   constraint, which requires `moderated_at is not null AND moderated_by is not
   null` for approved and rejected rows:

   ```
   ERROR:  new row for relation "profile_photos" violates check constraint
           "profile_photos_decision_is_attributed"
   ```

GoTrue connects with its own database role and no request JWT, so the **Admin
API is in exactly the same position** and answered `Database error deleting
user` — an error with nothing in it to suggest a photograph was the cause.

❗ The lesson worth carrying: **a referential action is an unauthenticated
writer.** Any `on delete set null` / `set default` pointing at a column that a
trigger or a NOT-NULL-ish constraint guards will fail, and it will fail at
delete time rather than at migration time — so it survives every migration
test and surfaces only when somebody tries to leave.

### The rest of the schema, audited against that rule

Eight other `on delete set null` references exist (`profiles.city_id`,
`profiles.suspended_by`, `connections.ended_by`, `member_reports.reviewed_by`,
`auth_events.actor`, `payment_events.actor`, and `moderation_actions.actor` /
`report_id` / `target_id`). **None of their target columns is guarded**:
`member_reports` and `moderation_actions` carry no triggers at all, and
`profiles`' triggers guard `account_kind`, the phone-verification fields and
screened text — none of which a nulled `suspended_by` touches. No CHECK
constraint on `profiles` mentions suspension.

Verified rather than reasoned about: a moderator who had **suspended a member
and reviewed a report** — but touched no photograph — deletes cleanly.
`suspended_by` becomes NULL, and the report moves to `member_reports_archive`
through the existing `profiles_archive_reports` trigger. So
`profile_photos.moderated_by` was the only instance of this bug in the schema,
because it was the only set-null target sitting behind both a raising trigger
and a constraint demanding it be present.
