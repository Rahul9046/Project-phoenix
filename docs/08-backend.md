# Backend

Supabase provides the database, authentication and row-level authorisation.
There is no separate API server: the Next.js app talks to Supabase directly, as
the signed-in member, and Row Level Security decides what that member can see.

## Environment

Copy `.env.example` to `.env.local` and fill it in. `.env.local` is git-ignored
and must stay that way — it holds a key that bypasses every security policy.

```
cd apps/web && cp .env.example .env.local
```

The env files live beside the app that reads them, not at the repo root — Next.js
loads them from its own project directory.

| Variable | Where it comes from | Exposed to the browser |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Project Settings → API → Project URL | Yes |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Project Settings → API Keys → publishable (`sb_publishable_…`) | Yes |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Legacy alternative, if the project has no publishable key | Yes |
| `SUPABASE_SECRET_KEY` | Project Settings → API Keys → secret (`sb_secret_…`) | **No** |
| `SUPABASE_SERVICE_ROLE_KEY` | Legacy alternative | **No** |
| `NEXT_PUBLIC_SITE_URL` | Your origin. `http://localhost:3000` locally | Yes |

The publishable/anon key is safe in the browser — it identifies the project and
nothing more. Everything it can reach is governed by the RLS policies. The
secret key is a different thing entirely: it ignores those policies. It must
never be prefixed `NEXT_PUBLIC_`, never appear in client code, and never be
committed.

`apps/web/src/lib/supabase/env.ts` accepts either key generation, so a rotation from anon to
publishable needs no code change.

## Migrations

Everything about the schema lives in `supabase/migrations/`, in order:

| Migration | What it does |
| --- | --- |
| `…090100_create_enums` | `relationship_status`, `gender`, `onboarding_stage` |
| `…090200_create_cities` | Cities table |
| `…090300_create_languages` | Languages table |
| `…090400_create_profiles` | Profiles, keyed to `auth.users` |
| `…090500_create_profile_languages` | Join table |
| `…090600_create_waitlist` | Landing-page signups |
| `…090700_create_triggers` | Profile on signup, phone mirror, `updated_at` |
| `…090800_enable_rls` | RLS on every table, with policies |
| `…090900_seed_reference_data` | The original launch cities and the languages |
| `…101500_restrict_function_execute` | Revokes EXECUTE on the trigger functions |
| `…100100_create_membership_enums` | `membership_tier`, `subscription_status`, `payment_provider` |
| `…100200_create_membership_plans` | The catalogue and its prices |
| `…100300_create_entitlements` | Per-tier capabilities |
| `…100400_create_subscriptions` | One row per term |
| `…100500_membership_rls` | RLS for the three membership tables |
| `…100600_seed_membership` | The four plans and every entitlement |
| `…140100_name_membership_plans` | Plan names and descriptions |
| `…100100_cities_all_india` | State, country, search terms, trigram index |
| `…100200_seed_cities_india` | 493 cities, every state and union territory |
| `…100300_search_cities` | Ranked search RPC |
| `…100400_search_cities_tiebreak` | Deterministic order for same-named cities |
| `…100100_create_connection_tables` | Blocks, interests, connections, messages, reports |
| `…100200_discovery_and_rls` | `member_card`, the four member RPCs, RLS for all five tables |
| `…150100_city_coverage` | Counts of cities and states, for marketing copy |
| `…150200_search_cities_fuzzy` | Trigram fallback so a misspelling still finds the city |
| `…150300_close_waitlist_writes` | Drops the public insert policy on `waitlist` |

Apply them with the Supabase CLI:

```
npm i -g supabase          # if not installed
supabase link --project-ref <your-project-ref>
supabase db push
```

Never create a table by hand in the dashboard. A schema that only exists in one
project cannot be reproduced, reviewed, or rolled back.

## Types

`apps/web/src/lib/supabase/database.types.ts` is hand-written to match the migrations and is
shaped exactly like the generated file, so it can be replaced once linked:

```
supabase gen types typescript --linked > apps/web/src/lib/supabase/database.types.ts
```

Do that after any schema change, in the same commit.

## Clients

| Module | Runs in | Notes |
| --- | --- | --- |
| `apps/web/src/lib/supabase/client.ts` | Browser | Singleton |
| `apps/web/src/lib/supabase/server.ts` → `createClient` | Server Components, actions, route handlers | Per request, never shared |
| `apps/web/src/lib/supabase/server.ts` → `createAdminClient` | Server only | Bypasses RLS. Administrative use only |
| `apps/web/src/lib/supabase/proxy.ts` | `apps/web/src/proxy.ts` | Refreshes the session on every request |

`proxy.ts` is the Next.js 16 name for what used to be `middleware.ts`. It must
sit beside `app/`, which in this layout means `apps/web/src/proxy.ts`.

## Authentication

| Method | Status |
| --- | --- |
| Google | Real — Supabase OAuth |
| Apple | Real — Supabase OAuth |
| Facebook | **Off.** Credentials are correct; the Meta app is in Development mode |
| Email | Real — magic link (`signInWithOtp`) |
| Phone OTP | **Mocked** — no SMS provider chosen |

Facebook was `enabled = true` until 2026-11-25 and had never once worked:
`auth.identities` has never held a Facebook identity, while `auth_events` showed
three Facebook "successes". Until Meta grants Business Verification and App
Review of the `email` permission, only app admins, developers and testers can
reach the consent screen, so the button was a dead end on the first screen of
the product.

Switching it off at the project was enough for the **website**, which reads
`/auth/v1/settings` and dropped the button within its five-minute revalidate
window with no deploy. The **app does not yet benefit**: every installed build
up to and including v0.1.3 compiles its own provider list, so it still shows a
Facebook button, which now fails in-app with Supabase's "provider is not
enabled" instead of opening a browser. The source no longer hardcodes the list
(`fetchAvailableProviders`), but that only reaches members in the next release.

Flip `enabled` back to `true` in `supabase/config.toml` and run
`npm run config:push` the day Meta approves.

OAuth returns to `/auth/callback`, which exchanges the code for a session.
Email links land on `/auth/confirm`. Both are route handlers, because only those
can set cookies. Each redirects to `nextRoute(session)` rather than a fixed
screen, so someone returning mid-onboarding resumes where they stopped.

**Written but not yet deployed at the time of writing:** both routes record
what happened. Until 2026-11-25 neither did -- every failure path ended in a
redirect to `/login?error=...` and no event, while the browser recorded a
success the moment it handed off, which is exactly how a provider that worked
for nobody went unnoticed. The handoff becomes `*_auth_requested` and the
outcome is written server-side by the route that witnessed it. `requested` far
exceeding `success + failure` is the signature of a provider that never returns
anybody.

Until this ships, production still records a `google_auth_success` at handoff.
That is an analytics inaccuracy only; no member-facing behaviour depends on it.

### The two shapes an email link can arrive in

`/auth/confirm` accepts both, and which one turns up depends on the email
template rather than on anything in this codebase:

| Query | Comes from | Completed with | Works across devices |
| --- | --- | --- | --- |
| `token_hash` + `type` | A template linking straight to `/auth/confirm` | `verifyOtp` | Yes |
| `code` | The **default** template, via Supabase's own `/auth/v1/verify` | `exchangeCodeForSession` | No — needs the PKCE verifier cookie |

Handling only one of them fails in a way that wastes an afternoon: Supabase
verifies the token itself and marks the address confirmed, so the account is
genuinely created and `email_confirmed_at` is set — while the route reports an
invalid link and no session cookie is ever written. The account exists; the
person is not signed in.

Prefer the `token_hash` template, because magic links are commonly opened on a
different device from the one that requested them, and the PKCE verifier does not
travel:

```
{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email
```

Eraya has no passwords. Email sign-in sends a link; there is no password field
anywhere in the product, and adding one would be a product decision, not a
technical one.

### Phone verification

Real, and **optional**. The web verifies through MSG91's OTP widget; the app
uses MSG91's OTP API, which still waits on a DLT-approved SMS template. Both end
at the same SQL in `20260905120100_real_phone_verification.sql`, so the cooldown,
the daily caps, the attempt limit and the one-account-per-verified-number rule
cannot drift between clients.

No client writes the outcome. `phone_verified_at`, `phone_number` and
`phone_verified_via` are set only by the verify edge function holding the
service role, and `guard_phone_verification` on `profiles` refuses all three to
any caller carrying a JWT.

Since 2026-09-22 a member may decline the step and finish onboarding. What that
writes is `onboarding_stage = 'phone_verified'`, which has always meant *the
phone step is behind them* rather than *this number was checked* -- see the
comment on the enum. No number, timestamp or status is written, so a member who
declines is indistinguishable from one who was never asked, which is the point.
Declining costs nothing: discovery, interest, connections and messaging are all
gated on `onboarding_completed` and never on a phone.

Two columns answer "has Eraya checked this number", never one.
`phone_verified_at` alone is true for every account the pre-launch stand-in
marked; `phone_is_verified(verified_at, via)` requires
`phone_verified_via = 'msg91'` and is the only predicate a member-facing mark may
use. Both producers of `member_card` call it.

The number being verified is deliberately **not** stored before it is verified.
It lives in `sessionStorage` between the two screens
(`apps/web/src/features/auth/pending-phone.ts`) because an unverified number
means nothing.

## Authentication state

The stages the UI has always used map onto the database:

| UI stage | Source |
| --- | --- |
| `unauthenticated` | No Supabase session |
| `authenticated` | Session exists, `profiles.onboarding_stage = 'authenticated'` |
| `phoneStepDone` | `'phone_verified'` |
| `onboardingStarted` | `'onboarding_started'` |
| `onboardingCompleted` | `'onboarding_completed'` |

`apps/web/src/features/auth/load-session.ts` reads this on the server and the `(auth)` layout
passes it down. The browser no longer decides who it is, so a tampered client
store cannot manufacture a stage. The stage only ever moves forward — revisiting
an earlier screen to change an answer does not demote anyone.

## Row Level Security

On for every table. Anything not granted is denied.

| Table | anon | authenticated |
| --- | --- | --- |
| `cities` | select (active only) | select (active only) |
| `languages` | select (active only) | select (active only) |
| `profiles` | — | select/insert/update **own row** |
| `profile_languages` | — | select/insert/delete **own rows** |
| `waitlist` | insert | insert |
| `membership_plans` | select (active only) | select (active only) |
| `entitlements` | select | select |
| `subscriptions` | — | select **own rows** |

`subscriptions` has no write policy for anybody — see the membership section.
Pricing is readable by `anon` on purpose: hiding what a product costs behind a
login is hostile.

Nobody can read the waitlist without the secret key — it is personal data
belonging to people who are not members. Nobody can read another member's
profile at all: cross-member discovery needs rules that do not exist yet, and
the safe default until they do is that nobody sees anybody.

## Cities

Registration is open across **all of India**. No city restricts it, and no screen
turns anyone away for where they live.

493 cities across all 28 states and 8 union territories, seeded from
`scripts/cities-india.mjs`. Edit the dataset there and regenerate rather than
hand-editing SQL:

```
node scripts/cities-india.mjs > supabase/migrations/<timestamp>_seed_cities_india.sql
supabase db push
```

### `is_launch_city` no longer gates anything

It survives as a **search-ordering hint** and nothing else: after exact and
prefix matches, a flagged city sorts above an unflagged one. It must never be
used to decide who may register; that was the old model and it is gone.

Nothing displays it any more either. The landing page used to list the seven
flagged cities under "Where the community is densest", which claimed to describe
where members are while actually describing a seed flag. It now shows a count
read from the table through `city_coverage()`, which cannot drift away from what
the search field will accept.

`discover_members` applies mutual gender preference before anything else:
someone appears in your introductions only if they match `profiles.seeking` and
you match theirs. `genders_are_compatible` holds that rule so it cannot be
restated slightly differently somewhere else.

It is permissive wherever either side has not answered, and for
`prefer_not_to_say`. A strict reading would make every member who declined to
state a gender invisible to everybody, which punishes exactly the people most
likely to have thought about the question. Silence means "no constraint", never
"no match".

`discover_members` applies **no city filter of its own**, and does order by
proximity: same city first, then same state, then everywhere else, with the
per-viewer daily hash as the tiebreak inside each band.

The distinction matters. Ordering means everyone is still reachable -- a member
in a town with no other members sees the whole country rather than an empty
screen -- while someone two streets away is not buried behind someone two
thousand kilometres away. Filtering by city remains separate, optional and free.

### How far a member wants to look

Since `20261205100100_discovery_reach` a member may narrow that reach for
themselves. `profiles.discovery_reach` is `country` -- the nationwide behaviour
described above -- for every account, and a member who chooses `state` or `city`
is served only their own state or their own city. It is read from their row
rather than passed as an argument, so the choice survives a sign-out and follows
them to another device, and `discover_members` kept its signature byte-identical
so installed builds that know nothing about the setting still honour it.

Three properties are load-bearing, and all three are enforced in SQL rather than
in prose:

- **The reach can only ever remove rows.** No branch returns somebody the
  previous function would not have, so narrowing is the only thing it can do.
- **An explicit `city_ids` selection overrides it.** Cities picked by hand are
  the same preference stated more precisely, and intersecting the two could only
  return fewer people than were asked for, or none at all.
- **It is free.** Nothing on the path reads `entitlements`. A member in a town
  with four eligible people would otherwise be the one paying to escape it.

`discovery_availability` reports what lies beyond the line and deliberately
ignores it; filtered by that line it could only ever answer "0 beyond".

### Which chapters may meet

Eraya is for people whose marriage ended. Since `20261206100200` it also admits
adults who have **never been married** and who confirm, as a condition of
storing the status at all, that they are here to meet somebody who is divorced,
separated or widowed. Two never-married members are never introduced to each
other, and a member who has been married meets them only if they chose to.

`public.relationship_statuses_may_meet` is the authority and the rule is
pairwise and symmetric, like `genders_are_compatible` above it. Its **first
branch** answers true for any pair in which neither side is never-married,
before the activation switch or either preference is consulted -- which is what
makes the existing population structurally unreachable by this feature rather
than merely unaffected by today's defaults.

Three things are enforced in SQL rather than in prose:

- **Nobody is opted in.** `profiles.open_to_never_married` is three-state and
  arrives `null`, meaning "has not been asked", which is treated as no. `null`
  and `false` are deliberately distinct, so the product can tell a member who
  declined from one who has never seen the question.
- **The confirmation cannot be skipped.**
  `profiles_never_married_acknowledged` is a check constraint, so a direct
  `PATCH /rest/v1/profiles` is refused exactly as the screen is.
- **It is free.** Nothing on the path reads `entitlements`.

And one exception, which is the whole of "do not break existing connections": a
connection that already exists always satisfies the rule, so withdrawing the
preference stops new introductions without removing a conversation, a name from
an inbox, or a photograph somebody could already see.

The value is behind `ops_config.expanded_eligibility_enabled`, which is
**false** on apply, and behind a client-capability header -- adding a value to
`relationship_status` crashes every Android build published before 0.1.8.
`docs/23-expanded-eligibility.md` carries the four safeguards and the activation
sequence; do not activate without reading it.

❗ **`open_to_never_married` must never be bulk-rewritten.** The three-state
column avoids `discovery_reach`'s unrecoverable shape -- here `null` and `false`
ARE distinguishable, so a member who declined can be told apart from one who was
never asked -- but it is still the member's own answer, and the same rule
applies: rolling the feature back means **withdrawing the control, not rewriting
the answers**. Shutting `expanded_eligibility_enabled` needs no `UPDATE` to
anybody's row, and that is the only rollback there should ever be.

❗ **`discovery_reach` must never be bulk-reset, and the column must not be
dropped.** It has exactly the shape that made `photo_visibility` unrecoverable:
the default is `country`, nothing records a previous value, and a deliberate
`country` is indistinguishable from a never-touched row -- so there is no
`WHERE` clause that separates a member who chose nationwide from one who simply
never visited the screen. An `UPDATE` across the table would silently widen
somebody who asked to be shown only their own city, and dropping the column does
the same thing with extra steps. Rolling the feature back means **withdrawing
the control, not resetting the preference**:

| Want | Do |
| --- | --- |
| Stop offering the choice | Hide the control on both clients. A deploy, and an Android release. The stored reach keeps being honoured, which is correct -- it is still what the member asked for. |
| Stop honouring a narrowed reach | **Not available.** It would widen members who deliberately narrowed, and nothing distinguishes them from the default. |
| Undo one member's own choice | Only that member can, on their own screen. |

A member who wants the whole country again sets the control back themselves.
That is the same conclusion doc 22 reached for photographs, for the same reason,
and it is the correct amount of power for anybody else to have over a stated
preference.

It is not a distance calculation. The cities table carries latitude and
longitude, so one is available, and using it would imply a precision the product
does not have: nobody's city is where they are, it is where they said they
live. Three bands say what can honestly be said.

### Search

`search_cities(query, max_results)` is a SECURITY INVOKER function, readable by
`anon` because the landing page offers city selection before anyone signs in.

Ranking happens in the database: exact name, then name-prefix, then a word inside
the name, then anything in `search_terms`. Sorting in the browser would mean
fetching a large set to sort, which is the thing worth avoiding.

When that pass finds nothing at all, a second one runs on trigram word
similarity at 0.45, so "banglore", "hydrabad", "guwhati", "kolkatta" and
"lucknoww" all still land on the right city while nonsense still returns nothing.
It only runs on a total miss, so ranking for ordinary queries is unchanged.

`search_terms` holds the lowercased name, its state, and the spellings people
actually type. Someone who has said "Bangalore" for forty years will not type
"Bengaluru", so both find it — as do bombay, calcutta, madras, gurgaon, vizag,
trivandrum and poona.

Names repeat across states — Udaipur in Rajasthan and Tripura, Bilaspur in
Chhattisgarh and Himachal Pradesh — so slugs carry the state code and every
result displays its state. There is no population data here, so same-name ties
break alphabetically by state rather than by an invented prominence.

### Coordinates

`latitude`/`longitude` are populated only where verified, and null everywhere
else. A guessed coordinate is worse than an absent one: a wrong distance is
indistinguishable from a right one, and discovery would quietly mis-rank people.

### `profiles.other_city`

Retained but no longer written. Every member now resolves to a real `city_id`,
which is what lets discovery reason about distance. The column holds free text
for accounts created before registration opened nationwide.

## Photos

Optional, and a profile without one is complete. The web renders a monogram and
always has; mobile added photos because deciding whether to meet a stranger with
no idea what they look like asks more of people than is reasonable. The monogram
stayed a first-class presentation rather than becoming a failure state — plenty
of Eraya's members will not want a face on a screen for a long time, and the
product must not treat them as half-finished.

`profile_photos` holds the ordering and which is first; the file itself lives in
Supabase Storage. Those are different questions — one is about a profile, the
other about a file — and a storage listing has no stable order.

**The bucket is private.** A public bucket means every photo is a guessable URL
that outlives a block, a deletion and an account closure. Clients mint signed
URLs with an hour's life instead.

Three policies do the work:

- Writes are constrained to a folder named for the owner's id, checked with
  `storage.foldername(name)[1] = auth.uid()`. There is no way to write outside
  your own folder whatever the client sends.
- Reads are allowed to any signed-in member **except** where either party has
  blocked the other, so a blocked person loses access to the file itself — a URL
  signed before the block cannot be renewed, and a saved path stops resolving.
- Reads are **not** restricted to existing connections *by default*. Discovery
  has to show a face before anyone connects, and that rule applied to everybody
  would make every card blank.

  A member may now choose otherwise. `profiles.photo_visibility` is
  `eligible_members` for every account that existed before the setting shipped,
  and a member who switches it to `connections_only` has their photographs
  withheld until the two of you are mutually connected — a one-sided interest
  unlocks nothing, and an ended connection locks them again. Enforced in the
  same storage policy, ANDed after the block and account-kind checks so it can
  only ever narrow them, and in `visible_photo_path`, `visible_photo_count` and
  `member_photos` so no card carries a path. See
  [22-photograph-visibility.md](22-photograph-visibility.md), which also
  documents the one hour an already-issued signed URL cannot be taken back.

  ❗ **`photo_visibility` must never be bulk-reset.** Members have begun setting
  it, nothing records the previous value, and a deliberate `connections_only` is
  indistinguishable from a backfilled row — so an `UPDATE` across the table
  would publish photographs somebody asked to keep private, with no way back.
  The rollback table in doc 22 says what is available instead.

Uploads are resized to 1400px and re-encoded as JPEG before leaving the phone.
Partly size; mostly EXIF. A photo from a camera roll usually carries the GPS
coordinates of where it was taken, frequently somebody's home, and re-encoding
strips it.

A six-photo limit is enforced by the `profile_photos_limit` trigger rather than
by the `position` column. Those are two different rules — an ordering and a count
— and conflating them broke reordering: a unique index on
`(profile_id, position)` means positions cannot be reassigned in place, and the
standard way round it needs room to move rows temporarily out of range.

## Membership and entitlements

Eraya is freemium. The paid tier exists in the database today; payments do not.

| Table | Holds | Who may write |
| --- | --- | --- |
| `membership_plans` | The catalogue and its prices, in paise | Migrations only |
| `entitlements` | What each tier may do, as `(tier, key) -> jsonb` | Migrations only |
| `subscriptions` | One row per term, per member | **Service role only** |

### Why `subscriptions` has no write policy

Not an oversight. A browser that can insert its own subscription row can award
itself premium, which makes every check downstream decorative. Membership is
granted by whatever takes the money — a payment webhook running with the service
role — and read back through RLS, which allows a member to see their own rows and
nobody else's.

### Entitlements are data, not code

Nothing outside `features/membership/entitlements.ts` should compare a tier.
Components ask for a named capability:

```ts
const { entitlements } = await loadMembership();
if (entitlements.canSeeInteresters) { ... }
```

Adding a capability from the future pool — boosts, read receipts, travel mode —
is two rows in `entitlements` and the feature itself. It is not a change to the
membership system. Every capability is seeded for **both** tiers, including the
ones free members do not get: a missing row and a deliberate `false` are
indistinguishable to calling code, and "the key was absent" is not a decision
anyone made.

If the table cannot be read, the module falls back to the free tier. The safe
failure is to withhold paid features, never to hand them out.

### Pricing

Prices are fixed and stored exactly as charged. Nothing is computed at runtime,
and the twelve-month plan is a price rather than a saving — describing it as a
discount would invent a claim the product does not make.

| Plan | Price | Note |
| --- | --- | --- |
| Monthly | ₹199 first month, then ₹299 | The only recurring plan |
| 3 months | ₹699 | One-off term |
| 6 months | ₹1,299 | One-off term |
| 12 months | ₹2,399 | One-off term |

The renewal price is shown beside the introductory one, never behind a click.

### What is not built

No payment provider is configured. `subscriptions.provider` defaults to `'none'`,
and a row in that state records intent and must never be read as money received —
which is why `'pending'` is excluded from `ENTITLING_STATUSES`. The membership
page says payments are not open rather than showing a button that would not
charge.

`'cancelled'` **is** entitling: cancelling stops the renewal, it does not refund
the current term.

## Pushing config: never use the CLI directly

Use `npm run config:push`, not `supabase config push`.

`supabase/config.toml` refers to the OAuth credentials as
`env(SUPABASE_AUTH_GOOGLE_CLIENT_ID)` and so on, which is right -- the file is
committed and the credentials must not be. The trap is what the CLI does when one
of those variables is missing from the environment. It does not fail and it does
not warn: it pushes the **literal string** `env(SUPABASE_AUTH_GOOGLE_CLIENT_ID)`
as the client id, and the project stores it. Anyone pressing "Continue with
Google" is then sent to Google with that text as the client id and told the app
is misconfigured, while the push output looks entirely successful.

That is not hypothetical. Several pushes for unrelated reasons -- redirect URLs,
mostly -- silently wiped both providers, and it surfaced only when someone tried
to sign in.

The variables live in `apps/web/.env.local`, which the CLI does not read.
`scripts/supabase-config.mjs` reads them, works out which are actually required
(only from sections where `enabled = true`, so a disabled provider like Apple
does not block anything), refuses to push if any is missing, and prints the names
it substituted -- never the values.

After changing anything about a provider, check it rather than trusting the
output:

```
curl -si "$SUPABASE_URL/auth/v1/authorize?provider=google&redirect_to=http://localhost:3000/auth/callback" | grep -i location
```

A `client_id=env%28...%29` in that redirect means the credentials were wiped.

## Email

### Custom SMTP is not optional

Supabase's built-in email service does three things that make it unusable beyond
development, and configuring SMTP lifts all three at once, on the free plan:

| Built-in | With custom SMTP |
| --- | --- |
| Delivers only to project members | Delivers to anyone |
| Two messages an hour | Provider's limit |
| **Templates cannot be edited at all** | Templates apply |

That third one is not documented anywhere obvious. Pushing a template without
SMTP fails with: *"Email template modification is not available for free tier
projects using the default email provider."* Configuring SMTP is therefore a
prerequisite for branding the email at all, not merely for delivering it.

SMTP is configured. `SUPABASE_SMTP_HOST`, `SUPABASE_SMTP_USER` and
`SUPABASE_SMTP_PASS` live in `.env.local`; apply any template change with:

```
npm run config:push
```

Never the bare CLI — see "Pushing config" above for what that silently breaks.

The sending domain needs SPF and DKIM records. The sender mailbox does not need
to receive anything: mail goes out as `no-reply@eraya.app`, and the address that
is actually read, `support@eraya.app`, is named in the body so a reply is never
silently lost.

### Templates live in the repository

`supabase/config.toml` points `[auth.email.template.*]` at
`supabase/templates/magic-link.html`. Same reasoning as the migrations: a
template that exists only in one project's dashboard cannot be reviewed,
reproduced or rolled back — and this is the first thing a new member sees of
Eraya.

### One template, two clients, and a code

The template does three things, and each exists because of a specific failure.

**It branches on `.RedirectTo`.** It used to hardcode `.SiteURL/auth/confirm`, so
every link went to the web app regardless of what `emailRedirectTo` the caller
passed — the mobile app's `eraya://auth` was accepted, sent, and then discarded
at render time. That was invisible while the web app was the only caller, because
its redirect and the site URL were the same address.

  Web    `{{ .RedirectTo }}?token_hash=…&type=email`
  Mobile `{{ .ConfirmationURL }}`

**The web link uses a `token_hash`, not Supabase's verify endpoint.** The default
returns a PKCE code, which needs a verifier cookie from the browser that
requested the link — so a link requested on a laptop and opened on a phone fails.
A `token_hash` works anywhere.

**The mobile branch is an https address**, not `eraya://` directly. A custom
scheme in an `href` is stripped or left unlinked by several mail clients, Gmail
among them, so the https hop is what makes the button tappable at all. The
comparison is exact and the app pins the value in `EMAIL_LINK_REDIRECT`:
Supabase refuses `eraya:///auth` and `eraya://auth/` outright, so being generous
here would buy nothing.

**And the email carries a six-digit `{{ .Token }}`, which is what mobile actually
uses.** Tapping the link on a phone opens a browser that then has to hand the
scheme back to the app, and Chrome blocks launching an external app from a server
redirect without a user gesture — harder still in incognito. The result is a
blank tab: no error, nothing to tap. It works often enough to look fine in
testing and fails often enough to be unusable.

The code needs no browser, no scheme, and nothing another app can claim. It also
works when mail is read on a different device from the one holding the app, which
the link never could. `verifyOtp({ email, token, type: "email" })` exchanges it.

The web still uses the link, correctly — a browser handing a redirect to itself
has none of these problems. The code block says "Or enter this code in the app",
so it is unambiguous who it is for.

The logo is a PNG, generated from `mark.ts` by
`scripts/build-email-logo.mjs` — the same geometry as the favicon and the site
header, so it cannot drift. Regenerate it if the mark is ever revised:

```
node scripts/build-email-logo.mjs
```

It sits beside a text wordmark rather than replacing it, because most clients
block images by default and an image-only header arrives as a broken icon.

### A trap in `supabase config push`

It pushes the **whole** file, not just the section you changed. `config.toml`
previously declared all three OAuth providers `enabled = true` with empty
credentials, so a push would have switched Google on with no client id — and
`auth-settings.ts` renders a button for any provider the live project reports as
enabled. The result would have been a Google button that ejects people onto a raw
JSON error page.

They are now `enabled = false`, matching the live project. Register the OAuth
app, set the environment variables, then flip the flag.

## The waitlist is retired

`public.waitlist` and its migration remain; nothing writes to them.

The landing page collected an email address and promised to be in touch "as soon
as we open". That was true when Eraya opened in seven cities. It stopped being
true when registration opened across India, and became contradictory: every call
to action on the page pointed at a waitlist for a product the same page said was
already open. The form is gone and every CTA now leads to `/signup`.

The table is kept rather than dropped. Removing one to tidy a landing page is the
wrong trade, the rows are real if any exist, and a waitlist may yet be useful for
something specific — a city, a feature, an event. The RLS policy is unchanged:
insert-only, unreadable without the service role.

## Discovery, connections and messages

Added after the experience redesign. Until then `profiles` was readable only by
its owner and there was no way for one member to reach another.

### `profiles` is still owner-only

This is the load-bearing decision. A permissive select policy would have been the
obvious way to build discovery, and it would have exposed every column —
including `date_of_birth`. Eraya shows an **age**; the difference matters to
someone deciding how much of themselves to hand over.

So discovery goes through SECURITY DEFINER functions returning a fixed field set:

| Function | Returns | Notes |
| --- | --- | --- |
| `discover_members(n)` | A considered few | Deterministic per viewer per day |
| `member_profile(id)` | One member | Same fields, same exclusions |
| `express_interest(id, kind)` | Connection id or null | Atomic |
| `interests_received()` | Who is interested | **Premium, checked in SQL** |

The column list in those functions **is** the privacy policy. There is no second
place it could quietly widen.

### Why discovery is deterministic

`discover_members` orders by `md5(target || viewer || current_date)`, so the same
viewer sees the same few people all day. Without that, refreshing deals a new
hand — and "a considered few" becomes a feed with extra steps. The mechanism is
what makes the claim true.

### Interest is private

Expressing interest tells the other person nothing until they return it. Nobody
learns they were passed over, and nobody can be pestered. A pass is recorded so
the same person is not offered again tomorrow.

`express_interest` is one function rather than an insert plus a check, because
"have they already chosen me" and "create the connection" must be atomic. Two
calls racing produce either two connections or none.

### Connections are ordered pairs

`member_a < member_b` is enforced by a check constraint, with a unique index on
the pair. Without it the same two people can connect twice under two orderings,
producing two conversations — the classic symmetric-relationship bug.

### What messages deliberately do not have

No `read_at`, no delivered state, no typing indicator, no unread count. Those
exist to make one person feel owed and the other feel watched. `read_at` is
absent from the schema rather than present-and-unused, because a column invites a
feature.

Sending also requires the connection to be open: the insert policy checks
`ended_at is null`, so ending a connection genuinely stops messages rather than
hiding them.

### Premium is enforced in the database

`interests_received()` reads the caller's subscription in SQL and returns nothing
without one. It cannot be unlocked by calling the API directly — which is the
difference between a paid feature and a hidden div.


## Account deletion

A member can delete their own account from Settings. It is irreversible and
complete.

### One delete, everything cascades

`auth.admin.deleteUser` removes the row from `auth.users`; `profiles` hangs off
it and everything else hangs off `profiles`, all with ON DELETE CASCADE —
languages, interests, connections, messages, blocks, reports and subscriptions.

Deleting the tables individually first would be slower and strictly worse: a
failure halfway leaves someone half-deleted, which is a state nothing in the
product knows how to render.

### The id comes from the session, never the caller

This is one of the only places `createAdminClient` is legitimate, because
removing a row from `auth.users` is not something RLS can permit a member to do.
The service role ignores every policy — so the action reads the id from the
session and accepts no parameter. An id parameter here would be an endpoint for
deleting other people.

### Two things worth knowing

**Conversations disappear for the other person too.** Messages cascade from their
sender, so deleting an account removes that half of every conversation. That is
the honest reading of "delete my data", and the confirmation says so explicitly
rather than letting someone discover it afterwards.

**Reports against a deleted member go with them.** `member_reports.reported_id`
cascades, so someone could in principle delete their account to erase reports
filed about them. Keeping those would mean retaining data about a person who has
asked to be forgotten, which is a real tension between moderation and erasure and
is not something to settle silently. Flagged rather than decided.

### An env bug this uncovered

`getServiceRoleKey` used `??` between the secret and service-role keys.
`.env.example` produces `SUPABASE_SECRET_KEY=` with no value, which reads as `""`
rather than `undefined` — so nullish coalescing selected the empty string, never
reached the fallback, and reported the variable as unset while looking straight
at it. It was latent because nothing used the admin client until now.

Both key lookups now go through `firstSet`, which treats blank and whitespace as
absent. It takes **values, not variable names**: `process.env[name]` is a
computed lookup and defeats the static analysis Next.js uses to inline
`NEXT_PUBLIC_*` into the browser bundle.
