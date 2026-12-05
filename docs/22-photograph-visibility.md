# Photograph visibility

A member can keep their photographs for mutual connections instead of showing
them to everybody Eraya could introduce them to.

Beta testers asked for this, and the ask was specific: willing to be on Eraya
with a face, not willing to be on Eraya with a face that every eligible
stranger could open. Until now the product had an answer to the first request
and not the second — upload a photograph and every eligible member sees it, or
upload nothing and look like a profile somebody abandoned halfway.

Free, for every member, permanently. Nothing here reads `entitlements` and
nothing should: a safety setting behind a subscription makes the free product
deliberately less safe rather than the paid one better.

---

## The two settings

`profiles.photo_visibility`, a two-value enum.

| Value | What it means |
| --- | --- |
| `eligible_members` | Anybody who may be shown you can see your photographs. **The behaviour the product has always had, and the column default.** |
| `connections_only` | Your photographs are withheld until the two of you are mutually connected. |

**Every profile that existed when the migration ran was backfilled with
`eligible_members`**, so nobody's profile changed appearance because this
shipped, and nobody has to visit a screen to keep what they had.
`npm run security:invariants` asserts that default from the migration text,
because a runtime probe cannot tell "the default preserves existing members"
from "the default happens to suit a new account".

What `connections_only` does **not** change: the member's name, age, city,
relationship status, religion, languages, their own words, or the verification
marks. They stay discoverable, openable and contactable. This withholds a
photograph, not a person — which is why the visibility term lives in
`member_profile`'s SELECT list and never in its WHERE clause.

### A one-sided interest unlocks nothing

In either direction. Expressing interest is not a connection, and a product
where sending interest bought you a photograph would have invented a currency —
interest spent to see a face — which is the dynamic Eraya exists to avoid. Both
people choose, or nobody sees anything.

### An ended connection locks it again

`photos_are_unlocked` requires `ended_at is null`. `connections` keeps the row
when either person ends it, because the conversation it held is part of what
happened, and `express_interest` revives it — `on conflict do update set
ended_at = null` — so the unlock comes back with the connection.

"Visible to mutual connections" has to mean the connection that exists now. A
member who ends a connection and whose photograph stayed visible to the other
person afterwards would have been told this setting protects them when it does
not.

**The visible consequence, so nobody has to discover it:** on an ended
conversation the other person's photograph becomes the placeholder again. It
only ever happens to a member who chose `connections_only`.

---

## Where it is enforced

In the database and in the storage authorization layer — never in a client.
Two clients are in the wild, eraya.app and Android v0.1.5, and neither knows
this migration happened. A preference honoured in application code is honoured
by the builds that ship after it and by nobody who already has the app.

| Layer | What it closes |
| --- | --- |
| `storage.objects` SELECT policy | The **bytes**. A direct GET, a new signed URL, the batch sign call, and a folder listing. |
| `visible_photo_path` / `visible_photo_count` | The card carries no path and no count — zero, not the real number, so a count cannot leak what the setting withholds. |
| `member_photos()` | The profile screen is handed nothing to try. |
| `member_card.photos_restricted` | Lets a client say *why* there is no photograph instead of rendering somebody as a member who never added one. |

One authority, `public.photos_are_unlocked(owner, viewer)`, called by all four,
so the rule cannot drift between the storage policy and the card.

It fails closed three ways: a null owner or viewer, a profile row that cannot be
read (the `coalesce` lands on `connections_only`), and an ended connection.

### There is no blur anywhere in this

A blurred photograph is the original photograph, delivered. The only honest
implementation of "you cannot see this yet" is not sending it.

### Precedence

Blocking, demonstration isolation, moderation state and suspension all take
precedence, and that is structural rather than a matter of ordering care: the
visibility term is ANDed **after** `photo_is_publishable`, `may_meet` and
`not_blocked`, so it can only ever narrow what they allowed. It cannot loosen
anything they closed.

The owner's own folder and `is_moderator()` are checked **above** it. A member
who restricts their photographs has not hidden them from themselves, and a
visibility preference is not a veto over moderation — a moderator reviewing a
photograph has to be able to look at it.

### `photos_restricted` is one bit, and it tells the truth

True only when there is genuinely a reviewed, permitted photograph the caller
cannot see. False for a member who owns no photograph at all, even if they have
restricted them — otherwise "photographs are visible once you connect" would be
a promise about something that does not exist.

What it discloses is that the member has a photograph and has chosen to restrict
it. That is exactly the fact the placeholder communicates, and the member chose
the restriction; they did not ask for the restriction itself to be a secret. It
never says how many, which, or when.

---

## ❗ The revocation delay

**A signed URL already issued goes on working until it expires, and so does an
image already on somebody's device.** Both clients call
`createSignedUrl(path, 3600)`, and a signed URL is a self-contained token the
storage service validates on its own without re-consulting the policy.

**The worst case, stated exactly:** a member who has had photographs visible and
then restricts them is exposed to anybody who loaded a card in the preceding
hour, for the remainder of that hour. Nothing invalidates a picture already
cached by a browser or by `expo-image`.

This is **measured, not assumed**. `npm run privacy:local` §15 mints a URL,
changes the setting, fetches the URL again, and reads the expiry out of the
token itself to assert the bound:

```
note  the already-issued signed URL still returns 200 -- expected, and NOT closed here
ok    a signed URL issued before the change KEEPS WORKING until it expires
note  that URL expires in 3600s -- the whole of the exposure window
ok    ...and the window is bounded by the one-hour signature, not indefinite
```

If that assertion ever fails, the signed-URL model has changed and this section
needs revisiting.

What **is** guaranteed from the moment the migration is applied: no new signed
URL can be minted, and the bytes cannot be fetched directly — by a remembered
path, a guessed one, or with no session at all.

The member is told this on the screen, before they choose, in all six
languages: `photos.visibility.delay`. `photo-privacy.test.ts` asserts that every
translation names the window rather than gesturing at it, and that no string in
the panel says `immediately`, `instantly`, `revoke` or `no longer see`.

### Three things that would close more of it, and are not done

| Option | What it costs |
| --- | --- |
| A shorter signature lifetime | Cheap. Trades the window against re-signing every list on every scroll. |
| Rotating the object path when the setting changes | Closes it almost entirely. Means moving every file and rewriting every `profile_photos.storage_path` inside one transaction that can fail halfway. |
| Proxying the bytes through a request that re-checks the policy | Closes it completely. Replaces a signed URL with a server that must stay up and be paid for. |

The existing one-hour expiry is not widened. The same limitation, for the same
reason, is already recorded for blocking in
`20261126120100_photograph_block_enforcement.sql` and for account-kind isolation
in [19-demonstration-isolation.md](19-demonstration-isolation.md).

---

## The clients

The control is in **account privacy settings** on both: `/account/privacy` on
the web, `you/privacy` in the app. It sits above the policy statements on that
screen, because it is the only thing there a member can act on.

Both read the current value before rendering anything, and **render nothing at
all when they cannot read it** — including the window between the code deploying
and the migration being applied. A live control whose writes cannot land would
have a member select "only my connections", see nothing happen, and every
eligible member would still be able to open their photographs. The web's
activity-email panel takes the same precaution for a less consequential reason.

Writing is an ordinary own-row `UPDATE` on `profiles`, the same path religion
and city take. No new function for a future migration to forget to re-grant, and
the id comes from the session rather than a parameter.

### The placeholder reuses the monogram

Nothing visual is added to the tile — no padlock, no blur, no silhouette. The
monogram is already a considered stand-in rather than a gap, so it does not need
decoration to stop looking broken, and a padlock over a stranger's face would
read as a tease.

| Surface | What it shows |
| --- | --- |
| Discovery card, profile gallery (app) | The monogram, plus a short label under the initial |
| Introduction card, profile (web) | The monogram, plus the full sentence beneath the summary |
| Rows — connections, messages, home | The monogram. The accessible name carries the reason; the second line belongs to the last message |

The sentence is worded as a fact about the other member — "{name} shares
photographs once you have both chosen each other" — rather than as a
restriction on the reader, who has done nothing.

### Installed Android builds

**v0.1.5 keeps working exactly as it does today.** PostgREST serialises a
composite as a JSON object and both clients map it field by field, so
`photos_restricted` is a key neither of them knows about and neither of them
reads. An installed build receives a null `photo_path`, renders the monogram it
already renders for a member with no photograph, and never shows the
explanatory line.

The boundary holds for it regardless, because the boundary is the storage policy
and not the field. The cost is cosmetic and one-directional: an older build
shows a restricted member as somebody without a photograph, which is the state
the product already handles well.

`photo_visibility` is a **new** enum type, never a new value on an existing one,
and that distinction is the difference between a safe change and a crash.
Adding a value to an enum the clients already map makes the label lookup answer
`undefined`, `t(undefined)` throws, and every installed APK dies on the screen
that renders it. A brand new type cannot do that, because no installed build
reads it.

---

## Validating it

| Command | What it proves |
| --- | --- |
| `npm run privacy:local` | 113 live requests through the real REST and Storage APIs: both modes, persistence, a one-sided interest, a live connection, an ended one, blocking, moderation state, account kind, the owner, a moderator, suspension, a remembered path, direct and anonymous access, the signed-URL window, and switching back |
| `npm run privacy:local:mutations` | That each of **seven** controls, removed one at a time, makes named assertions **fail** — and the three fail-closed branches the Storage API cannot reach |
| `npm run security:invariants` | Structure only: the controls exist, the default is the old behaviour, the policy still checks all four things in the right order |
| `npm test` | The copy: the delay is disclosed in six languages, nothing overpromises, `{name}` survives translation |

Both local commands need Docker and refuse any non-localhost target with no
override — they create accounts, upload image bytes, write connections and
blocks, suspend an account and delete one. See
[18-local-validation.md](18-local-validation.md) for the stack bootstrap, which
does not work the obvious way.

### What the mutation check found

Two things, both worth knowing.

**The probe's anonymous-caller assertions are not evidence about this term.**
The policy is `to authenticated`; an anonymous caller uses `anon`, so it is
refused before the policy body is reached and stays refused with every clause in
that body deleted. Expecting those to fail reported a hole in the probe that was
a hole in the mutation check.

**`photos_are_unlocked`'s own `security definer` marker is currently
redundant.** Every caller is itself `security definer` and owned by `postgres`,
which carries `rolbypassrls`, so by the time execution arrives there the
effective user already bypasses `profiles`' row-level security — with the marker
removed, all 113 assertions stayed green. The load-bearing one is
`photos_unlocked_for_me`, which the storage policy enters as `authenticated`;
drop the marker there and every photograph read in the product fails with
`permission denied for function photos_are_unlocked`.

The marker is kept and asserted anyway, as defence against one future change: a
caller that is not definer, or a grant that lets a client role enter the function
directly. `photo_is_publishable` in `20261127100100_content_moderation.sql` is
that exact shape.

---

## Deploying it

The migration is **not applied to production** and the code is **not deployed**.
Order matters:

1. **Apply the migration first.** `supabase db push`. Until it lands, both
   clients answer `available: false` and render no control — which is correct,
   but means the feature does not exist yet.
2. **Then deploy the web.** Merging to `main` does this.
3. **Android needs a release** to show the control and the placeholder sentence.
   v0.1.5 is unaffected and safe either way; see *Installed Android builds*.

The reverse order is safe but useless: the web would deploy with the panel
hidden and show it on the first render after the migration.

## ❗ Rolling back: the preference column must never be reset

This section said, until 2026-12-05, that rolling back was an `UPDATE` setting
every row to `eligible_members`. **That is now wrong and must not be done.**
It is corrected here rather than deleted, because the old instruction is the
kind that gets remembered and repeated.

It was true for exactly as long as every row held the backfilled default. The
day the web deployed, members began making a choice, and **a member has chosen
`connections_only` in production** — measured, not assumed. Setting every row
to `eligible_members` would publish the photographs of somebody who asked for
them to be private, which is the one outcome this feature exists to prevent,
and it would do it silently and irreversibly: nothing records what the value
used to be.

There is no narrower version of that statement either. The backfill wrote
`eligible_members` to everybody and left no marker, so **a deliberate
`connections_only` is indistinguishable from any other row** — there is nothing
to exclude from a `WHERE` clause, and no audit trail to restore from.

So the rollback is:

| Want | Do |
| --- | --- |
| Stop offering the control | Hide the panel on both clients. A deploy, and an Android release. |
| Stop enforcing the restriction | **Not available.** It would expose photographs a member restricted. |
| Undo one member's own choice | Only that member can, on their own screen. |

A member who wants their photographs public again sets the control back
themselves. That is the whole of it, and it is the correct amount of power for
anybody else to have over it.

**Dropping the column is also off the table** for the same reason: it is the
reset above with extra steps. (Mechanically both clients read
`photos_restricted` as `false` when the attribute is absent, so they would
survive it — that was never the problem.)
