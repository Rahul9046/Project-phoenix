# Moderation attribution, and what survives an account deletion

Why `profile_photos.moderated_by` keeps a uuid after the moderator's account is
gone, what that uuid is, and the one place the Privacy Policy does not yet say
so.

Written for Stage 5B.3B.2, along with the removal of the foreign key on that column.
Nothing here is live: `20261127100100_content_moderation.sql` is unapplied and
content moderation has never been switched on.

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

## ❗ The gap in the Privacy Policy

`packages/legal/src/privacy.ts`, section `deletion`, promises:

> Deleting your account deletes or de-identifies the personal information
> associated with it, including your profile, your answers, your photos, your
> interests and your connections.

and then lists four things that survive it. One is about safety reports:

> Safety reports made about you, or by you, are kept after your account is
> deleted — the category, what was written, when, and the account identifiers
> of both people.

**Moderation decisions are not safety reports, and are not covered by that
bullet or any other.** A report is something a member files; a photograph
decision is something a moderator makes. Nothing in the policy currently tells
anybody that reviewing a photograph leaves an identifier behind which outlives
their account.

This is not academic. The only moderator configured in production today
(`ops_config.moderation_admins`) is an **ordinary onboarded member account** —
`account_kind = 'member'`, onboarding completed — not an operator-only login. So
the deletion promise in the policy applies to that person in full, and a
moderator who is also a member is the normal case rather than an edge one.

### Proposed correction — not applied

The smallest change that closes it is one more bullet in the existing
`deletion` list, beside the reports bullet. **Suggested wording, for the owner
to accept, reword or reject:**

> If you reviewed photographs as a moderator, the record of each decision is
> kept after your account is deleted — what was decided, when, why a refusal
> was a refusal, and an identifier for the account that decided it. Your
> profile, photographs and messages are not kept with it. We keep these for the
> same reason we keep safety reports: a decision about whether something was
> allowed has to remain checkable and correctable afterwards.

Deliberately **not** written into `packages/legal/src/privacy.ts` by this
change. Member-facing legal copy is the owner's to approve, and a policy edit
made quietly alongside a schema change is the wrong way for a disclosure to
reach anybody.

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

## Sequencing

| | |
| --- | --- |
| Removing the foreign key | done, in `20261127100100` (unapplied) |
| The policy bullet | **proposed only**, above |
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
