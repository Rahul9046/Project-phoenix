# Expanded relationship eligibility

Admitting adults who have never been married, without Eraya stopping being
Eraya — and without breaking an Android build somebody already has installed.

**The rule is in production and switched off.** Both migrations applied on
2026-12-06 and Android 0.1.8 is published, so steps 1 to 3 of the sequence at
the bottom are done. Nothing is visible to anybody: the switch is shut, so a
never-married profile cannot exist and no member sees the preference control.
What remains is step 4, opening the switch, and step 5, the public copy.

| Gate | State |
| --- | --- |
| `20261206100100` + `20261206100200` | **applied** 2026-12-06 — production went 76 → 78 migrations. `20261125110100` (payments) stays deferred and was withheld during the push |
| `expanded_eligibility_enabled` in `ops_config` | **false** — present and shut, which is how it applied |
| `NEXT_PUBLIC_EXPANDED_ELIGIBILITY` | **unset** — the public copy says nothing |
| Android build that can render the new status | **published** — 0.1.8 / `versionCode` 10, `android-v0.1.8`, and the website download points at it |
| `LEGAL_VERSION` | `2026-12-06`, **deployed** with the merge of #182 |

### What was measured on production after applying

- `relationship_statuses_may_meet` agrees with `packages/eligibility`'s
  `chaptersMayMeet` on **all 450** argument combinations.
- The deck-shaping state of all 133 profiles is **fingerprint-identical** before
  and after: `180a300417c13eca9d9396c52d638dd6`. So are the connection and
  interest fingerprints.
- **Nobody was opted in.** `open_to_never_married` and
  `expanded_eligibility_acknowledged_at` are null on every row, and there are
  zero `never_married` profiles.
- With a member session, a profile that has completed onboarding is **refused**
  the chapter by `profiles_guard_expanded_eligibility`; session-less, the
  support route still works. Verified against isolated accounts in a
  transaction that was rolled back.

❗ **The onboarding-restriction window is 26 accounts, not zero.** The design
note below said all existing members are `onboarding_completed`; production has
**102** completed members and **26** that are not. None of the 26 has a single
connection or photograph and 25 have no chapter at all, so the residual is
confined to abandoned signups — which is the bound the note argues for, at a
number worth stating rather than rounding to none.

---

## What the rule is

One sentence, enforced in Postgres and mirrored on both clients:

> Two people may be introduced unless one of them has never been married — in
> which case the other must be divorced, separated or widowed **and** have
> chosen to meet never-married members. Two never-married members are never
> introduced to each other.

Plus one exception that exists for requirement 9:

> A connection that already exists always may. Withdrawing the preference stops
> new introductions; it does not take away a conversation.

The authority is `public.relationship_statuses_may_meet`. The clients' copy is
`chaptersMayMeet` in `packages/eligibility`, and `npm run eligibility:local`
evaluates the SQL function over all 450 argument combinations and grades the
TypeScript against it, because two copies of one sentence always drift.

### Why a never-married member does not get a preference of their own

Their answer could not matter. Rule 5 refuses the only pair in which it could be
read, so the column is never consulted for them — and
`profiles_never_married_not_open` refuses to store it, rather than accepting a
value the product would then silently ignore. Both clients hide the control from
them for the same reason: a toggle that changes nothing reads as a reach they
have widened.

### Why the existing population cannot be affected

Not by assurance — structurally, and then measured.

The rule's **first branch** answers `true` for any pair in which neither side is
never-married, before the switch, either preference or anything else is
consulted. So no change to the switch, to a default, or to a later branch can
reach the 128 profiles that exist today.

Measured in `npm run eligibility:local` §3: the exact ordered deck of every
established fixture is hashed with the feature off, with it on, with a
never-married population present, and after the kill switch — and all four
hashes have to be identical. The same technique settled the discovery-reach
rollout against production.

---

## The three columns and two switches

| Thing | Where | Default |
| --- | --- | --- |
| `relationship_status = 'never_married'` | `profiles` | the enum value exists; no row can hold it while the switch is shut |
| `open_to_never_married` | `profiles` | **null** — "has not been asked", treated as no |
| `expanded_eligibility_acknowledged_at` | `profiles` | null; **required** before the status can be stored |
| `expanded_eligibility_enabled` | `ops_config` | **false** |
| `NEXT_PUBLIC_EXPANDED_ELIGIBILITY` | the web build | unset |

`open_to_never_married` is three-state and the third state is the requirement.
`null` is not the same as `false`: one is a member nobody has asked, the other a
member who said no. Collapsing them would leave no way to tell "declined" from
"never seen it", which is the difference between a product that asks once and
one that nags. Both render as no option selected.

The acknowledgement is a **check constraint**
(`profiles_never_married_acknowledged`), not a screen. A screen with a sentence
and a button is a habit; the next client or a direct `PATCH
/rest/v1/profiles` goes around it. The database refuses the status without the
timestamp, which is the same argument `create_enums` makes for refusing
"single" in the type rather than withholding it in the UI.

### Why two switches

`expanded_eligibility_enabled` decides **behaviour** and is a database read, so
it changes with one UPDATE and no deploy — activation has to happen after an
Android release, and has to be reversible in seconds.

`NEXT_PUBLIC_EXPANDED_ELIGIBILITY` decides only whether the **public,
signed-out copy** describes the expansion. It is a build-time flag because the
pages that carry that copy are public and have to stay cheap: this site has
already been taken down once by Cloudflare's CPU limit, and a Supabase round
trip on the landing page to decide a paragraph is not a trade worth making.

❗ **Database switch first, copy flag second.** That way round the website is
briefly quieter than the product, which costs nothing. The other way round it
invites somebody to join and then refuses them.

---

## ❗ Why this needs a staged rollout at all

**Adding a value to `relationship_status` crashes every installed Android
build.** Not a blank chip — a thrown `TypeError` while a card renders.

Both clients compiled a closed map from the enum to a translation key. An
unknown value is truthy, the lookup yields `undefined`, and `packages/i18n`'s
`lookup` opened with `key.split(".")`. Every build up to and including **0.1.7**
is affected. There is no app-version header anywhere, no table recording an app
version, and 0.1.4 has no update check at all — so the server cannot tell how
old a client is, and adoption of a fixed one cannot be measured.

Five separate safeguards, each doing a different job:

1. **The switch.** While `expanded_eligibility_enabled` is false,
   `profiles_guard_expanded_eligibility` refuses any write that moves a profile
   into `never_married`. No profile can hold the value, so there is nothing for
   an installed build to fail to render. **This is what makes applying the
   migrations inert.**

1b. ❗ **Only during onboarding** — the same trigger, second rule, and the one
   that closes the crash rather than containing it. A profile that has already
   completed onboarding can never enter the chapter through any
   member-originated route. **102 of production's 128 member profiles are
   `onboarding_completed`** (measured 2026-12-06, not assumed), so not one of
   those can reach the value: not through the website's
   `/onboarding/relationship` (which does **not** redirect a finished member
   away), not through the app's Edit profile screen, and not through a
   hand-written `PATCH`. The other 26 are the window named below; none of them
   has a connection or a photograph. It is also the right product rule on its own
   terms — Eraya's members are divorced, separated or widowed, and "never
   married" is not something that happens to somebody afterwards. It is an
   answer an applicant gives.

2. **The client-capability header.** Both current clients send
   `x-eraya-supports: expanded-statuses`. `discovery_candidates` withholds a
   never-married profile from any caller that has not said so, so the deck an
   old build is handed is the deck it was handed yesterday. Every build
   published before this feature sends nothing, and nothing means no.

3. **`presentable_relationship_status`.** Every card producer passes the status
   through it, and it returns `NULL` for a client that cannot render the value.
   NULL is the one value every installed build already handles, on every screen,
   because a member who has not answered has always been possible. This is what
   keeps the surfaces where a relationship *already exists* — a conversation, a
   connection, a profile reached from one — working rather than crashing.

4. **A tolerant client, from 0.1.8 onwards.** `relationshipLabelKeyFor` replaces
   the closed map and returns null for a value it does not know;
   `packages/i18n`'s `lookup` now treats a non-string key as a missing key. This
   does nothing for a build already installed — those carry the old code — but
   it makes the next enum addition a one-release change instead of two.

### The own-profile read, and why it needed a rule rather than a filter

Both apps read their **own** row straight from `profiles` — not through
`member_profile`, not through `discover_members` — so none of the card-producer
safeguards can reach it. A pre-0.1.8 build therefore throws on its own "You"
profile screen if its row holds a chapter it has never heard of.

There is no server-side way around that. The value cannot be filtered out of a
table read, and **`NULL` is not an escape either** — checked rather than
assumed: `nextRouteFor` runs on every launch and opens with
`if (!profile.relationshipStatus) return routes.relationship`, so a null on a
finished profile would park the member on an onboarding screen that does not
offer the chapter they chose. A truthy unknown value at least routes correctly
and breaks one screen; a null breaks the whole app for them.

So the fix is safeguard 1b: the state cannot arise for anybody who already has
an installed build with history.

#### What is left, exactly

Somebody who signed up on a pre-0.1.8 build, **stopped before finishing
onboarding**, and later completes it on the website as never-married would still
meet the crash in that old app. That is the whole of the remaining window, and
it is bounded three ways:

- it is reachable only for an account that had not finished onboarding — no
  connections, no conversations, no history to lose;
- it is one screen. The routing above still works, so they are not locked out
  of the app, and every other screen renders;
- they are told before they choose.
  `onboarding.relationship.acknowledgeAppNotice` sits inside the
  acknowledgement block on both clients, in all six languages: *"If you already
  have the Eraya app on your phone, update it to the latest version. An older
  version cannot show this answer on your own profile."*

It cannot be closed from the server, and closing it by forcing an app-wide
minimum version would take the product away from members who are not affected at
all — and would not even work, because the update notice in those builds is
advisory and 0.1.4 does not read `app-version.json` at any point.

#### If somebody does need their chapter corrected afterwards

`profiles_guard_expanded_eligibility` bypasses its onboarding rule when
`auth.uid()` is null, which is the same shape `profiles_guard_account_kind`
uses. So the service role can set it for a member who asks.

❗ **The operator must confirm the member is on 0.1.8 or later first.** That
precondition is the entire reason the rule exists, and nothing in the database
can check it for them.

---

## Where the rule is enforced

| Surface | How | Note |
| --- | --- | --- |
| Discovery deck | `discovery_candidates`, via `relationship_statuses_may_meet` | plus the client-capability term |
| "What lies beyond" counts | `discovery_availability` | same clause, so a count and a deck cannot disagree |
| A profile opened directly | `member_profile` | with the connection override |
| The digest's copy of that rule | `member_profile_visible` | `scripts/digest-invariants.mjs` asserts the two carry identical terms |
| Expressing interest | `express_interest`, before anything is written | |
| `member_interests` | `member_interests_guard_relationship` trigger | defence in depth |
| `connections` | `connections_guard_relationship` trigger | INSERT and UPDATE, because a revival is a connection |
| Interests awaiting an answer | `interests_pending_for`, `interests_pending_since` | so the badge, the list and the email agree |
| Photograph bytes | the `storage.objects` SELECT policy | after moderation, isolation and blocking; before the owner's visibility choice |
| `member_photos`, `my_conversations`, `interests_received`, `home_summary` | inherited | each already routes through `member_profile` or `discover_members` |

**Messaging has no trigger, deliberately.** A relationship-eligibility gate
there could only ever refuse a message inside a connection that already exists,
which requirement 9 forbids. `messages`' own policy already requires a
connection, and `connections` is guarded, so the only route to a conversation is
through a pair the rule has already approved. A trigger that can never fire is
not defence in depth; it is a comment that looks like code.

**Nothing reads `entitlements` or `subscriptions`.** Being open to meeting
somebody is not a feature to sell. `npm run eligibility:local` §14 asserts no
fixture has a subscription of any kind, so its passes are free-member passes.

---

## ❗ A revoked plain-SQL function is not a boundary

Found while writing this, measured on the local stack, and worth knowing well
beyond this feature.

`relationship_statuses_may_meet` was written as `immutable` with no `SET`
clause and revoked from `public, anon, authenticated` — the convention every
function in this schema follows. The ACL was correct
(`{postgres=X/postgres,service_role=X/postgres}`). Called through PostgREST:

| declaration | cold, as a member | after 25 service-role calls |
| --- | --- | --- |
| `immutable`, no SET | 403 42501 | **200** |
| `stable`, no SET | 403 42501 | **200** |
| `immutable` + `set search_path` | 403 42501 | 403 42501 |
| `stable` + `security definer` | 403 42501 | 403 42501 |

A `language sql` function with no `security definer` and no `SET` clause is
**inlined**: Postgres substitutes its body into the calling query at planning
time, and afterwards there is no function call left for an EXECUTE check to
attach to. PostgREST runs prepared statements on a pooled connection, so the
plan is built once — under whichever role got there first — and reused. A
non-null `proconfig` makes the function un-inlinable, which is why `set
search_path` closes it. **Volatility is irrelevant**; the table rules it out.

Two functions that predate this one were in the same position:
`disclosed_religion` and `phone_is_verified`. Both are pinned by `alter
function` at the end of `20261206100200`.

**Neither was ever actually reachable.** The bypass needs the service role to
execute that exact RPC on the pool, and nothing calls either of them as an RPC —
they are only called from inside other functions. Both are pure functions of
arguments the caller already holds, so nothing would have leaked. What was wrong
is that the boundary was softer than it read, which is the failure this project
has paid for before. `npm run security:invariants` now refuses any revoked
`language sql` function that carries neither `security definer` nor a `SET`
clause, and `npm run eligibility:local` §2 asserts the refusal **cold and
warm** — the warm case is the one that found this.

---

## Legal and community wording

Three targeted amendments, and `LEGAL_VERSION` bumped to `2026-12-06`.

| Document | Change |
| --- | --- |
| Privacy policy | eligibility sentence extended; a new paragraph naming the two new fields and what they are used for, because both record a choice somebody made |
| Terms of service | a paragraph in "What Eraya is, and is not": who is also admitted, that two never-married members are never introduced, and that nobody is opted in |
| Community guidelines | a conduct paragraph — a never-married member is a guest in somebody else's hard year. The **lede is deliberately unchanged** |

❗ **Bumping `LEGAL_VERSION` asks nobody to accept again.**
`profiles.legal_version_accepted` is written once at signup and there is no
re-acceptance prompt in either client, so every existing member keeps the
version they accepted. That is the right answer for this amendment: no existing
member's obligations changed, nothing was withdrawn, and the expansion cannot
reach them unless they choose it. It would not be the right answer for an
amendment that changed what members are agreeing to, and bumping the constant
is not a substitute for a notice.

The marketing copy is **not** rewritten. "For divorced, separated and widowed
people" stays in the hero, the tagline and the metadata — that is still who
Eraya is for, and broadening it to sound more inclusive is the dilution this
change was asked to avoid. What is added is one plain paragraph under the four
"why Eraya" cards, behind `NEXT_PUBLIC_EXPANDED_ELIGIBILITY`, saying who can
join.

---

## The activation sequence

Each step is a separate decision, and every one of them needs the owner.

1. **Merge the PR.** This deploys the website. Nothing is visible: the migration
   is not applied, so `readOpenness` and `readExpandedEligibility` both answer
   "not available" and every new control renders nothing at all. The legal
   documents DO update, and `LEGAL_VERSION` becomes `2026-12-06` for new
   members.

2. **Apply both migrations, together.**
   ❗ `20261125110100` (payments) is still withheld, so this needs the
   withhold-and-push procedure — move the payment migration aside, parse the
   `db push --linked --dry-run` JSON and require **exactly two** entries, push,
   restore. `supabase/migrations` must end up complete.
   After this, production holds the enum value and every rule, and the switch is
   shut. **Nothing changes for anybody**; the deck fingerprint should be
   identical before and after, and that is worth measuring on production the way
   the reach rollout did.

3. **Build and publish Android 0.1.8.** Version bump, `versionCode` 10, built
   ARM-only with JDK 17 per `docs/09-mobile.md`, signed with Eraya's own key.
   **This is the prerequisite that cannot be skipped**, because it is the first
   build that can render the new status at all. Publish the GitHub release
   first, then the website's download pointer — the tag and asset names are
   load-bearing.

4. **Open the switch.**
   ```sql
   update public.ops_config
      set value = 'true'::jsonb, updated_at = now()
    where key = 'expanded_eligibility_enabled';
   ```
   From this moment a never-married applicant can complete onboarding, and
   existing members see the preference control. Nobody is opted in.

5. **Set the copy flag and redeploy** — `NEXT_PUBLIC_EXPANDED_ELIGIBILITY=true`
   on the Cloudflare deployment. The public paragraph appears.

### Turning it off

One UPDATE, no deploy:

```sql
update public.ops_config
   set value = 'false'::jsonb, updated_at = now()
 where key = 'expanded_eligibility_enabled';
```

Every never-married member leaves every deck, every count, every profile route
and every photograph immediately. **Nothing is deleted and no row is rewritten**
— and an existing connection survives, which is requirement 9 winning over the
switch on purpose.

❗ **What the switch cannot undo.** A never-married profile that already exists
keeps its `relationship_status`; the switch makes it invisible, not absent.
Those members can still sign in, edit their profile and delete their account —
`profiles_guard_expanded_eligibility` tests the *transition* into the status and
not the state, precisely so withdrawing eligibility does not make somebody's
account unusable. And `open_to_never_married` is a member's own answer: like
`photo_visibility` and `discovery_reach`, **it is never reset on their behalf**.
Withdraw the control if the feature is retired; do not rewrite the preference.

---

## Checks

| Command | What it proves | Result |
| --- | --- | --- |
| `npm run eligibility:local` | the whole rule against real rows, through the real API — §16 performs the legacy own-profile read with v0.1.7's exact select list and no capability header, and §17 sweeps every legacy surface and renders what came back through v0.1.7's own renderer | 118/118 |
| `npm run eligibility:local:mutations` | that each control **fails when its rule is removed**, including the onboarding restriction both ways round — dropped, and reading `new.onboarding_stage` instead of `old` | 13/13 |
| `npm run security:invariants` | structure, including the new no-inlinable-boundary rule | 63/63 |
| `npm run digest:invariants` | that the digest's copy of the visibility terms moved with `member_profile` | 155 held, 2 pre-existing failures (both about the runbook's Vault and curl lines, unrelated) |
| `npm test` | the shared rule over every combination, symmetry included, plus `legacy-chapter-rendering.test.ts` — v0.1.7's closed label map and pre-hardening `lookup`, carried verbatim, with a must-fail control that requires them to throw | 299/299 |
| `npm run i18n:check` | 873 keys × 5 locales | pass |
| `npm run typecheck`, `lint`, `mobile:lint`, `build` | both apps | pass |

What has **not** been done, and should be said in the same breath: nothing has
been exercised on a physical Android device, no APK exists, and nothing has been
applied to or measured against production.
