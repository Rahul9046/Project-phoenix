# Demonstration accounts

How Eraya keeps a fabricated profile and a real member from reaching each
other, in either direction, and what that cannot cover.

Migration: `supabase/migrations/20261126110100_demonstration_isolation.sql`.
Runtime proof: `npm run demonstration:local`, non-vacuity:
`npm run demonstration:local:mutations`.

---

## Why it exists

Two reasons, and the second is the one that forced it.

**App Review needs an account.** Apple's Guideline 2.1(a) asks for working demo
credentials and a back end that is switched on. On most products that is a
login. On Eraya the thing a reviewer is asked to exercise is *meeting people*,
and the people are real: a reviewer doing the job properly expresses interest in
somebody, opens a conversation, sends a message, then reports and blocks them.
On the live product every one of those actions lands on a divorced, separated or
widowed adult who signed up to meet someone and has just been approached and
dropped by a stranger who was never looking.

**Eraya already has five fabricated profiles facing real members.** They were
seeded on 2026-09-28 to make a new member's discovery non-empty, and by
2026-11-28 real members had expressed interest in them 154 times. That was an
owner decision, taken knowingly, and it is the thing this migration exists to
end: the profiles have to stop appearing to genuine members without their own
history being deleted.

Filling a reviewer's discovery with demonstration profiles was the earlier plan
and is not a boundary — it is arithmetic that gets weaker as the real population
grows. Writing "please practise on B" in the App Review notes is not a control
either; it is a request, made to somebody with no way to tell which profiles are
real.

---

## The rule

**An account meets only accounts of its own kind.** Symmetric, total, enforced
in the database.

`profiles.account_kind` is an enum — `member` or `demonstration` — defaulting to
`member`, so applying the migration changes nothing for anybody who already
exists. `public.accounts_may_meet(a, b)` is the single definition, called from
every place that decides visibility or contact, and it fails closed: a missing
profile on either side answers false.

A demonstration account is **not a privilege**. Same sign-in, same row-level
security, same entitlements, no moderator rights, no bypass. It can see less
than a member, never more.

Nobody can change their own kind. The column privilege is revoked from
`authenticated`, and `profiles_guard_account_kind` refuses the change anyway
whenever `auth.uid()` is not null — which is every caller except the service
role. Both directions are refused: a member who could mark themselves
`demonstration` would vanish from every real member's discovery while still
appearing to be in the product, and nobody would diagnose that.

---

## Where it is enforced

Writing was the easy half. The surfaces that **read what already exists** are
where a conversion actually leaks, because marking an account is something done
to an account that has a history.

| Surface | Control |
| --- | --- |
| Discovery | `discover_members` compares `account_kind`, before `LIMIT`, so paging stays correct |
| A profile by id | `member_profile` calls `accounts_may_meet` |
| Expressing interest | `express_interest` checks before it writes anything |
| `member_interests` writes | `member_interests_guard_kind` trigger, via `accounts_may_meet_now` |
| `connections` writes | `connections_guard_kind` trigger, INSERT **and** UPDATE, same |
| `messages` writes | `messages_guard_kind` trigger, same |
| Reading a conversation | `messages` SELECT policy requires `may_meet` on the other party |
| The connection row | `connections` SELECT policy, same |
| Outgoing interests | `member_interests` SELECT policy, same |
| Photograph bytes | `storage.objects` SELECT policy, same |
| The admirer count | `interests_received_count` filters on kind |

`interests_received`, `my_conversations` and `member_photos` need no clause of
their own: each reaches a profile through `cross join lateral member_profile()`
or `exists (select 1 from member_profile())`, and a lateral over a
set-returning function that returns nothing drops the row. That is the same
mechanism that already removes a blocked person's conversation from the inbox.

### `may_meet` and why it is a function

Row-level security expressions run as the *querying* role, so a policy may only
call something that role can execute. `accounts_may_meet` takes two arbitrary
ids and is granted to nobody. `public.may_meet(other uuid)` supplies the
caller's own id from `auth.uid()` and is granted to `authenticated`.

It must be a `security definer` function and **not** an inline subquery. The
predicate reads `profiles.account_kind` for somebody who is not the caller, and
`profiles`' own row-level security allows a member to read only their own row —
inline, the comparison is null for every other account and the policies hide
every photograph and every conversation in the product. The content-moderation
migration records the same trap costing the same mistake.

What granting it gives away: for an id the caller already holds, whether that
account is of the caller's own kind. No profile content, and the alternative is
not a safer boundary but a broken product.

### `accounts_may_meet_now`, and why the three write guards do not share the read path

The read surfaces answer through `accounts_may_meet` / `may_meet`, which are
`stable`. The three BEFORE triggers answer through
`accounts_may_meet_now`, which is `volatile` and takes `for key share` on both
profile rows. That split is not tidiness. It was a defect, found by running two
concurrent sessions rather than by reading the migration:

1. The conversion holds `select … for update` on the five profile rows.
2. A member calls `express_interest` on one of them. The insert into
   `member_interests` needs the foreign key's KEY SHARE lock on those same
   rows, and KEY SHARE conflicts with FOR UPDATE, so the call **blocks**.
3. The conversion commits. The member unblocks and the insert proceeds.
4. The guard re-checked and **passed**, and a cross-kind interest row committed.

The guard is volatile plpgsql, but `public.accounts_may_meet(new.from_id,
new.to_id)` has no FROM clause, so plpgsql evaluates it as a *simple
expression* against the snapshot already active for the statement — taken
before the statement waited. A lock defers a write; it does nothing to refresh
what the write then sees. A locking read is the fix, because it follows the
row's update chain and returns the version the committed conversion left
behind.

Measured, not supposed: with the lock removed from `accounts_may_meet_now` but
its fresh read kept, the leak comes back. The lock is the load-bearing part.

❗ **This makes the conversion procedure's `select … for update` load-bearing.**
A conversion run as a bare `update public.profiles set account_kind = …` takes
only FOR NO KEY UPDATE, which does **not** conflict with KEY SHARE, so the
guards would never wait and the race would be open again. Convert with the
transaction below, or not at all.

`npm run demonstration:local:concurrency` is the proof. It parks a member's
interest, reciprocal interest, connection revival and message on the
conversion's lock in turn, and asserts on what commits.

---

## ❗ The window this cannot close

**A signed photograph URL keeps working for up to an hour after a conversion.**

Both clients call `createSignedUrl(path, 3600)`. A signed URL is a
self-contained token that the storage service validates on its own; it does not
re-consult the policies above. So a URL issued in the hour before an account is
converted goes on resolving until it expires, and nothing in the database can
recall it.

What that does and does not mean:

- It is bounded, at one hour, and it shrinks to nothing after that.
- It only affects URLs **already issued**. From the moment of conversion no new
  one can be signed across kinds — proved at issue time, not only at fetch time.
- The mobile client memoises signed URLs in process and re-signs a minute early,
  so a running app holds at most an hour-old URL and cannot refresh it
  afterwards.

There is no honest way to shorten it without shortening the TTL for everybody,
which would put a storage round trip into every scroll on Indian mobile data.
The accepted answer is to convert accounts at a quiet hour and to state the
window rather than imply it does not exist.

---

## What is deliberately preserved

Nothing is deleted. Interests, connections, messages, photographs,
subscriptions and payments all stay exactly as they were — the probe asserts the
row counts are unchanged across a conversion, and that the financial rows are
byte-identical.

Members can no longer reach a converted account's history through ordinary
surfaces; the service role still can, and so does a moderator where the product
already gave them sight. That is what makes support and any legally necessary
retrieval possible after a conversion.

### What a member sees

Nothing broken, and nothing untrue. Verified in a browser against a local stack,
signed in as a member who had a connection and a two-way conversation with an
account that was then converted:

| Surface | What it shows |
| --- | --- |
| `/connections` | The genuine connection only. The converted one is simply absent — no placeholder, no error |
| `/connections/<converted id>` | 404 |
| `/discovery` | Genuine members only |
| `/discovery/<converted id>` | 404 |
| `/home` | Introductions, connections and counts all consistent |

The 404 is the same treatment a blocked member's conversation already gets, so
it is the product's existing behaviour rather than something new. It is not
misleading — in particular it never suggests the person left, went quiet, or
chose not to reply.

---

## Deploying it without deploying content moderation

These are separate decisions and must stay separate: photograph moderation needs
a staffed queue before it is switched on, and demonstration isolation does not.

`20261128100100_demonstration_accounts.sql` — the first attempt at this
boundary, now deleted — could not be deployed alone. It re-declared
`discover_members` in a form that calls `public.visible_photo_path(uuid)` and
`public.visible_photo_count(uuid)`, which exist only in
`20261127100100_content_moderation.sql`:

```
ERROR:  function public.visible_photo_path(uuid) does not exist
LINE 47:     public.visible_photo_path(p.id),
```

This migration is built against the schema production actually has, and its
timestamp sits between the newest applied migration and the moderation one, so
it applies contiguously on its own. Withhold the deferred files and
`db push --dry-run` names exactly one migration.

`20261127100100` is amended to carry the boundary forward — the `account_kind`
comparison in its `discover_members`, the `accounts_may_meet` call in its
`member_profile`, and `may_meet` in its storage policy — because it legitimately
re-declares all three and would otherwise undo them when it lands. The isolation
probe passes on **both** schema shapes, which is how that is checked.

---

## Converting an account

Membership of the demonstration population is a service-role act. There is no
RPC, no admin screen and no flag: it is one transaction, run by hand, and the
transaction checks its own preconditions and aborts itself rather than trusting
whoever is reading the output.

`scripts/sql/convert-demonstration-accounts.sql` is that transaction. What it
refuses, each proven by breaking it:

| Precondition | What happens if it differs |
| --- | --- |
| The reserved `@seed.eraya.invalid` domain names exactly 5 accounts | aborts, naming the count it found |
| Those 5 are exactly the ids recorded in the Stage 5B.3A inventory | aborts, printing both sets |
| All 5 are still `account_kind = 'member'` | aborts rather than completing a partial re-run |
| The UPDATE changes exactly 5 rows | aborts |
| Afterwards, exactly those 5 profiles are demonstration accounts | aborts |
| No count of interests, connections, messages, photographs, payments, subscriptions or profiles moved | aborts, printing the pair that moved |

Every failure is a `raise exception`, so the `commit;` on the last line of the
file performs a ROLLBACK. **Nothing depends on an operator noticing a row
count.** Running the file twice in a row aborts the second time rather than
quietly doing nothing.

It also sets `lock_timeout = '5s'`: if the five rows cannot be taken promptly
the transaction gives up instead of queueing real members behind it.

The id list inside the file is the independent cross-check, not the selector.
Provenance selects; the list confirms the provenance query found the accounts
that were actually reviewed. Either alone is weaker than both.

---

## ❗ If the boundary has to be shut off in a hurry

**Do not revert `account_kind` to `'member'`.** It is the only action that hands
five fabricated profiles back to the whole real population, and it is therefore
the last thing to reach for rather than the first. Reverting is a deliberate
decision to abandon the isolation, not a recovery step.

What the already-shipped controls actually close, measured by
`npm run containment:local` with the account left as `'member'` — that is, in
the case where the isolation itself is what failed:

| Layer | Discovery | Profile | Photo list | Photo bytes | Interest | Connection | Message |
| --- | --- | --- | --- | --- | --- | --- | --- |
| nothing | open | open | open | open | open | open | open |
| `suspended_at` | **closed** | open | open | open | **closed** | **closed** | **closed** |
| + stage demotion | closed | **closed** | **closed** | open | closed | closed | closed |
| + a block from the account | closed | closed | closed | **closed** | closed | closed | closed |
| + rotated photo paths | closed | closed | closed | closed | closed | closed | closed |

Three things in that table are worth knowing before an incident rather than
during one:

- **Suspension is not containment.** `discover_members` filters on
  `suspended_at`; `member_profile` does not, and neither does the storage
  policy. A suspended account's profile opens by id and every photograph is
  still fetchable.
- **Demoting `onboarding_stage` is what closes the profile**, and with it
  `member_photos`, `interests_received` and `my_conversations`, which all reach
  a profile through `member_profile`.
- **Blocking closes the photograph bytes — but only since
  `20261126120100_photograph_block_enforcement.sql`.** ❗ Until that migration
  this row of the table read **"still open"**, and the reason is worth
  remembering: the policy checked `member_blocks` in both directions with an
  *inline subquery*, which is evaluated as the calling member, and
  `member_blocks` RLS is `auth.uid() = blocker_id`. A row saying this account
  blocked that member was invisible to that member, so the check was vacuous.
  It now goes through `public.not_blocked(uuid)`, a `security definer` function
  that can see a block row the caller does not own. See
  `npm run blocks:local`.

Rotating the object names — moving each object to a fresh name in the same
folder and updating `profile_photos.storage_path` to match — is therefore no
longer *required* to close the bytes. It is kept as the belt to that braces,
because it is the one layer that depends on no block row and no policy being
correct, which is worth having when the policy is what is in doubt. Not a
deletion, and reversible by moving them back.

So the containment procedure, in order, keeping `account_kind` as it is:

```sql
begin;
-- 1. Out of discovery, and no new interest, connection or message.
update public.profiles
   set suspended_at = now(), suspension_reason = 'contained pending investigation'
 where id in (select u.id from auth.users u
               where u.email like '%@seed.eraya.invalid');
-- 2. Out of member_profile, and so out of every list that reaches through it.
update public.profiles
   set onboarding_stage = 'onboarding_started'
 where id in (select u.id from auth.users u
               where u.email like '%@seed.eraya.invalid');
commit;
```

Then rotate the photograph paths if the bytes matter — move each object to a
fresh name in the same folder and update `storage_path` in the same breath.

Lifting all of it restores the accounts exactly: no row is deleted at any
layer, which `containment:local` asserts by putting everything back and
re-measuring.
