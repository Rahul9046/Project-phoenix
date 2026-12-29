/**
 * Generates the Eraya build review package.
 *
 *   npm run review:package
 *
 * One Markdown file, written to be uploaded to a reviewing model without a
 * covering note. Everything measurable is read from the repository at run time;
 * everything judged is marked as such. See docs/BUILD_REVIEW_WORKFLOW.md.
 *
 * Two rules shape this file.
 *
 * Derived over restated. A hardcoded price or route list goes stale silently,
 * and a review package that confidently describes last month's product is worse
 * than none. Where prose is unavoidable it sits in `narrative` below, flagged as
 * hand-maintained, so nobody reads judgement as measurement.
 *
 * Nothing reaches the file unsanitised. The package leaves the building, so the
 * last thing every line passes through is `redact()`, and the finished document
 * is re-scanned afterwards. No production data is read at any point.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import * as collect from "./review/collect.mjs";
import { auditForSecrets, redact } from "./review/sanitise.mjs";

const ROOT = process.cwd();
const OUT_DIR = join(ROOT, "artifacts");
const REVIEW_DIR = join(OUT_DIR, "review");
const OUT_FILE = join(OUT_DIR, "eraya-review-package.md");
const MANIFEST = join(REVIEW_DIR, "manifest.json");

const skipChecks = process.argv.includes("--skip-checks");

/* ------------------------------------------------------------------------ */
/* Hand-maintained narrative.                                                */
/*                                                                           */
/* Only what cannot be derived: intent, and the status of things the code     */
/* cannot describe about itself. Every entry carries a file reference so a    */
/* reviewer can check the claim rather than take it.                          */
/* ------------------------------------------------------------------------ */
const narrative = {
  whatItIs:
    "A relationship platform for divorced, separated and widowed adults in India. " +
    "Not a dating app and not a matrimony site: no swiping, no matches, no biodata, no caste or community filters.",

  implemented: [
    ["Email sign-in by six-digit code", "apps/web/src/app/(auth)/auth/**, apps/mobile/app/auth.tsx"],
    ["Google OAuth. Facebook is built on both clients and **switched off at the project** -- see section B", "supabase/config.toml [auth.external.*]"],
    ["Religion as a profile field on both clients: asked once at onboarding, always declinable, shown on a profile only when disclosed, editable afterwards, and a free discovery filter. No caste, community, sub-caste, horoscope or denomination -- and none is coming",
      "supabase/migrations/*religion*, apps/web/src/features/auth/screens/ReligionScreen.tsx, apps/mobile/app/onboarding/religion.tsx"],
    ["Onboarding: name, birthday, gender, relationship, seeking, city, languages, photo", "apps/mobile/app/onboarding/**, apps/web/src/app/(auth)/onboarding/**"],
    ["Discovery, member profiles, expressing interest, connections, messaging", "apps/*/…/discovery, connections, messages"],
    ["Premium purchase end to end via Razorpay, verified server-side", "supabase/functions/payments-*"],
    ["Entitlements read by named capability from the database", "apps/web/src/features/membership/entitlements.ts"],
    ["Account deletion — app path only (`delete_my_account()` RPC plus a Storage API sweep), proven against production by `npm run security:probe`. The web path was broken in production until 2026-09-22 and is fixed but unproven; see the next table", "apps/mobile/src/features/account/delete.ts, supabase/migrations/*delete_my_account*"],
    ["Reporting a member from a conversation or a profile, with a structured reason, which blocks them in the same transaction", "apps/web/src/features/members/MemberSafety.tsx, apps/mobile/src/features/connections/SafetyActions.tsx, supabase/migrations/*report_and_block*"],
    ["Child safety reporting: `csae` (\"Child sexual abuse or exploitation\") is the first of nine report reasons on both clients in all six languages, and choosing it or `underage` shows emergency guidance -- the police first, 112 or 1098, and do not attach or forward suspected material. There is deliberately no attachment anywhere in the flow. Child safety reports sort above everything open in the moderation queue and are marked there, from `is_child_safety` decided in the database rather than re-derived per client. Applied to production 2026-11-01 and proved there by `npm run moderation:probe`",
      "supabase/migrations/20261101100100_report_reason_csae.sql, 20261101100200_child_safety_queue_priority.sql, packages/i18n/src/report.ts"],
    ["Reports outlive the accounts they name. `member_reports` cascades from `profiles` from `auth.users`, so until 2026-11-01 a reported member could erase every report about them by pressing \"Delete my account\". A `before delete` trigger now copies them into `member_reports_archive` first -- both directions, because a report with no reporter is still evidence about the person reported. Metadata and the reporter's own words only: never messages, photographs or storage objects. Read through one definer function behind `is_moderator()`, which writes a `moderation_actions` row on every call",
      "supabase/migrations/20261101100300_member_reports_archive.sql, apps/web/src/features/admin/data.ts, docs/17-child-safety.md"],
    ["Blocking", "apps/mobile/app/you/blocked.tsx, supabase/migrations/*connection_tables*"],
    ["In-app activity indicators: a count of new connections and of conversations with unread messages, on the navigation of both clients. Plus ONE email, opt-in and off by default: a daily activity digest that names nobody. No push, no SMS, no browser notifications and no notification feed", "supabase/migrations/*activity_indicators*, supabase/migrations/*activity_digest*, apps/web/src/features/app-shell, apps/mobile/src/features/activity, apps/mobile/src/features/account/notifications.ts"],
    ["Privacy Policy, Terms and Community & Safety Guidelines, shared by both clients, with acceptance recorded per member against a version", "packages/legal, supabase/migrations/*legal_acceptance*"],
    ["The Android app offered publicly from eraya.app -- a button in the header, one in the hero, a card on the home page and a standalone `/download` page with three sentences about what the install looks like. One file decides where the button points, so moving it to a Google Play listing is a content change rather than a redesign. The bytes are a GitHub release of this repository, because Workers Assets refuses a file over 25 MiB and the APK is 62.6 MiB", "apps/web/src/features/marketing/android-app.ts, apps/web/src/app/download/page.tsx"],
    ["Optional photograph privacy, **live in production on both clients as of Android 0.1.6**. The migration is applied to production (75 migrations), the web is deployed and serving it, and `android-v0.1.6` is published. `profiles.photo_visibility` lets a member keep their photographs for mutual connections instead of showing them to everybody Eraya could introduce them to -- asked for by beta testers. Free for every member; nothing in it reads `entitlements`. **Every existing profile was backfilled with the old behaviour**, so no profile changed appearance and nobody has to visit a screen to keep what they had. A one-sided interest unlocks nothing in either direction, and an ended connection locks the photographs again. Enforced in four places -- the `storage.objects` SELECT policy (the bytes: a direct GET, a new signature, the batch sign call, a folder listing), `visible_photo_path`/`visible_photo_count` (no path, and a count of zero rather than the real number, so a count cannot leak what the setting withholds), `member_photos()` (no path to try) and a new `member_card.photos_restricted` bit so a client can say WHY rather than render somebody as a member who never added a photograph. No blur and no client-side hiding: a blurred photograph is the original photograph, delivered. The visibility term is ANDed AFTER the moderation, account-kind and block checks, so blocking, isolation, moderation and suspension can only ever beat it; the owner's own folder and `is_moderator()` are checked above it. Validated by 113 live REST and Storage requests, with each of seven controls removed one at a time and shown to break named assertions -- and then verified again against **production itself**: 20 assertions driven through the live enforcement functions as a real viewer, covering the locked owner, a live mutual connection, an ended one, an unrestricted member, the owner branch and three fail-closed branches. That run used only `demonstration` accounts and ran inside a transaction that was rolled back, with the rollback proved to be honoured beforehand; production afterwards still read 126 profiles, 2 connections and 75 migrations. It had to be done that way round because the one real member who has chosen `connections_only` owns no photograph, so asserting against them would have passed vacuously. Separately, every one of the eleven enforcement functions in production was shown to have token-identical executable SQL to the stack the 113 assertions ran on, and all four `storage.objects` policies byte-identical, so the runtime evidence carries across to production rather than being taken on trust there",
      "supabase/migrations/20261204100100_photograph_visibility.sql, apps/web/src/features/account/PhotoVisibility.tsx, apps/mobile/app/you/privacy.tsx, scripts/photo-privacy-local-probe.mjs, docs/22-photograph-visibility.md"],
    ["A public Guides section at `/guides` and `/guides/<slug>`, inside the marketing route group so it carries the site header, footer, language switch and site-level structured data. An article is data rather than markup -- a `Guide` object whose body is a union of typed blocks, following `@eraya/legal` rather than adding MDX and four dependencies. Metadata, canonical, `Article` JSON-LD and `BreadcrumbList` JSON-LD are all generated from that object, so a published guide cannot ship with half of them. **Seven articles are published** -- the whole planned batch -- and nothing is left unwritten, with no placeholder invented to fill the gap", "apps/web/src/features/guides, apps/web/src/app/(marketing)/guides, docs/13-seo.md"],
    ["Discovery that says where somebody is, and an optional geographical reach -- **both halves are live in production, and Android 0.1.7 carries them**. Measured first rather than designed: read against production on 2026-12-05 over 95 onboarded members, **73 (77%) have ZERO eligible profiles in their own city**, 89 (94%) have fewer than three, 56 (59%) have nobody at all in their own state, and **0 have nobody anywhere** -- median 0 in your own city against 9 anywhere. Discovery has been nationwide and nearest-first since `20260902100100`, so the gap was never that results were missing: it was that a member in Pune was shown somebody in Bengaluru with nothing on the page saying so. So every card now sits under the place it is in -- `In Pune`, `Elsewhere in Maharashtra`, `Elsewhere in India` -- the web groups by tier under headings and the deck labels the card in hand, and when the member's own city contributes nobody that is stated in a sentence. `profiles.discovery_reach` then lets them choose `city`, `state` or `country` for themselves; it defaults to `country`, which IS today's behaviour, so applying the migration changed what nobody sees -- and that was measured rather than argued: the exact ordered deck `discover_members(50,0)` returns was captured for all 102 onboarded profiles before and after, and the fingerprint is identical (`deck_md5 48de089071285075e4466c8a96f0b37c`, 17 empty decks either side). All 128 profiles still read `country`; nobody has narrowed yet. The rule that decides a tier lives in `@eraya/discovery` because both clients answer it and a card labelled `In Pune` on one and `Further away` on the other is the product disagreeing about where somebody lives. ❗ The reach can only ever REMOVE people: there is no branch in SQL that returns a row the old function would not have, which is what `never silently widen` means in code rather than in prose. An explicit `city_ids` selection overrides the reach, because cities picked by hand state the same preference more precisely, and both clients say so rather than letting the control quietly stop mattering. Free on every account; nothing on the path reads `entitlements`",
      "supabase/migrations/20261205100100_discovery_reach.sql, packages/discovery/src/index.ts, apps/web/src/app/(app)/discovery/page.tsx, apps/mobile/app/(tabs)/discover.tsx, scripts/discovery-reach-local-probe.mjs"],
  ],
  mockedOrIncomplete: [
    ["**The beta rewards programme is DEPLOYED AND SCHEMA-LIVE, and no registration is open.** `20261221100100_beta_rewards_programme.sql` **is applied to production** (verified 2026-12-29: 80 migrations, `beta_campaigns` seeded, `ops_config.beta_rewards_activation_enabled` present), the campaign it seeds (`closed-beta-2`) is **draft** — which `beta_public_campaign` answers with no rows, so `/beta-testers` renders \"No testing programme is running just now\" — and `beta_rewards_activation_enabled` is still **false**, so no membership can be granted by any route. ❗**The campaign is now fully configured and `beta_open_blockers` returns `[]`** — both Play URLs were filled in on 2026-12-22 (`https://play.google.com/apps/testing/app.eraya.mobile` and `https://play.google.com/store/apps/details?id=app.eraya.mobile`) and the registration window (24 Dec 2026 00:00 – 10 Jan 2027 23:59:59 IST) is current, so the ONLY thing standing between the portal and a live recruitment is one `admin_beta_set_status('open')`, which is a deliberate human act and has not been performed. Zero participants, zero feedback, zero announcements. Google Play has refused production access twice for insufficient tester engagement; this is the portal that recruits testers for the v0.1.10 / versionCode 12 closed track, collects what they find, and records what they are owed. Six tables, 33 functions, one private Storage bucket, two participant routes and three admin routes. ❗**`/beta` is NOT the programme.** A first draft took that address, which is in Instagram bios and messages nobody can edit and has 308'd to `/download` since the app went public — everybody following an old download link would have landed on a fourteen-day testing commitment. The portal is at **`/beta-testers`** and the redirect is untouched; `npm run positioning:probe` now asserts the target as well as the status, which is the assertion the first draft silently broke. ❗**Four promises are kept by the schema rather than by discipline.** (1) Every requirement is SNAPSHOT onto the participant row at registration and read back through `beta_agreed_terms`, which returns the KINDER of the snapshot and the campaign field by field — so an operator can relax a requirement for everybody including people already enrolled, and can tighten one for nobody. (2) `status` gates NEW registrations only: `beta_report_step` and `beta_submit_feedback` check the participant's own agreed deadline and never the campaign. (3) **Eraya cannot see Google Play — and neither can the Play Console.** Testing → Closed testing → Testers reports HOW MANY testers are opted in, the figure Google's twelve-for-fourteen-days requirement is measured against, and never WHICH. There is no per-tester opt-in status on any screen, API or not. So FIVE kinds of knowledge are kept apart: an address added to the Play list (`invited_at` — an administrative act, and ❗no evidence anybody opted in), the participant's word that they opted in and installed, a moderator's judgement of evidence the PARTICIPANT supplied (`evidence_reviewed_at`), and observed activity. The aggregate Console figure lives on the campaign as `play_optin_count` with the moment it was read, and is never divided across participants. ❗That column was `enrolment_confirmed_at`, meaning \"a moderator read the Console and saw this person opted in\" — a workflow the Console does not support, so an administrator could only have guessed or copied the self-report. (4) **Observed activity is the testing window and nothing else.** Zero before the clock starts (a member of three months who registered yesterday contributes nothing — historical use is not participation), zero after the agreed deadline, and `days` is DISTINCT CALENDAR DAYS across every platform rather than the sum of the per-platform buckets, so one Tuesday with the app and the website open is one day of testing. ❗An Android session is not proof of a Play install: the Play build and this website's APK open identically. **Fourteen days means fourteen FULL DAYS elapsed** from the recorded commencement date; the first version counted calendar days inclusively and accepted a final write-up on day thirteen. **Registration cannot be opened on a campaign that cannot be finished:** `beta_open_blockers` refuses while either Play URL is missing, while `testing_start_deadline + min_testing_days` runs past `final_feedback_deadline` (a late registrant would be unable to earn an advertised reward), or while the window has already passed — checked inside the campaign's row lock, with the Open button disabled and the reasons listed. Pausing and closing are never blocked. **Participants can leave** (`beta_withdraw`, explicit confirmation required in SQL and not only in the component) without deleting their Eraya account; nothing is deleted, ❗a reward already approved or activated is untouched, and nobody is removed from Google's tester list because Eraya cannot do that. `admin_beta_set_withdrawn` reverses one, which matters because one-registration-per-member means a mis-tap would otherwise be final. **Recruitment source** (`/beta-testers?source=instagram`) is a CLOSED LIST narrowed three times — in the web allowlist, in `beta_register`, and by a check constraint — carried across the sign-up detour on a first-party cookie rather than a URL, and written to `beta_participants` only: ❗nothing touches `profiles`. Whether somebody was already a member is derived from `profiles.created_at` snapshot at registration, against the campaign's opening date, with three stated rules. **The reward grants nothing.** `beta_rewards` is a ledger of decisions; `admin_beta_review_reward` refuses to approve anybody who has not met the published criteria, under a row lock, idempotent on a double click. `admin_beta_activate_reward` refuses outright while the ops_config switch is false, writes **no `payments` row**, and ❗**stacks onto an existing paid term instead of inserting beside it** — `subscriptions_one_live_per_profile` is a partial unique index over the four entitling statuses, so the first version's unconditional insert would have raised `unique_violation` for any member who already pays and failed the activation outright. It now locks the live row and takes `greatest(now(), its end)` as the base, the same shape `settle_payment` uses, leaving `provider`, `plan_id` and `periods_billed` alone because they describe a purchase that really happened. ❗**What Premium actually is today: fifteen profile reverts a session instead of three, and nothing else.** `canSeeInteresters` was deleted in September 2026 and incognito and priority visibility in October, all because nothing implemented them. The recruiting page and the terms now say what Premium is now and that the reward is a PERIOD of Premium rather than a fixed feature list — worth a decision before the campaign goes out. **No email is sent, deliberately** — the existing path has a five-recipients-a-day pilot cap and a suppression list, and adding to it needs a deploy and a cron entry that cannot be tested first. The portal is the channel. **Evidence: 189 of 189 live REST and Storage assertions, and 23 of 23 mutations caught by name.** ❗Several assertions were measuring nothing when first written and the mutation check is what said so — the participant-limit test passed against a function that counted before it locked (PostgREST answers a cold pool with one or two connections, so six racers ran in series); `grant select on public.beta_campaigns` handed the Play opt-in URL to any anonymous caller while the function that withheld it still looked correct; and in this pass a window mutation that genuinely works was graded a miss because it had been given two expectations it could only break one of. Verified in a browser against a local stack: `/beta` 308s to `/download`, the portal renders at `/beta-testers`, a registration arriving on `?source=instagram` is recorded as `instagram` after a full sign-in journey, the withdrawal dialog states its four consequences and the withdrawal lands, and `/admin/beta` shows the blocker panel with Open disabled. **Not done:** no email, no Play Console integration (none is possible for per-tester status), and the admin area is English only like the rest of `/admin`",
      "supabase/migrations/20261221100100_beta_rewards_programme.sql, apps/web/src/features/beta, apps/web/src/app/(marketing)/beta-testers, apps/web/src/app/beta/page.tsx, apps/web/src/app/admin/beta, packages/legal/src/beta.ts, scripts/beta-local-probe.mjs, scripts/beta-mutation-check.mjs, docs/25-beta-programme.md",
      "applied to production, campaign in draft with zero blockers, registration never opened, activation switched off; Google Group self-service enrolment BUILT and locally proven, migration 20261229100100 UNAPPLIED"],

    ["**Expanded relationship eligibility is BUILT AND PROVEN LOCALLY, and nothing whatsoever is live.** Two migrations, `20261206100100_never_married_enum_value.sql` (the enum value, alone) and `20261206100200_expanded_relationship_eligibility.sql` (every rule that reads it), are **unapplied to production**; `ops_config.expanded_eligibility_enabled` is **false on apply**; `NEXT_PUBLIC_EXPANDED_ELIGIBILITY` is unset so the public copy says nothing; and **no APK exists** -- 0.1.7 is the newest published build and it cannot render the new status. The rule: a never-married adult may join only by confirming they are here to meet somebody divorced, separated or widowed; an existing member meets them only if they chose to; and **two never-married members are never introduced to each other**, which `public.relationship_statuses_may_meet` refuses on a branch no preference can reach. ❗**The existing population is unreachable by this feature structurally, not by luck.** The rule\'s FIRST branch answers true for any pair in which neither side is never-married, before the switch or either preference is consulted -- and that is measured rather than asserted: `npm run eligibility:local` hashes the exact ordered deck of every established fixture with the feature off, on, with a never-married population present, and after the kill switch, and all four hashes must be identical. ❗**A new enum value crashes every installed Android build**, which is why this is staged. Both clients compiled a closed `Record<RelationshipStatus, TranslationKey>`, so an unknown value made `t(undefined)` throw inside `packages/i18n`\'s `lookup` while a discovery card rendered -- a white screen, in builds up to and including 0.1.7, with no app-version header anywhere to gate on. Five safeguards: the switch (while shut, `profiles_guard_expanded_eligibility` refuses any write INTO the status, so applying the migrations changes nothing for anybody); ❗**the same trigger's second rule, added after the backward-compatibility review -- a profile that has already completed onboarding can NEVER enter the chapter through any member-originated route**, which is what closes the crash below at its source rather than containing it; a client-capability header (`x-eraya-supports: expanded-statuses`, read from PostgREST\'s `request.headers` GUC -- discovery withholds a never-married profile from any caller that has not declared it); `presentable_relationship_status`, which hands such a caller NULL for the chapter, NULL being the one value every installed build already handles; and from 0.1.8 a tolerant `relationshipLabelKeyFor` plus a `lookup` that treats a non-string key as a missing key. ❗**The own-profile read is the one surface no filter can reach, and it needed a rule about what may be STORED.** Both apps read their own row straight from `profiles` rather than through a card producer, so a value cannot be filtered out of it. The review found the consequence: a member pressing the option on the website -- `/onboarding/relationship` does **not** redirect a finished member away -- would then crash on their own profile screen in every build older than 0.1.8. **Fixed by restricting the chapter to profiles that have NOT completed onboarding**, which all 123 existing members have, so none of them can reach it by any member-originated route. `NULL` was considered as an alternative and rejected on a measurement rather than a reading: `nextRouteFor` runs on every launch and opens with `if (!profile.relationshipStatus) return routes.relationship`, so a null on a finished profile parks the member on an onboarding screen that does not offer the chapter they chose -- an unknown value breaks one screen, a null breaks the whole app for them. No app-wide minimum version was introduced and none would have worked: that notice is advisory in those builds and 0.1.4 never reads `app-version.json`. **What remains**, bounded three ways: somebody who signed up on a pre-0.1.8 build, stopped before finishing onboarding, and completes it on the website. They have no connections, conversations or history; it is one screen rather than the app, because the routing still works; and `onboarding.relationship.acknowledgeAppNotice` tells them before they choose, on both clients in all six languages. A session-less caller still bypasses the rule so support can correct a member who asks -- ❗the operator has to confirm the member is on 0.1.8 first, and nothing in the database can check it for them. It is still why the Android release is a prerequisite of activation. Requirement 9 is honoured by one exception in `accounts_relationship_eligible`: a connection that already EXISTS always satisfies the rule, so withdrawing the preference removes no conversation, no inbox entry and no photograph -- proven by withdrawing it with a live conversation in place and checking the inbox, the profile, a sent message and the photograph bytes, all four of which reach the rule by a different route. Nothing reads `entitlements`; every fixture in the probe is a free member and the probe asserts there are no subscription rows at all. **Evidence: 118 of 118 live REST and Storage assertions, and 13 of 13 mutations caught** -- rule 5 inverted, the preference defaulting to yes, the client-capability term dropped, the card handed the raw status, the connection override removed, the write guard waved through, the photograph clause dropped, the acknowledgement constraint dropped, the count ignoring eligibility, the rule granted to members, the established pair decided by the switch, and -- added for the backward-compatibility fix -- the onboarding restriction dropped, and the onboarding test reading `new.onboarding_stage` instead of `old`. ❗**The legacy client is reproduced rather than reasoned about.** v0.1.7's closed label map and its pre-hardening `lookup` are carried verbatim in the probe (§16 and §17) and in `apps/mobile/src/features/auth/legacy-chapter-rendering.test.ts`, each behind a must-fail control requiring them to THROW on `never_married` -- without which a drifted copy makes every other assertion in those sections vacuous. §16 performs the own-profile read with v0.1.7's exact select list, asserted against `SessionProvider.tsx` so the probe cannot drift into exercising a request nobody sends, and with no capability header; §17 sweeps every legacy surface and renders every chapter that came back through v0.1.7's own renderer, which was handed `divorced`, `widowed` and `null` -- nothing unrenderable, and `never_married` on no surface. Three mutations have gone UNCAUGHT at first attempt and every one exposed a real gap rather than a bad mutation: the probe had no assertion that the established population is still in the deck while the switch is SHUT -- which is the exact state step 2 of the rollout leaves production in, and which a fingerprint comparison cannot see because it compares two configurations and both were wrong -- and deleting rule 5\'s branch changed nothing, because `profiles_never_married_not_open` independently refuses to store the openness that branch would have read, so the mutation has to be an inversion; and the `new`-vs-`old` onboarding test passed because §16 patched the chapter alone, which either version allows -- it now asserts the single-statement finish, the case where a client writes the chapter and completes onboarding together and reading `new` would refuse an applicant their own last step. Activation is five ordered steps in `docs/23-expanded-eligibility.md` and step 3 is publishing 0.1.8; **nothing has been exercised on a physical device**",
      "supabase/migrations/20261206100100_never_married_enum_value.sql, supabase/migrations/20261206100200_expanded_relationship_eligibility.sql, packages/eligibility/src/index.ts, scripts/eligibility-local-probe.mjs, docs/23-expanded-eligibility.md",
      "built and locally proven, not applied, not activated, no APK"],

    ["❗**`revoke execute ... from public, anon, authenticated` is not a boundary on a plain-SQL function, and two functions had been relying on it for months.** Measured on the local stack, not reasoned about. `relationship_statuses_may_meet` was written `immutable` with no `SET` clause and revoked; the ACL was correct (`{postgres=X/postgres,service_role=X/postgres}`); a member\'s COLD call was refused 403/42501; and after the service role -- which legitimately has EXECUTE -- had called the same RPC 25 times on PostgREST\'s pooled connection, the member\'s call answered **200**. A `language sql` function with no `security definer` and no `SET` clause is INLINED: Postgres substitutes its body into the calling query at planning time, and afterwards there is no function call left for a privilege check to attach to; PostgREST\'s prepared statements then reuse that plan for every later caller. Volatility is irrelevant -- `immutable` and `stable` behaved identically, and `immutable + set search_path` and `stable + security definer` both held. `disclosed_religion` and `phone_is_verified` were in the same position and are pinned by `alter function` at the end of `20261206100200`. **Neither was ever actually reachable** -- the bypass needs the service role to call that exact RPC on the pool and nothing does, and both are pure functions of arguments the caller already holds, so nothing would have leaked; what was wrong is that the boundary was softer than it read. `npm run security:invariants` now refuses any revoked `language sql` function carrying neither `security definer` nor a `SET` clause, and the probe asserts the refusal cold AND warm, because the warm case is the one that found it",
      "supabase/migrations/20261206100200_expanded_relationship_eligibility.sql, scripts/security-invariants.mjs, docs/23-expanded-eligibility.md",
      "found and fixed in this change"],

    ["**`npm run security:invariants` was reporting a failure for the wrong function, and had been since `20261130100100`.** Its `fn()` helper matched the function name as a PREFIX and kept the LAST match in file order, so `fn(\"member_profile\")` returned `member_profile_visible` -- a different, 653-character function that does not read the photograph setting and never should. \"member_profile() honours the visibility setting\" therefore failed against a function that was never supposed to pass it, while the real `member_profile` has carried `photos_withheld(p.id)` since `20261204100100`. Found by printing what the match actually was. Anchored with `\\s*\\(`; the suite went 60/61 to 63/63 including two new checks. A gate reporting a failure for the wrong function is the same class of defect as one reporting a pass for nothing, and this repository has had both",
      "scripts/security-invariants.mjs",
      "fixed in this change"],
    ["**The discovery reach control is live and 0.1.7 is the published build. What remains open is only the installed base.** `20261205100100` was applied to production on 2026-12-05 (75 -> 76 migrations) and the web deployed the same day, so a member can reach `Where to look` on eraya.app now. Android **0.1.7 / versionCode 9** is published as the `android-v0.1.7` release, and [PR #181](https://github.com/Rahul9046/Project-phoenix/pull/181) **merged on 2026-12-06 as `8a8dfca`**, so both `/downloads` aliases and `app-version.json` now hand out 0.1.7 and the 0.1.5/0.1.6 population is told it exists. A member on an older build is **still honoured correctly**, because `discover_members` kept its signature byte-identical and reads the column rather than taking an argument: an installed build cannot offer the control and cannot contradict it either. v0.1.4 contains no version check at all and has to be reached by hand. ❗**Manual testing on a physical device was WAIVED BY THE OWNER for 0.1.7 -- it was not performed and not attempted**, and the owner accepted that risk explicitly. What exists is artifact verification only: `apksigner` (v2+v3, `CN=Eraya, O=Eraya, C=IN` / `dd86912d484071325c874aac0c4e84a0b7ba06c80d159d445b84bae081aafd3c`, RSA 4096), `aapt2` badging (`app.eraya.mobile`, versionCode 9, versionName 0.1.7, minSdk 24 / targetSdk 36 -- unchanged from 0.1.6, so no device is retired), SHA-256 `0350e1484e3998b855dbd294a0b146c74e24a447fc799a5e42eaf620dea6df95`, and the published asset downloaded back from the release and `cmp`-ed byte-identical to the Gradle output. Correspondence between the bytes and the tree was proven rather than assumed, because the APK existed before the commit did: the shipped bundle contains `Where to look`, `Elsewhere in India`, `Also look across India`, `Elsewhere in {state}` and `discovery_reach`, none of which exist before #180. The release tag anchors to `db64415`, the version bump and nothing else. `apps/mobile/src/features/updates` is byte-identical to the `android-v0.1.6` tag and `app-version.json` still carries no minimum-version field, so the notice stays advisory and locks nobody out. This is a real departure from 0.1.4-0.1.6, each of which had at least basic hands-on use, and it is stated here rather than left to be inferred from silence. ❗ **Deploying it is not a plain `supabase db push`.** `20261125110100_payment_mode_and_commercial_gate.sql` is still unapplied and sorts earlier, so push fails closed with `Found local migration files to be inserted before the last migration on remote database` and offers `--include-all` -- which would apply the payments migration too, and that is explicitly not wanted while Cashfree and Razorpay have both refused Eraya as a merchant. Proven instead by withholding that one file and dry-running: `Would push these migrations: 20261205100100_discovery_reach.sql`, exactly one, with the withheld file restored byte-identical afterwards. See the selective-deploy note in docs/18. Validated by 58 live REST assertions and 6 of 6 mutations caught, including a pass stopping counting as a decision and demonstration isolation dropped from the clause that moved. ❗**The earlier rollback note in this row was wrong and `docs/08-backend.md` now says so.** It read that an UPDATE back to `country` IS safe because `country` is what everybody already had. That is the same mistake photograph privacy made: `discovery_reach` has exactly the shape that made `photo_visibility` unrecoverable -- the default is `country`, nothing records a previous value, and a deliberate `country` is indistinguishable from a row nobody has touched, so there is no `WHERE` clause separating a member who chose nationwide from one who never visited the screen. A table-wide UPDATE would silently widen somebody who asked to be shown only their own city, and dropping the column does the same thing with extra steps. Rolling back therefore means **withdrawing the control, not resetting the preference**: hide it on both clients and go on honouring what is stored, because that is still what the member asked for. Only the member can undo their own choice. Today the question is moot -- all 128 rows read `country` -- but it will not stay moot, and the safe habit has to exist before the first narrowing does",
      "supabase/migrations/20261205100100_discovery_reach.sql, docs/08-backend.md, apps/web/src/features/marketing/android-app.ts, apps/web/public/app-version.json",
      "shipped; Android 0.1.7 published and the website points at it"],
    ["**Photograph privacy is live on both clients. What is not closed is the installed base.** The migration applied to production on 2026-12-04 (74 -> 75 migrations), the web deployed the same day, and Android **0.1.6 / versionCode 8** was published on 2026-12-05 as the `android-v0.1.6` release. So a member can reach this setting on eraya.app today, and on Android as soon as they install 0.1.6. **The gap is the people already on an older build, and it is a communication problem rather than a code one.** v0.1.5 does not offer the control -- its bundle predates it -- but it does read `app-version.json`, so it will show the dismissible notice and 0.1.6 is the first release that notice can actually announce. **v0.1.4 contains no version check at all**, so nothing published can tell it anything and that population has to be reached by hand. A member on either build is still **enforced against correctly**, because all four enforcement points are in the database rather than in a client; the asymmetry is only that they cannot reach the setting for themselves. The published artifact was verified rather than trusted, after the upload and not just before it: downloaded back from the release and compared, it is **byte-for-byte the APK that was installed on a device and tested**, SHA-256 `302b9132203f38f73a14e9d4818ccd73454036f05c488f8ad43d5befa792d663`, signed `CN=Eraya, O=Eraya, C=IN` / `dd86912d484071325c874aac0c4e84a0b7ba06c80d159d445b84bae081aafd3c`, RSA 4096 -- the same key as 0.1.4 and 0.1.5, which is what lets it install in place rather than demanding an uninstall. `minSdkVersion` 24 and `targetSdkVersion` 36, measured against the published 0.1.5 APK rather than inferred, so this release retires no device that could run the last one, and `apps/mobile/src/features/updates` is byte-identical to 0.1.5, so the update notice stays advisory and dismissible. The release tag anchors to the commit that carries the version bump, which closes the earlier defect that these bytes came from a tree state existing on no branch. ❗**The rollback this feature shipped with is no longer safe as written.** It was documented as a single UPDATE setting every row to `eligible_members`, which was true while every row was the backfilled default. As of 2026-12-05 **one real member has chosen `connections_only`**, so that statement would now publish the photographs of somebody who asked for them to be private -- the one outcome this feature exists to prevent. A rollback has to exclude rows a member set deliberately, and there is no stored flag distinguishing a deliberate `connections_only` from a backfilled one, only the fact that the backfill wrote `eligible_members` to everybody. So the honest position is that the controls can be withdrawn from the UI but the preference column cannot be reset, and nobody should reach for the old one-statement revert. ❗**Exhaustive manual regression testing was not performed on 0.1.6.** Basic use and selected high-priority paths were checked by hand on a physical device and that limitation is accepted deliberately. It is stated here rather than implied by silence, because everything else in this entry is measured and this one thing is not",
      "supabase/migrations/20261204100100_photograph_visibility.sql, docs/22-photograph-visibility.md, apps/web/src/features/marketing/android-app.ts, apps/web/public/app-version.json",
      "live on both clients; older installs cannot reach the control"],
    ["**A signed URL issued before a member restricts their photographs keeps working until it expires, and nothing recalls an image already on a device.** Both clients call `createSignedUrl(path, 3600)`, and a signed URL is a self-contained token the storage service validates without re-consulting the policy. The worst case, stated exactly: a member who restricts photographs that have been visible is exposed to anybody who loaded a card in the preceding hour, for the remainder of that hour. **Measured rather than assumed** -- the probe mints a URL, changes the setting, fetches it again, and reads the expiry out of the token itself to assert the window is bounded at 3600s. What IS guaranteed from the moment the migration applies is that no new signature can be minted and the bytes are unreachable directly, by a remembered path or a guessed one. The member is told this on the screen BEFORE they choose, in all six languages, and a unit test asserts every translation names the hour and that no string in the panel says `immediately`, `instantly`, `revoke` or `no longer see`. Three things would close more of it -- a shorter signature lifetime, rotating the object path when the setting changes, proxying the bytes through a request that re-checks the policy -- and each is a larger change with its own cost; none is attempted",
      "scripts/photo-privacy-local-probe.mjs, apps/web/src/features/account/photo-privacy.test.ts, docs/22-photograph-visibility.md",
      "accepted"],
    ["**Facebook sign-in has never worked for anybody, on either client, and was switched off on 2026-11-25.** It was found by arithmetic rather than by a report: `auth_events` held three `facebook_auth_success` rows and `auth.identities` held **zero Facebook identities**, which cannot both be true of a working provider. The Meta app is in Development mode, so only app admins, developers and testers reach the consent screen; Business Verification plus App Review of the `email` permission is what lifts that, and nothing in this repository can move it along. The credentials are not the fault and were ruled out rather than assumed -- Supabase builds a valid dialog URL, Facebook recognises the app id, and the config diff shows a real id stored rather than the literal `env(...)` text that a missing variable would have pushed. **The second half of the defect was ours, and is the reason it went unnoticed for an unknown length of time.** The web recorded `${provider}_auth_success` at the instant it handed the browser off, before the provider had said anything, with `reason: \"handoff\"` as the only hint that the word was not meant literally -- and `/auth/callback` recorded *nothing* on any failure path, so a provider refusal, a missing code and a failed exchange all ended in a redirect to `/login?error=` and no event at all. The funnel had a beginning and no end. `/auth/confirm` had the same gap, which is part of why 21 email requests on 22-24 November showed only 11 successes. That is the same error as a trust mark for something Eraya has not checked, in analytics rather than in the UI: a success nobody witnessed. Fixed by separating the two: the handoff is now `*_auth_requested` (migration `20261125100100`, applied and verified in production), and the outcome is written server-side by the route that actually saw it. `requested` far exceeding `success + failure` is the signature of a provider that never returns anybody, and no single event could show it. Switching the provider off is the whole fix on Eraya's side and needed no deploy -- both clients read `/auth/v1/settings`, so the button left eraya.app within the five-minute revalidate window. **Mobile had to be fixed first for that to be true:** its provider list was a hardcoded `[\"google\", \"facebook\"]`, a copy of `config.toml` that nothing kept in step, so turning Facebook off would have left a dead button on every installed copy. It now reads the same setting. Installed Android builds still show the button until the next release, where it now fails in-app rather than opening a browser tab onto a JSON error. Restoring it the day Meta approves is `enabled = true` plus `npm run config:push` -- no deploy, and no mobile release either", "supabase/config.toml [auth.external.*], apps/web/src/features/auth/server-events.ts, apps/web/src/features/auth/oauth-handoff.ts, apps/mobile/src/features/auth/sign-in.ts, supabase/migrations/20261125100100_provider_auth_requested.sql", "off; blocked on Meta, telemetry fixed but undeployed"],
    ["Phone verification works on the web and is proven in production: a real Indian number was verified on eraya.app through the MSG91 widget with hCaptcha enabled. The app is a separate path — it uses the OTP API, and until 2026-09-23 the build production served never called MSG91 at all; see the next row. With that closed, the app now fails honestly and the remaining blocker is a template, which on the same day turned out to be a larger obstacle than \"pending approval\" suggested: Eraya owns no DLT registration at all. `getWidgetProcess` reports the live widget's MOBILE and RETRY processes with an **empty** `templateId`, so the web's SMS ride MSG91's own DLT entity — which is how a working widget and an empty Templates page are both true, and why there is nothing for the app to borrow. The OTP API requires a template registered to Eraya's own Principal Entity, so the app's phone step is blocked on operator paperwork rather than on a dashboard field. On 2026-09-22 it became **optional on both clients**, and on 2026-09-24 it was **removed from the app entirely for the private Android beta**: onboarding now begins at Name and runs nine questions rather than ten, and the \"Verify phone\" control is gone from You → Verification. No placeholder stands in either place, because a disabled control or a \"coming soon\" is the same promise made worse by being unactionable. Nothing is written in the removed step's place — `onboarding_completed` already sorts above `phone_verified`, so a member who finishes on the app is past that point on both clients without a stage being recorded on their behalf. What \"Phone verified\" means is untouched: still `phone_verified_via = 'msg91'`, still written only by an edge function holding the service role, still shown on the Verification screen and the You tab, including for a member who verified through the website. Both phone screens are left working and reached by nothing, so restoring the step is putting \"phone\" back at the head of `onboardingSteps`, the two navigations in `features/auth/routing.ts` and the action in `app/you/verification.tsx` — not a rebuild. The website is untouched and still verifies through the MSG91 widget. One consequence worth naming: somebody mid-onboarding on the app who opens the website is asked for a number there, which is benign because that flow works, and stops once they finish", "supabase/functions/phone-otp-* (app), phone-widget-* (web, done), apps/mobile/src/features/auth/routing.ts", "removed from the app for the beta"],
    ["**The app's phone verification has never reached MSG91, and what runs in its place mints real verified marks.** Found 2026-09-23 while diagnosing why no SMS arrived on an Android build. `phone-otp-request` and `phone-otp-verify` are version 8, deployed 2026-09-06T05:54:26Z; `OTP_DEV_CODE` was set on the hosted project eight seconds later, at 05:54:34Z, in the same sitting. The `isLocalStack()` guard that makes the development stub unreachable on a deployed project arrived ten days later in `519cb28` (2026-09-16, \"shut the development hole\") and **those two functions have never been redeployed**, so production runs `developmentCode()` with no gate: `sendOtp` returns success without calling the provider and `verifyOtp` accepts that one fixed code. The source says otherwise and is correct; the deployment is what members meet. Three things make this worse than a stalled feature. `complete_phone_otp` writes `phone_verified_via = 'msg91'`, which is exactly what `phone_is_verified()` requires, so a static six-digit secret mints the trust mark this product withheld for months on principle — bounded by the five-attempt limit and the daily caps, never rotated, and shared with whoever has seen the dashboard. The audit trail reads as success: `phone_otp_sent` rows were written for both attempts on 2026-09-23 at 13:29Z and 13:30Z. And the screen tells the member a code was sent, in a sentence hardcoded in English that bypasses the locale files the app had just been given. **Closed the same day, at 14:14:33Z**, by deploying the functions that were already written: both are now v9, and neither `index.ts` changed by a character — the entire delta was the nine-line guard in `_shared/msg91.ts`. The three `phone-widget-*` functions were left untouched, so the web path is bit-for-bit what it was. The close was then measured rather than assumed, which matters more than the fix: a throwaway account called `phone-otp-request` with a well-formed number, and production answered `unavailable` and recorded `not_configured` — a status reachable only when `developmentCode()` returns null — where the identical call two hours earlier had answered `sent`. The account was deleted afterwards, so its rows cascaded away and no member's allowance was spent; MSG91 was never contacted. One limit is worth stating rather than glossing: `phone-otp-verify`'s development branch cannot be exercised end to end while no template exists, because opening a verifiable request row requires a genuine send. What is established is that the gated `msg91.ts` is the deployed one, uploaded with both functions in a single command, and that `verifyOtp` reads the same `developmentCode()`. `OTP_DEV_CODE` remains set on the project and is now inert", "supabase/functions/_shared/msg91.ts, supabase/functions/phone-otp-request, phone-otp-verify", "shipped"],
    ["Account deletion from the web failed in production and the account survived. The Worker `eraya-web` carried no secrets and no environment bindings at all, so `getServiceRoleKey()` threw, the server action rejected before `deleteUser` was reached, and the member was shown a generic try-again message. Configuration, not code — no code change fixed it. `SUPABASE_SECRET_KEY` was set on 2026-09-22 and the live version now lists it, so the cause is gone, and on 2026-09-23 an account was deleted through eraya.app and the path confirmed end to end. The database side was never in doubt (every migration applied; cascades verified in production against throwaway accounts carrying interests, a connection, messages, blocks, reports, moderation rows and a subscription)", "apps/web/src/features/account/actions.ts, apps/web/src/lib/supabase/env.ts, apps/web/wrangler.jsonc", "shipped"],
    ["Web phone verification reported every failure as an outage. `describeAuthError` renders by error *kind*, and every phone refusal except a cooldown carries the kind `generic`, so a number already registered to another account, a daily cap and a dead widget all read as \"Something went wrong on our side. Please try again.\" A cooldown was worse than generic: it mapped to `rate_limited`, whose copy is about email links and spam folders. Found 2026-09-22 when a second account could not verify a number the first had taken. Shipped 2026-09-22 in `924719c`: the screens render the sentence written for the status, and `phone-widget-begin` (v2) returns `number_taken` rather than masking it, so a number already in use now says so outright. Both halves are live and production was confirmed serving the new copy by fetching its own JS bundle, and the flow was walked by hand on 2026-09-23 when the whole verification path was proved end to end", "apps/web/src/features/auth/describeAuthError.ts, phone-verification.ts, supabase/functions/phone-widget-begin", "shipped"],
    ["The web code screen showed copy from the mocked era: \"Checking codes by SMS is not switched on yet, so any six digits will do for now.\" It was shown to every member on eraya.app while MSG91 was sending real codes and real codes were being required — the screen told people the opposite of what the system was doing. No flag or environment guard was involved; the string was simply never revisited when verification went live. The same screen had no way to ask for another code, so anybody whose SMS did not arrive could only go back. Both shipped 2026-09-22 in `1b14f72`: the screen names the number it sent to, masked to the last two digits, and carries a resend control on a sixty-second countdown that the server's own `retryAfter` corrects when the two disagree. Production was confirmed serving the new copy and the countdown by fetching its own JS bundle. The mock sentence is still *in* that bundle and cannot be reached from it — the string stays for the app, which has no other way to say that its SMS path is genuinely off, and no web code references it. The copy and the countdown were then walked by hand on eraya.app and are correct; pressing the button is not — see the next row", "apps/web/src/features/auth/screens/OTPScreen.tsx, packages/i18n/src/locales/*", "shipped"],
    ["Pressing \"Resend code\" fails in production. MSG91's widget renders its captcha into an element the page must provide, and `#msg91-captcha` exists only on the phone screen — the code screen never renders it, so the one operation that sends a new message has nowhere to validate a captcha and fails. Eraya's own side is not at fault and was ruled out from the audit trail rather than assumed: `phone_otp_resent` is recorded at 08:22:56 with no `phone_otp_send_failed` after it, 66 seconds past the previous send, so `phone-widget-begin` answered `allowed` and opened the request row. What confirms the shape is that `verifyOtp` works from that same screen — the widget, its script and its session all survive the navigation intact, and only the operation needing a captcha fails. Fixed in `6e8ea80`, which is committed locally and has reached nothing: the container is rendered on the code screen on the same terms as the phone screen, and the widget is initialised when the screen opens rather than inside the click, because a challenge appearing in the same breath as the send is one nobody has solved yet. That restores a captcha to a path that was silently missing one rather than relaxing anything. A fix shipped 2026-09-22 (`6e8ea80`, PR #60 → develop, #61 → main) and **did not work**, which is the more useful half of the entry. It rendered the container on the code screen; a container is inert unless MSG91 is asked to draw in it, and it is only asked during `initSendOTP`. `ensureWidget` returns early once `initialised` is set, so on the code screen the widget is never re-initialised, nothing is ever drawn into the new element, and the hCaptcha built on the phone screen was destroyed when that route unmounted. The box exists and is permanently empty. Re-tested on production at 09:00 against the deployed fix and refused identically; the server was exonerated a second time from the same audit trail (`phone_otp_resent` at 09:00:30, no `phone_otp_send_failed`, 81 seconds after the send). A second fix shipped (`da4dd36`) moving the element into the `(auth)` layout, which does not remount between the two screens. The lifetime problem is solved and stayed solved. It also broke phone verification outright, which is the more important entry below", "apps/web/src/features/auth/screens/OTPScreen.tsx, msg91-widget.ts", "superseded"],
    ["**Nobody could verify a phone number on the web**, for about twenty minutes on 2026-09-22. The captcha was not visible on the phone screen, so the first send could not be completed and sign-up stopped there — a worse fault than the resend bug the change was fixing. The cause was placement, not lifecycle: `AuthLayout` opens with `min-h-dvh` and fills the viewport by design, so the container appended after it in `(auth)/layout.tsx` began exactly one screen below the top of the page, outside the centred column. It was present, valid and initialised before MSG91 ran — production HTML confirmed exactly one such element — and simply off-screen. The container had been doing two jobs and only one survived being hoisted: a target MSG91 can draw into, and a place in the reading order where a person meets the challenge before pressing Continue. Fixed in `4a48aab` (PR #64 → develop, #65 → main): the element is `sticky bottom-0`, centred to the form's column width, and paints nothing while it is empty. It is deployed, and unlike the two fixes before it, it was proved rather than inferred — a stand-in was injected into the live container on eraya.app and its `getBoundingClientRect()` measured against the viewport, because nothing this repository can run sees an element one screen too low. The bug the sequence began with was never in any of this. It was found on 2026-09-23 and is the row below: `retryOtp` was being passed a null channel, which this widget refuses. Three deploys were spent on the captcha because the failure arrived as a generic outage sentence and the captcha was the last thing that had been touched — which is the part worth keeping, not the fix", "apps/web/src/app/(auth)/layout.tsx, features/auth/components/AuthLayout.tsx", "shipped"],
    ["**Resend has never worked on the web, and the cause was one argument.** `window.retryOtp(null, …)` is correct for a widget of type \"1\", where the channel is ignored. Eraya's is type \"2\" — Custom — and there the channel is mandatory: MSG91's `validateInputData` builds an `Error` when it is missing, and `retryOtp` is the only one of the three exposed methods that calls that function *without* handing it the failure callback. So the widget threw synchronously instead of reporting through the callback it had been given. The throw landed inside the promise executor, rejected instantly, and reached the member as \"We could not send your code just now\" — the same sentence an outage produces, carrying none of MSG91's own wording. That is why four separate diagnoses missed it: three aimed at the captcha, one at the rate limits, each sound about the code it changed and none of them about this. Fixed 2026-09-23 in `0eb1e47` (PR #73 → develop, #74 → main) by naming the channel, read from `getWidgetData().globalDefaultChannel` rather than hardcoded because the value belongs to the dashboard. Confirmed against the live widget: `widgetType` is `2`, `globalDefaultChannel` is `11`, and the RETRY process is SMS. Deployed, verified in the served bundle -- which no longer contains a bare `retryOtp(null)` anywhere -- and then **walked by hand on eraya.app: a second SMS arrived and the newest code verified.** That last sentence is the one that counts. Three earlier fixes to this button passed every check available to this repository and were wrong, and the only thing that separated this one from them was somebody watching a message land on a handset", "apps/web/src/features/auth/msg91-widget.ts, scripts/phone-limits-probe.mjs", "shipped"],
    ["The captcha was in the wrong place and said nothing about when it mattered. It sat stuck to the bottom of the viewport on every screen in the auth group -- the name, the birthday, the photograph -- because the element cannot be unmounted between screens and that was the only arrangement found that survived the journey. Continue was pressable before the challenge was answered, so the first press failed, and the box that would have fixed it was somewhere else on the page. Corrected 2026-09-23 in `6e62cc8` (PR #76 -> develop, #77 -> main): the container now has a parked position off-screen in the `(auth)` layout and `CaptchaSlot` borrows it while a screen wants it, so there is still one element and one initialisation and it is seen only on the two screens that verify a number; on the phone screen it sits immediately above Continue in the form's own column; and Continue is disabled until MSG91's own `isCaptchaVerified()` says the challenge is answered. The gate reads the widget's access token and never a checkbox, and when no challenge can be found at all it leaves the button alone, because disabling Continue forever for a widget with captcha validation switched off is a worse fault than showing it early -- the server refuses an unsatisfied send either way. Moving the node was the part this repository had already guessed wrong about three times, so it was established by experiment before it was written: a page was served, the real widget initialised into one container, and the container reparented -- the challenge survived, re-rendered and stayed interactive. Verified in a browser before it shipped -- one challenge rather than two, above Continue, Continue disabled while unanswered, the container returned to its parked position intact on navigating away -- and **walked on eraya.app afterwards**, where a member solved the challenge, received a code and verified. One thing remains unverified and is worth keeping written down rather than assumed: the render on a very narrow phone. hCaptcha's box is a fixed 302px and the column on a 320px device is 280px, so the slot carries `overflow-x-auto` as a guard, which is reasoning rather than a measurement -- no harness available here would drive the viewport below desktop width", "apps/web/src/features/auth/components/CaptchaSlot.tsx, useCaptchaGate.ts, app/(auth)/layout.tsx", "shipped"],
    ["The code screen asked for a captcha nobody needed, offered a button that did nothing useful, and had no way out. A challenge sat under the six boxes even though a resend sends no captcha token at all -- MSG91's `getOtpResendAction` builds its request without one -- so it was furniture on the one screen where a person is already waiting. Continue was pressable with an empty field, which spends a round trip to be told what the screen already knew and answers somebody who typed nothing with an error about what they typed. And the step was optional everywhere except here: the phone screen has always offered a way past it, but the person who wants one has usually already given a number and is waiting for a message that is not coming. Fixed 2026-09-23 in `a0647a1` (PR #79 -> develop, #80 -> main), one file: the captcha is gone from this screen and stays parked, Continue waits for six digits, and Skip for now sits below it. Skipping reuses `recordPhoneStepComplete`, so it writes the stage and nothing else -- proved rather than asserted, by checking afterwards that the profile carried no number, no timestamp and no status, and that the member had zero phone events and zero OTP request rows. Somebody who came from Account -> Verification goes back there with nothing written at all. Verified on eraya.app itself rather than only locally, by reaching the screen through seeded session storage so that no message was sent: no challenge on screen, Continue disabled at nought digits and enabled at six, resend and Change phone number both still present", "apps/web/src/features/auth/screens/OTPScreen.tsx", "shipped"],
    ["Web phone verification refused with \"That is several codes in a short time\" and the refusal outlived the day it was earned. Diagnosed and then fixed on 2026-09-23; the accounting underneath it is now truthful and `npm run phone:probe` holds it there with 39 checks. `begin_phone_otp` returns `user_daily_cap`, which `phone-widget-begin` passes through and the client renders; the audit trail records the same reason on every attempt, so nothing is being masked and MSG91 is never reached — which is why the provider's IP list shows every address Normal and why hCaptcha succeeding proves nothing, the captcha belonging to a widget that is opened after this gate. The rule is a rolling twenty-four hours on `requested_at` against a cap of five, not a calendar day, so five requests made across one morning still refuse the next morning until each rolls out individually. Two genuine defects sat underneath a correct refusal — every limit counting `sent_at` was dead on this client, and the limit that worked counted widget openings rather than codes — and both are repaired; see section N. Nothing was raised to make testing easier and no production row was edited: the historical rows stay as the attempts they certainly were rather than being backfilled with sends nobody observed, and they leave the rolling window on their own", "supabase/migrations/*truthful_otp_send_accounting*, supabase/functions/phone-widget-sent, apps/web/src/features/auth/phone-verification.ts", "shipped, one manual test outstanding"],
    ["**A member who finished signing up met Cloudflare's Error 1102 instead of the product**, at 14:33:51Z on 2026-09-23, six seconds after their stage was written. Not a loop and not the destination page: the same render was reproduced against production nine times — with a throwaway account brought to the incident account's exact shape, signed in through the site's own `/auth/confirm` so the cookies were a browser's — and `/home`, `/account`, `/discovery` and `/connections` all answered 200. What `wrangler tail` shows on the live Worker is the answer. A cold isolate spends **422–659 ms of CPU** before it serves anything; a warm one spends **48–99 ms**. The decisive measurement is `/login` at 659 ms — the cheapest signed-out page in the product costs *more* on a cold isolate than `/home` does, so the cost is the Worker booting rather than any page rendering. The spread is the fault: a distribution whose tail crosses a limit fires intermittently and cannot be provoked on demand, which is exactly what was observed. Completing onboarding is not a cause, only the most reliable way to arrive at a signed-in route on an isolate that has not served one. The largest contribution this repository owns is the locale bundle: `packages/i18n` imports all six dictionaries statically, and they compile to a single **507 KB** chunk that is in the server chunks *and* shipped to the browser, so every cold isolate parses six languages to render one. **SUPERSEDED 2026-09-24 evening -- it is CPU, and the plan is why.** `wrangler tail` reports these invocations as `outcome: exceededCpu` with the exception `Worker exceeded CPU time limit.`, and the kills sit at exactly 10.00 ms. A CPU kill sits *at* the ceiling, and 10 ms is the Workers **free plan** budget -- the plan `wrangler.jsonc` records choosing. The 30 seconds reasoned from below is the *paid* Standard limit, and GraphQL analytics has no `outcome` dimension, which is why it reported `exceededResources` and the memory reading survived a whole day. Startup is not implicated either: the deploy prints `Worker Startup Time: 18-25 ms`. This retro-explains everything -- the locale bundle and the 12-to-1 Supabase client change both cut *per-request* CPU and both helped; removing `@vercel/og` cut *startup* work and changed nothing. A fourth fix (skipping `getUser()` when no `sb-` cookie is present) cut median CPU 34 ms to 23 ms and p90 56 ms to 31 ms, and the signed-in walk now draws 4 `exceededResources` against 87 successes rather than 14. It is not zero and will not reach zero: a dynamic Next.js render costs ~23 ms median against a 10 ms budget, so the remaining options are the paid plan, making public routes static, or leaving Workers. The reasoning preserved below is kept deliberately -- a worked example of a plausible number being adopted as a cause. The original reasoning, now known wrong, followed: it was read as memory rather than CPU from Cloudflare's aggregate analytics. Workers Logs refused the request — wrangler's OAuth token carries no observability scope, so the per-event line for Ray `a3fa4451d979008a` was never read — but the GraphQL API answered it by arithmetic. The Worker runs on the `standard` usage model, whose CPU ceiling is 30 seconds; the five killed invocations had burned 12.8 ms at the median and 65.6 ms at p99, while successful invocations on the same Worker routinely burn 700–811 ms without being touched. Nothing exceeds a thirty-second budget in sixty-six milliseconds, and the only other per-invocation ceiling on Workers is memory: 128 MB, shared by every request an isolate is serving. The corroboration is the other event in the window: on 2026-09-22 at Milan, 174 requests died as `exceededResources` at a flat 10.00 ms of CPU each. No CPU-limit story produces that; an isolate already over its memory ceiling, killing everything assigned to it, produces exactly that. The fix was deployed on 2026-09-24 at 06:19:32Z and is live — Worker version `abf47c37`, carried forward into `37501775` at 07:50:15Z — and **it did not close this**. Walked on production the same morning: all six languages render on every public and onboarding screen, and `/home`, the post-onboarding destination, answers 200 in all six. But a sequential walk of the signed-in routes at roughly one request a second drew **14 fresh `exceededResources` in a single five-minute bucket at Marseille**, on the deployed fix, at 10.0 ms of CPU against 279 ms for healthy requests on the same Worker — the same memory signature as the original. Repeating the walk three seconds apart returned 9/9 at 200 and produced no errors at all. So the honest position is narrower than \"fixed\": the largest contributor Eraya owns has gone, normal single-member pacing is healthy, and the ceiling is still reachable by sustained traffic on signed-in routes. Production was running the 07:52:29Z build when the member met this and the signed-in routes had not changed since 2026-09-22, so no deployment caused the original", "apps/web/wrangler.jsonc, packages/i18n/src/index.ts, apps/web/src/features/i18n/server.ts", "deployed; still reachable under load"],
    ["**A paid term never stops entitling, because nothing expires it and three of the four readers do not check the date.** Established 2026-10-03 by a read-only inspection of the whole payment path. `subscription_status` has an `expired` value and *nothing in the project writes it* — no trigger, no job, no `pg_cron` — so a term that has run out sits at `active` indefinitely. That is survivable only if every reader tests the date, and one does: `my_membership_for()` requires `current_period_end > now()`. The other three test `status` alone, so they read a lapsed row as a live one — `loadMembership()`, which decides **all** web premium; mobile's `readTier()`, which decides the tier the app's UI offers; and `revert_last_pass()` / `reverts_remaining()`, which grant the 15-revert allowance that is the one premium capability actually enforced anywhere. Net effect: somebody who buys a single month keeps web premium and the larger allowance for ever. The shape of the mistake is worth more than the mistake — `npm run payments:probe` *does* wind a term into the past and assert that it expires, against `my_membership`, the one path that was already right. Asserting the correct path is why four weeks of green probes said nothing about the three wrong ones",
      "apps/web/src/features/membership/entitlements.ts, apps/mobile/src/features/membership/entitlements.ts, supabase/migrations/20260830160400_discovery_v2.sql, supabase/migrations/20260906100100_payments.sql", "broken in production"],
    ["**Two of the three benefits Premium is sold on do not exist.** `canUseIncognito` and `canUsePriorityVisibility` are seeded in `entitlements`, advertised by name on the web membership screen, on the mobile membership screen and in the public pricing table, and implemented nowhere: both keys have zero references in any SQL or TypeScript outside the entitlements plumbing itself, and the live `discover_members` — the one in the religion migration — carries no tier term at all, so a paying member's profile is ordered exactly like a free one. Only `revertLimit` (3 → 15) is genuinely enforced, and it is enforced in SQL where it cannot be edited. Section L of this document reads the matrix straight from the table and will therefore list all three as premium capabilities; the table is what the product promises, not what it does. The precedent for the honest fix already exists in this repository: `canSeeInteresters` was sold the same way and was retired on 2026-09-20 by deleting its two rows, which stops the pricing page advertising it because that page is generated from them",
      "supabase/migrations/20260826100600_seed_membership.sql, supabase/migrations/20260922120100_religion.sql, apps/web/src/app/(app)/account/membership/page.tsx, apps/mobile/app/you/membership.tsx", "broken in production"],
    ["Razorpay is in TEST mode — no real money moves. The account is under review for live payments as of 2026-10-03, so this row is expected to change on somebody else's timetable rather than ours", "mode is read from the key prefix, supabase/functions/_shared/razorpay.ts", "test-only"],
    ["**The webhook's JWT exemption exists only as prose.** `payments-webhook` must be deployed with `--no-verify-jwt`, because Razorpay holds no Supabase session and its signature is the authentication. `supabase/config.toml` has no `[functions.*]` section anywhere in the file, so the requirement lives in a sentence in `docs/10-payments.md` and in whoever remembers it. A plain `supabase functions deploy payments-webhook` applies the default, turns verification back on, and Razorpay's deliveries start returning 401 — at which point the only thing still settling payments is a client happening to come back and reconcile. It is a successful-looking deploy that breaks payments invisibly, which is the exact failure `npm run config:push` was written to prevent for the auth config and which nothing prevents here",
      "supabase/config.toml, docs/10-payments.md", "unversioned"],
    ["**A refund returns the money and the member keeps Premium.** `payments.status` carries `refunded` and `partially_refunded` and nothing writes either; the webhook claims refund events, logs them and deliberately changes no entitlement. That was the right call while the decision was unmade — silently removing access is the worse half to guess at — but it is a decision that has to exist before live money does, and the gap underneath it is larger than refunds: **nothing anywhere in this system ever shortens or ends a term.** The same missing mechanism is what Google Play's `VOIDED_PURCHASE` will need, so it is one piece of work rather than two",
      "supabase/functions/payments-webhook/index.ts, supabase/migrations/20260906100100_payments.sql, docs/10-payments.md", "no policy"],
    ["**Google Play Billing does not exist, and the Android app sells a digital good through an external web checkout.** Searched for `expo-iap`, `react-native-iap`, `BillingClient`, `com.android.vending.BILLING`, `play-billing` and `androidpublisher`: no match outside `node_modules`. No billing library, no permission, no product ids, no service account, no Pub/Sub topic, no verification endpoint. What Android does instead is open `WebBrowser.openAuthSessionAsync` on the **website's** `/checkout`, which is the arrangement Play's Payments policy prohibits for a digital good consumed in the app — and it is the single blocking item for submission. The seam held, at least: the whole client-side gap is one module, `apps/mobile/src/features/membership/payments.ts`, written to be exactly that. Note the asymmetry — the web's own purchase runs Razorpay inline and has never used `/checkout`, so that route and `CheckoutHandback.tsx` become deletable rather than maintainable the day Android stops calling them",
      "apps/mobile/src/features/membership/payments.ts, apps/web/src/app/checkout/page.tsx, apps/mobile/app.json", "blocked"],
    ["**The child safety work is in the database and not yet in front of anybody.** All three migrations were applied to production on 2026-11-01 and verified there — `npm run moderation:probe` returns 69/69, including that deleting a reported account still succeeds with the archive trigger live, that the report survives whichever party leaves, that the original row still cascades away, and that neither a member nor a signed-out caller can reach the archive by RPC or by table read. `npm run security` returns 65/74, the nine failures being the documented by-design ones. **The clients and the three public pages are committed on PR #156, which is open, clean and mergeable against `main` and has not been merged**, so production still offers eight report reasons rather than nine and `/child-safety` still tells people to pick \"Under 18\". The order was deliberate — the enum has to exist before a client can offer the value — and it is the safe direction: nothing breaks while the merge waits, the apps simply do not yet offer `csae`. Two things had to be solved to get this far and both are worth a reviewer's attention. `db push` refused outright with `LegacyDbPushMissingLocalError`, because production carries `20261004100100` (Play Billing Phase 2a, applied 2026-10-04) whose file exists only on the unmerged PR #152 branch; the CLI's own suggestion was `migration repair --status reverted`, which would have recorded an applied migration as reverted and left the history table lying about production. The file was restored from `7446680` instead, byte-identical to `f9f78bc`'s copy, and deliberately not committed. And `main` moved underneath the branch mid-flight — PR #155 squash-merged the same \"Publish child safety standards\" commit the branch already carried — which made #156 conflict until a rebase dropped the duplicate",
      "supabase/migrations/202611011001*, apps/web/src/app/(marketing)/child-safety/page.tsx, scripts/moderation-probe.mjs", "applied; clients awaiting merge"],
    ["**Every one of the three reasons this row used to give for \"no Google Play build can be produced\" is now false, and the real blocker is Google's, not Eraya's.** The debug-signing claim ended with v0.1.4: `plugins/with-release-signing.js` replaces the template's `signingConfig signingConfigs.debug` outright and fails the build rather than falling back, and Play uploads are signed by a separate EAS-held upload key (`a1d8586e…0ff20e13`) that has existed since 2026-09-02. The \"no JDK 17\" claim was wrong when it was written -- Gradle had auto-provisioned Temurin 17 under `~/.gradle/jdks/`. Developer identity verification cleared long ago. **An AAB was uploaded by hand on 2026-10-31 (v0.1.3, versionCode 6), closed testing ran, and Google REFUSED production access twice**, the second time asking for a further fourteen days and citing thin tester engagement and no evidence of acting on tester feedback through updates. So the Play track has been nine releases behind the direct download, carrying none of photograph privacy, discovery reach, expanded eligibility, photograph moderation or the activity digest. **v0.1.10 / versionCode 12 is built to close that** -- the `play` EAS profile, `app-bundle`, signed by the upload key -- and it is the first build that knows which artifact it is: `EXPO_PUBLIC_DISTRIBUTION` is inlined at build time, and the Play copy therefore never shows the \"install the newer APK from eraya.app\" card that Play's Device and Network Abuse policy forbids. It is not uploaded; approval to upload is the owner's",
      "apps/mobile/eas.json, apps/mobile/src/lib/distribution.ts, docs/15-android-signing-and-distribution.md", "built, not uploaded"],
    ["Privacy Policy, Terms and Community & Safety Guidelines are written and published, but no lawyer has read them and they are English-only while the product speaks six languages", "packages/legal, docs/07-open-questions.md", "needs legal review"],
    ["No profile review, photo review or automated moderation exists. Reports are read and acted on by a founder, by hand", "apps/web/src/app/admin/reports", "manual only"],
    ["International cards are refused by the Razorpay account (international_transaction_not_allowed)", "commercial setting, not code", "blocked"],
    ["**This row said \"deployed but noindex\" for as long as the site had been indexable, and the generated table two sections up said `ENABLED` the whole time.** Both were reading the same repository; one read the deploy workflow and one was typed by hand and never revisited. `NEXT_PUBLIC_ALLOW_INDEXING: \"true\"` has been in `.github/workflows/deploy-web.yml` since the launch build, so production has served `index, follow` and `Allow: /` throughout — which is what eraya.app actually returns when asked. The lesson is the one this project keeps relearning in a new place: a hand-maintained claim about a deployment cannot be trusted past the day it was written, and the repository cannot know this particular value at all, because it is inlined at build time from the workflow's environment. `npm run seo:probe` now asks the running site instead, over robots.txt, the sitemap, every public and private route, the canonical host and the JSON-LD", "scripts/seo-probe.mjs, .github/workflows/deploy-web.yml", "corrected"],
  ],

  /* Trust claims are the ones most worth auditing, so they are called out. */
  trustNotes: [
    "No trust mark is shown for anything Eraya has not actually checked. 'Phone verified' was withheld from member profiles for as long as verification was mocked, and returned on 2026-09-22 on a narrower footing than the one it left on: `member_card.phone_verified` is built by `phone_is_verified()`, which requires `phone_verified_via = 'msg91'`, so the accounts the stand-in marked — the demo members among them — do not qualify and cannot start qualifying by somebody widening a query. Absence says nothing: verification is optional, so no profile carries 'phone unverified' and no empty slot is left where a mark would be. Neither mark says 'verified profile' or 'verified member' — Eraya has checked a mailbox and sometimes a handset, not a person. The asymmetry between clients is real and accepted: the app cannot verify anybody until its SMS template is approved, so a mark is available to web members and not yet to app members. What it means is identical on both — an SMS was answered — which is the property that matters; the alternative, withholding a true mark from everybody until the slower client catches up, withholds information a reader is entitled to in order to keep a symmetry nobody asked for. **That claim had a live exception for seventeen days, found and closed on 2026-09-23, and it belongs in the note rather than in a footnote:** the app path was served by a stale build whose development stub accepted one fixed code and wrote `phone_verified_via = 'msg91'` for a number nobody checked. The rule was sound in the source and the query is as narrow as it says; what failed is that a deployment can lag a repository by ten days without anything failing, so a mark this product spent months refusing to show could be earned by typing a secret. Closed at 14:14:33Z by redeploying, and confirmed by asking production what it does — section B. No affected row exists: every `phone_verified_via` value in the database is `'mock'`, from the seeded demo members. That is worth stating precisely rather than claiming a clean bill, because it is true by accident — the throwaway accounts that could have held a stub-written mark were deleted for other reasons, not refused at the time.",
    "Copy is constrained to claims defensible on launch day: no member counts, no testimonials, no '100% verified'.",
  ],

  journeys: [
    ["New user registration", "Email address, then a six-digit code, then onboarding. On the **website** a phone step follows and may be verified or declined; the **Android app does not ask for a phone at all** in the private beta, because Eraya holds no DLT registration and the app cannot send an SMS. The step is absent from `nextRouteFor`, not merely skippable. No password exists anywhere in the product.", "Nothing verifies identity beyond control of the mailbox. Email stays compulsory because it *is* the account: it is the sign-in method, and an unreachable mailbox is an unrecoverable account. A phone is an attribute of an account that already exists, so refusing it costs nobody anything. **The last step of this journey failed in production on 2026-09-23**: a member who finished onboarding was served Cloudflare's Error 1102 on the way into the product. The cause is an isolate exceeding its memory ceiling rather than anything in the flow, and it is section B's own row — but it is worth reading here too, because the place it lands is the worst place in the product to lose somebody. They have answered every question and have nothing to show for it, and the screen they get carries Cloudflare's branding rather than Eraya's, so it reads as the product having collapsed at the exact moment they committed to it."],
    ["Email authentication", "Supabase OTP; the email carries a code, never a link, because a PKCE link cannot be opened on a different device from the one that requested it.", "Deliverability depends on Resend; sender is no-reply@eraya.app."],
    ["Phone verification", "**Optional since 2026-09-22, on both clients.** The step is offered first, and a member may verify, decline and carry on, or come back to it from Account → Verification at any time. Declining writes `onboarding_stage = 'phone_verified'` and nothing else — no number, no timestamp, no status — so a member who skipped is indistinguishable from one who was never asked, and causes zero MSG91 sends. It is offered on both screens of the step, the number and the code, because somebody waiting on a message that never came is the person most likely to want it. Verifying late uses the same screen, the same widget, the same captcha and the same `begin_phone_otp` limits as verifying at signup; there is no second path. Web: MSG91's OTP widget runs in the browser and returns an access token, which `phone-widget-verify` exchanges with MSG91 server-side; the number comes from MSG91's answer and must match the request this account opened. App: the OTP API through `phone-otp-request` / `phone-otp-verify`, because MSG91's widget is a browser SDK and its native SDKs need a config plugin that does not exist.", "**Web: verified in production** on eraya.app with a real Indian number, MSG91 CAPTCHA Validation on and hCaptcha as the provider. **App: never run end to end.** Until 2026-09-23 the deployed functions did not reach MSG91 at all (section B); with that corrected they fail honestly, and the remaining obstacle is that Eraya holds no DLT registration of its own, the web's SMS going out under MSG91's. It is at least no longer a dead end for the member: an app member who cannot get a code declines the step and finishes. Nothing was faked to achieve that — the app still asks MSG91 for a real code and still fails truthfully when MSG91 will not send one. No code is ever stored. The fixed development code is refused unless `SUPABASE_URL` is a local stack — true of the source since 2026-09-16 and, since 14:14:33Z on 2026-09-23, true of the deployment as well. It was not before: the app path spent seventeen days on a build predating that guard, faking every send and accepting one code. Section B. The code screen names the number it sent to, masked to the last two digits, and offers a resend on a sixty-second countdown that is a label on `begin_phone_otp`'s cooldown rather than a limit of its own — and as of 2026-09-23 that is true on the web as well, the cooldown having been unreachable there until the widget path began reporting its sends. The daily allowance is five provider-confirmed codes per account per rolling day, and opening the widget no longer spends one. Section N. The captcha is one element owned by the `(auth)` layout and borrowed by the two screens that verify a number: parked off-screen the rest of the time, so it is never drawn twice and never appears on a screen with no use for it, and shown immediately above Continue on the phone screen, which is disabled until MSG91's own token says the challenge is answered. Getting there cost four deploys and three wrong diagnoses, all of them aimed at the captcha; the resend failure was `retryOtp` being passed a null channel, and the captcha is not involved in a resend at all -- MSG91 sends no captcha token with one. **The whole path was walked on eraya.app on 2026-09-23**: first SMS, sixty-second wait, resend, second SMS, newest code, verified. The code screen carries no challenge of its own, because a resend needs none; it holds Continue until six digits are present, and offers the same way past the step that the phone screen does -- which is where somebody who never received a message actually is when they want it."],
    ["Religion", "Asked once, during onboarding, on both clients. Eight options including \"Prefer not to say\", nothing preselected, and an answer required before continuing -- where declining is one of the answers. Changeable afterwards from Edit profile in the app and from the account screen on the web, including changing it back to \"prefer not to say\", which withdraws it everywhere at once.", "Stored as an enum on `profiles`, null for every account that predates the question -- nothing was backfilled and nothing is ever inferred from a name, a city, a language or anything else. `disclosed_religion()` collapses \"prefer not to say\" and \"never answered\" into the same null before the value leaves the database, so no client receives the refusal and none can render it. The discovery filter is free, offers only disclosed values, and matches on the disclosed value -- so asking for \"prefer not to say\" cannot be used to list the members who declined. Proved by `npm run religion:probe`."],
    ["Onboarding", "Twelve screens on mobile, seven routes on the web, asking the same questions. Photo is optional on both; a profile without one is complete.", "Both clients now write the same fields — see the parity table in section C."],
    ["Discovery", "A considered few rather than an endless feed. Filters are free-tier.", "Empty, loading and error states exist on both clients."],
    ["Expressing interest / connection", "Interest is one-way until reciprocated; a connection opens messaging.", "**Who has expressed interest is not purchasable at any tier, and this row said the opposite until 2026-10-03.** `interests_received()` was dropped and `canSeeInteresters` deleted on 2026-09-20: a member is told how many people have expressed interest and is never told who, because a promise of privacy premium can buy its way past is not a promise. There is no function that returns the identities."],
    ["Messaging", "Only between connected members.", "No moderation, no reporting inside a thread. An unread conversation is marked by `mark_conversation_read`, written per person per connection, and never disclosed to the other party -- there are no read receipts."],
    ["Noticing something happened", "The navigation carries two counts: connections made since the member last opened their Connections list, and conversations containing something they have not read. Both are derived at read time by `activity_summary()` from the rows themselves; there is no stored counter to drift. Seen-ness is a watermark on the member's own profile row and a per-connection read marker -- both in the database, so the answer survives sign-out and is the same on a second device.", "Conversations, never messages: eight messages from one person is a 1. The sender never counts their own. A blocked or deleted member's conversation stops counting because the whole thing is built on `my_conversations()`, which already drops it. Nothing is pushed or texted and there is no notification feed. There is one email -- a daily activity digest, **opt-in, default off, and asked rather than assumed**: it names nobody, carries no photograph and never quotes anything anybody wrote. Until 2026-12-07 the question was asked on the website only, which is why 88 of 103 onboarded members had given no answer and the digest had sent one email in five days; the app now asks it too, in the same three states, writing the same column through the same definer function."],
    ["Premium purchase", "Server creates and prices the order — the client sends a plan code and nothing about money. Then the two clients diverge, which this row used to flatten into one path: the **web** runs Razorpay inline on the membership screen, because it already holds the session and never needs to leave the page, and has never used `/checkout`; the **Android app** opens the website's `/checkout` in the system browser and is handed back to `eraya://payment`. Either way the signature is verified server-side against the key secret, or Razorpay's own record of the order is believed instead, and `settle_payment` is idempotent.", "Verified end to end in test mode. The Android path is the Play policy blocker — see section B."],
    ["Premium expiry", "Premium is **meant** to be a date rather than a boolean, and in `my_membership_for()` it is: active only while `current_period_end > now()`. Three other readers decide premium from `status` alone, and since nothing ever writes `expired`, they never stop granting it — see section B. So the journey as designed is correct and the journey as implemented does not end.", "No renewal reminder exists either, which matters more once expiry works: a prepaid term that lapses silently is the one place this product has no copy for."],
    ["Blocking", "Blocks are enforced in the database, not the UI.", "No notification to either party."],
    ["Reporting", "A member chooses exactly one of **nine** reasons — child sexual abuse or exploitation, harassment, inappropriate content, fake profile, scam, spam, threats, under 18, something else — and may add details, which are required only for \"something else\" because that category says nothing by itself. `csae` is deliberately first: it is the worst thing on the list, and before it existed the published /child-safety page had to tell people to pick \"Under 18\" or \"Threats or safety concern\" instead, which asked a frightened person to translate. Choosing it or \"Under 18\" shows the one piece of guidance in this flow that changes what somebody does next — contact the police first, and describe suspected material rather than attaching it. `report_and_block_member` writes the report and the block in one transaction, so a report can never be filed without the block that goes with it. The row lands in a queue at /admin/reports that a founder reads, with child safety reports above everything else waiting.", "Both clients offer the same list in the same order from `packages/i18n`, translated into all six languages. The reason is stored as an enum value and the words separately, so reports can be counted and triaged. A moderator can dismiss a report or suspend the member. Suspension is reversible and removes them from discovery, interest and messaging. **No reply, no timescale and no outcome is promised** — the copy says reports are read by hand and that the block does not wait for that, which it does not. The report now survives either account being deleted, in `member_reports_archive`, and a fourth view on the queue reads it; opening that view is itself recorded. Proved against production by `npm run moderation:probe` (69/69) on 2026-11-01."],
    ["Account deletion", "Two paths. The app calls `delete_my_account()`, which takes the id from the session and deletes the auth user so everything else cascades. The web server action holds the service role and calls the admin API directly. Either way the caller must clear the `profile-photos` bucket through the Storage API first, because SQL cannot: Supabase refuses `delete from storage.objects` whatever role attempts it (42501), so no trigger, cascade or constraint can reach the files. Audit rows keep history with a null actor.", "**The web path failed in production until 2026-09-22** — the Worker held no service-role key, so the action threw before deleting anything and the account survived. The key is now set and the cause is gone, but no account has been deleted through the web since (section B). The app path works. Storage is the clients' responsibility by necessity, which means any other route to deletion — the Supabase dashboard, the admin API, `npm run demo:remove` — deletes the account and leaves the photographs in the bucket."],
  ],

  observations: [
    ["security", "**The local-stack suites are the only checks here that exercise Row Level Security against real rows, and this document could not see five of the seven.** They are named nowhere in the generator, so the checks table shows five green static checks and seven live probes it declines to run, which reads as thinner evidence than exists. They cannot be run by the generator -- they need Docker and a disposable local Supabase stack, several of them write accounts, photograph bytes, interests and connections, and one of them flips an `ops_config` switch -- so the figures are hand-maintained here instead. All seven were run on **2026-12-06** against a stack rebuilt to production\'s ledger plus this branch\'s two migrations (79 applied, default privileges granted BEFORE the migrations so the suite can actually fail): `eligibility:local` **118/118** with **13/13** mutations caught, `blocks:local` **66/66**, `privacy:local` **113/113**, `demonstration:local` **75/75**, `reach:local` **58/58**, `moderation:local` **116/116**, `containment:local` **60/60**. The first four of those are the regression evidence that matters for this branch, because `20261206100200` **re-declares the `storage.objects` SELECT policy** -- the one object that blocking, photograph privacy, account-kind isolation and moderation all share -- and a re-declared policy is a policy that can lose a clause. ❗ A green suite is not an enforced rule: each figure above is worth exactly as much as its mutation check, and only `eligibility:local` and `reach:local` have one. Update these numbers when they are re-run, and do not carry them forward unmeasured",
      "scripts/eligibility-local-probe.mjs, scripts/eligibility-mutation-check.mjs, docs/18-local-validation.md"],

    ["security", "**`npm run security:invariants` was asserting things about a photograph policy production replaced two migrations ago, and passing.** Its `policy()` reader matched a bounded 900-character window up to the first semicolon, so a policy longer than that matched NOTHING -- the lazy quantifier never reached the terminator -- and the loop silently kept the last SHORTER policy it had seen. Asking for the `storage.objects` SELECT policy returned the one from `20261126120100_photograph_block_enforcement.sql`, which `20261127100100_content_moderation.sql` dropped and replaced. The delete and update policies stayed correct only because they are short. Found while adding assertions about the new visibility term: three of them failed against a policy that no longer exists. Replaced with a scanner that stops at the first semicolon outside every parenthesis, quoted string and comment, with no length limit. This is precisely the failure the file's own header warns about -- \"a check passing here means the structure is right\" -- except the structure being read was the wrong structure",
      "scripts/security-invariants.mjs"],
    ["security", "**The same file could not see a column added to `member_card` by `alter type`, so every \"the card carries no email\" invariant was defeatable.** `typeColumns()` read `create type ... as (...)` alone, and a composite type in this schema grows by `alter type ... add attribute` -- `religion` arrived that way in September, `photos_restricted` now. The absence checks were the half that looked safest and was least true: adding `email` with `alter type` would have left this file reporting that the card carries no email while it carried one. Added attributes are now folded in and dropped ones removed, in the order production applied them; the reader's output was checked against the live `pg_attribute` catalogue and matches all sixteen columns",
      "scripts/security-invariants.mjs"],
    ["technical debt", "**`npm run digest:invariants` asserted that the suppression migration is the newest migration, which no future migration could survive.** It failed on `20261204100100_photograph_visibility.sql`, a file touching nothing in its subject. The real dependency -- the suppression list extends the activity digest, so it must sort after it -- is a fact about those two files and stays true however many land later. Changed to assert that instead. Nothing about the notification implementation was touched",
      "scripts/digest-invariants.mjs"],
    ["technical debt", "**A probe that crashes gets graded as a probe that passed, unless the harness refuses to grade it.** The photograph-privacy probe computed `.some(...)` on Storage's batch-sign answer, whose shape is an array on success and an object on refusal -- so the first mutation that made the policy raise killed the probe mid-run with `.some is not a function`. The mutation harness correctly concluded nothing, because it insists on seeing the probe's own summary line first; without that insistence it would have reported \"stayed green with the rule removed\" on a crash. A probe has to survive a broken database in order to report on one",
      "scripts/photo-privacy-local-probe.mjs, scripts/photo-privacy-mutation-check.mjs"],
    ["growth", "**Registrations tripled over 22-24 November and the cohort is organic.** 35 accounts were created between 22 Nov 00:00 IST and 25 Nov 01:00 IST -- 10, 15, 9 and 1 by day -- against 17 non-seed signups for the whole of 26 Sep to 8 Nov, whose best day was 7. 30 built a profile; 5 are abandoned email attempts that never signed in. The evidence that they are real people rather than a farm: 20 of 35 are Google OAuth with `email_verified = true`, an avatar and a plausible full name; 26 distinct Indian mobile numbers with no duplicates and no sequential runs; 18 cities across 12 states with no cluster; signup-to-profile times from 2m 11s to 2d 8h; six `invalid_code` failures and visible retries with different addresses, which scripts do not produce; 231 interests sent with a 0-29 spread, and sessions still refreshing on 25 Nov. All are 18+, the youngest born 2006-12-21. Zero reports, zero blocks, zero suspensions. The interest pattern is the strongest tell: most new men sent 10-14 and several women received *exactly* 14, one from each -- a real person exhausting a small catalogue. **What no amount of this data can say is where they came from.** Nothing in the schema records a referrer, a campaign or an install source, so a 3x step change in arrival rate is unattributable. That is the gap worth closing before the next one, because the benign reading was confirmed by the founder here and will not always be available", "supabase/migrations/20260905110100_auth_events.sql"],
    ["blind spot", "**`auth.sessions.ip` is the Cloudflare Worker for every web OAuth and magic-link signup, not the member.** 21 of 29 sessions in the 22-25 November window share `2a06:98c0:3600::103` with a **null `user_agent`**, which reads as 21 accounts from one device and is nothing of the kind: the address is in Cloudflare's `2a06:98c0::/29` and eraya.app is a Worker. The mechanism is this repository's own -- `/auth/callback` and `/auth/confirm` both call `exchangeCodeForSession` server-side, so GoTrue sees the Worker and never the browser. The eight sessions carrying a real address and agent are the ones that never touch a route handler: two Android-app sessions on `okhttp/4.9.2` and six client-side OTP-code entries from Indian mobile IPs. Two consequences, and the second is the one that matters. A shared IP is not a fraud signal here and must never be read as one. And **IP-based abuse detection and geographic sanity-checking are blind on the majority of traffic** -- nothing forwards `cf-connecting-ip` or `x-forwarded-for` to Supabase, and `auth.audit_log_entries` is empty project-wide, so there is no GoTrue-level trail either and `auth_events` is the only log there is. Benign this time. Not a thing to discover during an actual attack", "apps/web/src/app/(auth)/auth/callback/route.ts, apps/web/src/app/(auth)/auth/confirm/route.ts"],
    ["shipped", "**Guides: seven published articles, and the batch is finished.** The section shipped on 2026-09-27 with an empty registry on purpose -- routes, metadata, structured data, breadcrumbs, sitemap integration and the index page all built and exercised, and not one word of article prose invented to demonstrate them. Three approved articles followed the same day and four more on 2026-09-28, all transcribed from copy handed over rather than generated: `/guides/dating-after-divorce-india`, `/guides/how-to-start-dating-after-divorce`, `/guides/when-to-date-after-divorce`, `/guides/dating-after-divorce-with-kids`, `/guides/dating-after-separation-india`, `/guides/online-dating-safety-after-divorce` and `/guides/dating-apps-vs-matrimony-after-divorce`. Every guide links to every other. Three of the seven use `seoTitle`, and Article #2 uses it in the opposite direction to Articles #5, #6 and #7: its approved SEO title carries a subtitle its breadcrumb does not, while theirs are the shorter of their two approved strings. Article #6 was the first to sit in the `safety` category and the first to use the `safety` CTA -- both had existed unused since the section shipped -- and it carries the only `list` blocks in the set, produced by a rule worth a reviewer's attention because it is not aesthetic: a run of lines becomes a list when the author has already punctuated it as one, and stays paragraphs when the lines are sentences merely set apart. No transcription was typed: each was mechanical and checked by rendering the emitted blocks back to source text and comparing to the approved copy byte for byte. **The thing to look at in this row is the empty plan.** Seven slugs were planned and seven are published, so nothing is waiting to be written, and no replacement slug was invented to keep the list non-empty. Nothing needed one: the draft gate is proved by fixtures in `select.test.ts` that never go near `registry.ts`, and the probe proves an unknown slug 404s using a slug nobody will ever write. Both claims survive an empty plan, so neither was touched, and `npm test` still passes 11/11 with no assertion modified -- which is the difference between a test that validates an invariant and one that validates a fixture of the world. **Everything in this row above this sentence is derived from the repository; everything after it was observed on the live site and is true as of 2026-09-28, not as of whenever this package was generated.** All seven URLs answer HTTP 200 with exactly one `robots` directive reading `index, follow`, a canonical matching the URL, the approved SEO title and meta description byte-identical, `Article` and `BreadcrumbList` JSON-LD parsing with `author` and `publisher` both resolving by `@id` to the on-page `Organization` named Eraya, a visible breadcrumb carrying `aria-current`, and all seven present in `sitemap.xml`. Article #7 was checked against its approved copy on the day it went live -- canonical exactly `https://eraya.app/guides/dating-apps-vs-matrimony-after-divorce`, the approved SEO title byte-identical in `og:title` and `twitter:title` (curly apostrophe included), the approved `h1` byte-identical in the heading and the JSON-LD `headline`, `datePublished` of 2026-09-28, a three-level breadcrumb, listed on `/guides`, in the sitemap, permitted by robots.txt, and carrying all seven approved internal links. Thirty-five live assertions on the article, all passing. Eight more asked the harder question: `/guides` lists exactly seven guides, the sitemap carries exactly seven `/guides/<slug>` URLs, the two sets are identical, and no placeholder is exposed anywhere -- the slug that left the plan unwritten, a truncation of a real slug and a slug nobody ever proposed all answer 404 with a body byte-identical to the control. `npm run seo:probe` has returned a full pass after each article: 304/304, then 353/353, then 402/402, then 451/451, then 500/500, then 549/549, then **598/598** against production.", "apps/web/src/features/guides/content"],
    ["safety", "**A draft guide cannot become a search result, and the gate is one function.** `select.ts` is the only place in the feature that reads `status`; the index page, the article route, the sitemap and the related list all go through it. Published is an equality against the literal string `\"published\"` rather than `!== \"draft\"`, so a status added later -- `review`, `scheduled` -- is private until somebody decides otherwise. A draft answers **404**, identically to a slug nobody has ever written, so the two cannot be told apart by someone guessing: no `noindex` page to index, nothing to confirm the slug is real, and no unapproved prose on the public internet with only a meta tag in front of it. `npm test` runs eleven assertions over that one file, including the future-status guard and that a draft's date cannot leak into the index's `lastModified`. Nothing is unwritten any more, and the gate is the reason that costs nothing. With the plan empty there is no draft in `registry.ts` at all, and the eleven assertions still pass unmodified because they were never about the real articles: they run on fixtures defined in the test file, which is why an empty plan is not a hole in the coverage. On the live site the claim was checked the only way it can honestly be checked -- by comparison rather than by absence. `finding-companionship-after-losing-spouse` (planned, then dropped unwritten), `dating-apps-vs-matrimony` (a truncation of a real slug) and a slug nobody ever proposed all return 404 with a body byte-identical to `/guides/this-guide-does-not-exist`. A dropped slug, a mistyped one and one nobody ever thought of are a single answer, which is exactly what a 404 buys over a `noindex` page. Checked on the live site on 2026-09-28, after Article #7 closed the batch.", "apps/web/src/features/guides/select.ts, select.test.ts"],
    ["launch blocker", "The three legal documents are written and published (section N3), but none has been reviewed by a lawyer and no postal address is disclosed anywhere. Indian consumer and payment rules require an address before live payments, and a home address is not an option — so this is a business decision rather than a code one.", "packages/legal, docs/07-open-questions.md"],
    ["resolved, unverified", "A member could not delete their account from the web in production: the deployed Worker carried no secrets of any kind, so the one server action needing the service role threw and the account survived while the member was told to try again. The secret was set on 2026-09-22 and verified on the live version; deletion has not been re-tested end to end, so treat it as fixed rather than proven. Two things are worth keeping from it. Deletion is the promise with the least room for a caveat and the three legal documents say it works. And it went unnoticed because `deleteAccount` is the only runtime consumer of a server-side secret in the whole app — a missing secret broke exactly one feature and nothing failed alongside it.", "apps/web/src/features/account/actions.ts, apps/web/wrangler.jsonc"],
    ["technical debt", "`scripts/security-probe.mjs` tests account deletion through the `delete_my_account()` RPC only. The web server action deletes by a different route — the admin API under the service role — and is not covered, which is why the probe stayed green while the web path was broken in production. A probe that exercises one of two paths reads as if it exercised both.", "scripts/security-probe.mjs"],
    ["trust", "Web phone verification is proven in production, with hCaptcha in front of MSG91's send. The app cannot verify anybody until it has a DLT-approved SMS template of its own — and for seventeen days it did the other thing instead, on a stale deploy that never called MSG91 and accepted one fixed code, until that was closed on 2026-09-23 (section B). That used to mean somebody signing up on the app reached a step that could not complete and stopped there, which is the fault that made the step optional on 2026-09-22 rather than the other way round: a compulsory step that depends on a third party's approval is an onboarding that the third party can close. It is now a question that can be answered either way on both clients, and the app's inability to send is a refusal the member can walk past instead of a wall. Making the step optional is also what let the stub sit unnoticed for seventeen days: once nobody is forced through a step, nobody finds out that it is lying, and the first person to press it deliberately was the founder testing an Android build on 2026-09-23.", "supabase/functions/phone-otp-* (app)"],
    ["launch blocker", "**A deployment can lag its repository indefinitely and nothing in this project can see it.** The phone OTP functions on production are ten days behind `develop`; the guard written to close a development hole exists only in git, and the hole it closes is open on the live project (section B). Every check this repository runs — types, lints, builds, probes, `npm run security:probe` — reads the working tree, and the working tree is correct. `supabase secrets list` compounded it by answering the question that *seemed* to matter: the MSG91 key is present and current, so the configuration looked complete while the code consuming it was a build from before the guard existed. What actually settled it was `supabase functions list`, whose `updated_at` timestamps dated the running build, checked against `git log` on the file that changed — a thirty-second check nobody had reason to run, because nothing suggests a deployed function and a committed function can disagree. Worth a reviewer's attention as a shape: migrations reach production by an explicit push and are therefore watched, edge functions reach it by a different explicit push and are not, and the two drift independently of each other and of the client deploys. Neither the web nor the app can tell which build answered them. Until there is a deploy step that ships functions with the code, the honest statement about any edge function is that the repository describes intent and the project describes behaviour. The instance was closed on the day it was found, but the shape was not: the two functions are current again and nothing prevents the next ten-day gap, because no check in this repository reads a deployed version. The cheap version of that check is `supabase functions list`, whose `updated_at` and version number could be compared against the commit touching each function's sources — it needs no production data beyond what the CLI already prints, which is the bar the probes are held to.", "supabase/functions/**, scripts/security-probe.mjs"],
    ["launch blocker", "**Eraya holds no DLT registration, and the working web SMS conceal it.** Established 2026-09-23 by reading the live widget: `getWidgetProcess` returns the MOBILE and RETRY processes with an empty `templateId`, so every code the website has delivered went out under *MSG91's* entity rather than Eraya's. That resolves what had looked like a contradiction — a Templates page with nothing on it and a widget that demonstrably texts Indian handsets — and it moves the app's blocker from a dashboard field to operator paperwork: MSG91's OTP API takes a `template_id` registered to the sender's own Principal Entity, and there is none to copy from the widget. The consequence for the plan is worth being blunt about. Phone verification on the app is not a day of work away; it is a Principal Entity registration against a PAN and GST, then a header, then a content template, each with its own approval, and none of it is code. Everything on Eraya's side of it is finished and now provably honest. Two decisions follow, and both are commercial rather than technical: whether to start that registration, or whether the app should stop pretending to have its own path and reach the same widget the web uses — which MSG91 publishes as a browser SDK, and which `apps/mobile/src/features/onboarding/phone.ts` has already argued against on the grounds that a WebView token bridge cannot be authenticated.", "supabase/functions/_shared/msg91.ts, apps/mobile/src/features/onboarding/phone.ts, scripts/phone-limits-probe.mjs"],
    ["security", "**A short secret listed by the Supabase CLI is not a secret.** `supabase secrets list` prints, for every function secret, what is presented as an opaque digest — and it is a plain unsalted SHA-256 of the value, which was confirmed by hashing a known one (`SUPABASE_URL`) and matching it exactly. Anything with a small keyspace is therefore recoverable by anybody who can run that command: `OTP_DEV_CODE` is six digits, so its entire space is a million hashes and falls in under a second. That is a general property rather than an Eraya bug, and it is worth a reviewer's attention because the instinct it defeats is a reasonable one — treating a digest as a safe thing to show. The rule it argues for: a secret whose value is drawn from a small set should not be a secret at all. Where one is unavoidable, it should be long enough that the digest protects it, and it should not outlive the thing it was set for. `OTP_DEV_CODE` was set on 2026-09-06 for a local stack and is still set today.", "supabase/functions/_shared/msg91.ts"],
    ["trust", "The stub is worse than a mock precisely because it was built to be better than one. It was written to replace \"any six digits will do\" with something defensible — a server-held secret, every SQL rule still enforced, every call logged as `provider=stub` so a deployment running on it would be loud — and the reasoning is sound and is still in the file. What it could not survive was ordinary sequence: the secret was set on 2026-09-06 to make a local stack testable, the guard that would have made the secret harmless on a hosted project was written on 2026-09-16, and nothing carried the second fact to the place the first one was already living. The general shape is worth more than the incident. A safety mechanism added after the thing it makes safe is only as good as the deploy that carries it, and a secret set once stays set forever while the code reading it changes underneath — so the durable control is not to ship the bypass at all, or to key it to something the environment cannot be given by accident, rather than to gate it and trust a later release to arrive.", "supabase/functions/_shared/msg91.ts"],
    ["trust", "Making a verification optional is a decision about what is being claimed, not a relaxation of a control. Nothing was weakened to do it: the captcha, the cooldown, the per-user and per-number daily caps, the account-wide ceiling, the attempt limit and the one-verified-number-per-account unique index are all untouched and all still enforced in SQL, and the later-verification entry point is a link to the same screen rather than a second implementation of any of them. What changed is who is asked to pass them and when. The part worth a reviewer's attention is the state: 'skipped' is *not* recorded anywhere, deliberately. It is the absence of `phone_verified_at`, which is also the state of somebody who has not reached the step, and adding a `phone_skipped_at` to tell those apart would create a second source of truth that can disagree with the first and a new thing a client could write about itself. The two facts the product needs — has this member been asked, and has this number been checked — are `onboarding_stage` and `phone_is_verified()`, and neither can be mistaken for the other.", "supabase/migrations/*optional_phone_verification*, apps/web/src/features/auth/flow.ts, apps/mobile/src/features/auth/routing.ts"],
    ["technical debt", "Error taxonomy, not copy. The web describes auth failures by *kind*, and the kinds are coarser than the statuses the phone endpoints answer with — eight distinct outcomes from `begin_phone_otp` arrived as one sentence, three of which the member could have acted on. The message tables holding the right sentences existed and were simply never read; mobile, which reads them, was correct throughout. Worth a reviewer's attention as a shape rather than an incident: any flow whose server speaks a richer vocabulary than the client's error type will lose the difference silently, and nothing fails loudly when it does.", "apps/web/src/features/auth/describeAuthError.ts"],
    ["privacy", "Religion is asked, and three decisions keep that from becoming sorting. It is always declinable, and declining is stored as a choice rather than as an absence -- which is what lets the product tell somebody who said no from somebody who was never asked, and leave the second group alone. It is never inferred: not from a name, which in this country is the same inference used to discriminate, and not from a city or a language either. And the refusal never leaves the database -- `disclosed_religion()` turns it into null at the boundary, because a client that receives \"prefer not to say\" can render it by accident, and a profile reading \"Religion: Prefer not to say\" announces the question and points at the person who declined. What is deliberately absent is the rest of the biodata form: no caste, community, sub-caste, gotra, horoscope or denomination, and no plan for any.", "supabase/migrations/*religion*"],
    ["trust", "A verified phone number belongs to exactly one account, enforced in `begin_phone_otp`, and as of 2026-09-22 the web says so in plain words rather than hiding it behind an outage message. That reverses a deliberate choice: the status was previously masked so the screen could not be used to ask whether a stranger has an account. The enumeration cost is real and now accepted — the caller must be signed in, but the check runs *before* the cooldown and daily caps, so refusals are unlimited and unmetered. If that trade is reconsidered, move the check below the caps rather than restoring the vague wording, which cost the honest member and not the curious one.", "supabase/functions/phone-widget-begin, supabase/migrations/*real_phone_verification*"],
    ["product", "The unread badge counts conversations rather than messages, and that is a product decision rather than an implementation convenience. Eight messages from one person is one person waiting, which is a fact somebody can act on; ten is a number that grows while they are asleep and reads as a debt. The mobile tab had been a dot rather than a number for exactly that reason -- the note arguing for it is still in `_layout.tsx` -- and the number was accepted only once it could be made to count people rather than messages. The colour is the brand terracotta, not red: red is this system's destructive-action and error colour, and a first message from somebody who chose you back should not arrive looking like a warning.", "apps/mobile/app/(tabs)/_layout.tsx, apps/web/src/features/app-shell/NavBadge.tsx"],
    ["technical debt", "The web had never called `mark_conversation_read`. The function has existed since August and the app has always called it; the website simply did not, so a conversation opened on the web stayed unread in the database forever. Nothing surfaced it because nothing on the web rendered unread state -- the bug was invisible precisely until the feature that depended on it was built. Worth a reviewer's attention as a shape rather than an incident: a server-side capability with only one of two clients wired to it has no failing signal, and the second client's absence looks identical to it working.", "apps/web/src/features/members/actions.ts"],
    ["product", "The funnel is instrumented end to end and proved by `npm run analytics:probe`. Events are recorded by the database on the write itself, so the clients cannot drift or double-count and no event can carry anything personal.", "supabase/migrations/*funnel*"],
    ["safety", "Reports are read at /admin/reports, guarded by an allowlist of addresses held in `ops_config` and checked inside every admin function as well as on the page. The queue is manual and unstaffed outside founder hours — trust copy must still not imply a review SLA.", "apps/web/src/features/admin"],
    ["safety", "**Fixed 2026-09-23.** The web now reports the provider's answer back through `phone-widget-sent`, `confirm_phone_otp_send` writes `sent_at` against the caller's own open reservation, and the three limits below are live on both clients for the first time. What is being counted is stated exactly rather than implied: MSG91's widget invoking its success callback in the browser — the provider accepting the message, not a handset receiving it, because nothing in this architecture can see delivery. The paragraph that follows is what was wrong, kept because the shape of it is the lesson. One missing write disabled three of the five limits on the web, and the first version of this entry understated it. `phone-widget-begin` leaves every row `requested` with `sent_at` null — truthfully, because the browser widget sends the message and the server never learns that it did — and only the app's `phone-otp-request` ever calls `record_phone_otp_send`. Three of `begin_phone_otp`'s checks read `sent_at`: the sixty-second cooldown (`max(sent_at)`), the daily spend cap (`sent_at` within a day, 400) and the purchased-capacity ceiling (`sent_at` not null, 5,000). On the web all three read as though nothing had ever been sent, permanently. The cooldown never fires, so the countdown drawn on the code screen is the only thing spacing out resends; more seriously, the two limits that exist to bound money do not function on that client at all, and `scripts/auth-capacity.mjs` reports off the same counters, so it will read 0% used until the allocation is gone. What still held throughout was the per-user and per-number daily cap, which counted `requested_at` — abuse was bounded at five per account per rolling day, not unbounded, which is why this was a hole in the spending guard rather than an open tap. The general shape is worth more than the incident: a limit reading a column that only one of two clients writes has no failing signal, because a cap that never triggers and a cap that is never reached look identical from outside. Proved now by `npm run phone:probe`, which moves time rather than waiting for it and never contacts MSG91.", "supabase/migrations/*truthful_otp_send_accounting*, supabase/functions/phone-widget-sent, scripts/phone-limits-probe.mjs"],
    ["technical debt", "**Fixed 2026-09-23.** A reservation and a send are now two different things: `begin_phone_otp` opens the first and charges nothing for it, and only a provider-confirmed send moves `sent_at` and spends one of the five. A send MSG91 refused is recorded as `send_failed`, costs no allowance and imposes no cooldown; an abandoned reservation is retired the moment a later send supersedes it, which the probe caught before production did — confirming twice used to count two sends for one message, on a stale row, which is an ordinary thing for a browser on a bad connection to cause. Counting sends rather than askings hands a modified client a way to stay quiet about them, so a separate attempt ceiling (`otp_per_user_daily_attempt_cap`, ten) counts reservations and needs nobody's cooperation; it is deliberately looser than the send cap because its job is to bound a liar, not to ration a member whose captcha failed twice. The cap stays on sends and the ceiling stays on attempts precisely so neither has to do the other's job. What follows is what was wrong. The one web limit that worked counted the wrong event, and it was the harshest. `begin_phone_otp` inserts the request row before the browser opens the widget, and nothing ever closes it: a send MSG91 refuses, a captcha abandoned, a tab shut, a widget that throws — each leaves a row that counts against `otp_per_user_daily_cap` for a full twenty-four hours, indistinguishable from a code that arrived. A resend is charged a whole second row rather than incrementing the `resends` column, which is consequently vestigial on this path. Five codes a day is therefore nearer two real attempts, and the member who spends them on Eraya's own failures is locked out for a day by them. Worth separating from the rule itself, which is working as designed: the window is a rolling twenty-four hours on `requested_at`, not a calendar day, so a lockout earned in the morning is still in force the following morning and reads to everyone — including whoever is testing — as a fault rather than a limit. Refusals themselves cost nothing and are not recorded as requests, so retrying could not deepen the hole.", "supabase/migrations/*supersede_open_otp_reservations*, supabase/functions/phone-widget-sent, apps/web/src/features/auth/phone-verification.ts"],
    ["technical debt", "Two faults in one widget, both invisible to every check this repository can run, and both found only by reading the provider's source. MSG91 gates its `captchaVerified` callback on `config.exposedMethods` while everything else in the same file reads `exposeMethods` -- a one-letter difference that silently disables the only event telling a page its challenge has been answered, so both spellings are now passed. And `ensureWidget` guarded on `window.sendOtp`, which does not exist until their Angular application finishes booting: a second caller arriving in that gap concluded initialisation had not happened and did it again, appending a second embedded view into the same container and drawing two hCaptcha boxes stacked on each other. React's development double-invoke made it happen on every load. The general shape is what to keep: a third-party script whose readiness is signalled by a global appearing is a script whose initialisation guard must be a promise, not a poll of that global, and a config key that silently does nothing is indistinguishable from a feature the provider does not have.", "apps/web/src/features/auth/msg91-widget.ts"],
    ["technical debt", "Four diagnoses of one button, and the fault was in none of the places they looked. Resend failed from the day MSG91 went live; three fixes went at the captcha and one at the rate limits before somebody read the provider's own script and found that `retryOtp` refuses a null channel on a Custom widget — and refuses it by *throwing*, rather than through the failure callback it was handed. Two properties combined to hide it, and both are general. A provider method that throws where its siblings call back produces a failure shaped like a crash rather than like a refusal, so it carries none of the provider's wording; and the client turned every such failure into the one sentence an outage produces, so the screen said the same thing whatever had gone wrong. What actually settled it was reading `otp-provider.js` and then asking the live widget what it was configured as — a check that costs nothing, was available on day one, and is now `npm run phone:probe`'s section L, which asserts the client against the dashboard because no typecheck, lint or build can see a disagreement between a repository and somebody's settings page.", "apps/web/src/features/auth/msg91-widget.ts, scripts/phone-limits-probe.mjs"],
    ["technical debt", "A provider's reason for failing is discarded at the point it would be most useful. `sendPhoneCode` wraps the widget call in a catch that throws Eraya's own sentence and keeps nothing — no console line, no event, no reason column — so a structural fault in our own page and an outage at MSG91 reach a member, and a maintainer, as the same sentence. That is right for the member and wrong for everybody else: diagnosing the resend failure needed the database audit trail to prove where it did *not* happen, because the place it did happen says nothing at all. The message shown should stay as it is; what is missing is a record kept beside it. This has now cost more than inconvenience: the first fix for the resend failure was deployed on a diagnosis inferred from which operations worked elsewhere, was wrong in its second half, and could not be falsified until somebody pressed the button in production again. An error a maintainer cannot read is an error that gets guessed at, and the guess costs a release.", "apps/web/src/features/auth/phone-verification.ts"],
    ["launch blocker", "Three deploys in one afternoon tried to fix one resend button, and the third stopped anybody verifying a phone number at all. Each diagnosis was sound about the code and each was checked only against things that can be checked without a browser — types, lints, a build, a probe, the shape of the DOM in the served HTML. None of those can see a captcha that is one viewport too low, and nothing in the repository can: there are no tests, no staging environment, and the one flow in the product that cannot be exercised locally without spending a real SMS is exactly this one. The sequence is not a run of bad luck but the predictable cost of that combination, and it is worth weighing before launch, when the people hitting it will not be the founder. Whatever is done about the tests and the environment, a change to this flow should be opened in a browser before it is merged.", "apps/web/src/features/auth, docs/07-open-questions.md"],
    ["technical debt", "Replacing the mock left its scaffolding standing, and nothing noticed for weeks. When MSG91 went live on the web, three things written for exactly that moment stayed as they were: `maskPhone` in `types.ts`, carrying the comment \"for the 'we sent a code to…' line\", was never called by anything; `resendVerificationCode` existed on the auth provider with no caller and without passing the resend flag it needed; and the code screen kept rendering the mocked-era sentence telling members any six digits would do. Each was individually invisible — unused code does not fail, and copy does not typecheck. The general shape is worth a reviewer's attention more than the instances: a mock swapped out behind an interface leaves no failing signal for the parts of the real implementation nobody wired up, so the switch needs a checklist rather than a green build.", "apps/web/src/features/auth/types.ts, AuthSessionProvider.tsx, screens/OTPScreen.tsx"],
    ["technical debt", "One locale key, two clients, opposite truths. `auth.otp.ledePrefix` says SMS checking is not switched on — false on the web since MSG91 went live, and no longer reached by the app either, which sets `phoneVerificationIsLive` and renders a live sentence instead. The string is shared through `packages/i18n`, so correcting it for the web would have lied to the app and deleting it broke the app's typecheck outright. It is kept for the app and the web now reads its own key. Any copy describing what the product *can currently do*, rather than what it is, needs to be per-client or per-state, because the two clients are not at the same stage and will not be until the template arrives. The sentence that replaced it deserves the same scrutiny: it is hardcoded English inside `confirm-phone.tsx`, so it walks straight past the locale files the app was given on 2026-09-23, and it tells the member a code was sent to their number — which, on the build production is serving, is not true (section B). The key kept for the app is now kept for nothing: the branch that reads it cannot be reached while `phoneVerificationIsLive` is set.", "packages/i18n/src/locales/*, apps/mobile/app/onboarding/confirm-phone.tsx, apps/mobile/src/features/onboarding/phone.ts"],
    ["technical debt", "There is no staging environment. There is one Supabase project, and local development points at it, so `npm run dev` on a laptop is a client of production: the database, the auth users, the storage bucket and the edge functions are the live ones. Nothing here is careless — the rules live in Postgres and refuse before anything is spent, which is why testing a refused phone verification costs no SMS and touches no profile — but it does mean routine local testing appends real rows to `auth_events`, and that the only rehearsal available for a server change is production itself. It also splits a change like the phone fix in two: the client half can be tried locally against the deployed functions, the server half cannot be tried anywhere until it ships.", "apps/web/.env.local, supabase/config.toml"],
    ["technical debt", "**The first diagnosis was wrong, and the way it was wrong is the useful part.** Cold starts on this Worker cost 422–659 ms of CPU against 48–99 ms warm; that is measured, reproducible, and was written up here as the probable cause of the 1102. It is not the cause. Cloudflare's own analytics show the killed invocations burning 12.8–65.6 ms of CPU on a usage model whose ceiling is thirty seconds, while healthy requests on the same Worker spend 700–811 ms untouched — so the resource exhausted was read as memory. **SUPERSEDED 2026-09-24 evening -- it is CPU, and the plan is why.** `wrangler tail` reports these invocations as `outcome: exceededCpu` with the exception `Worker exceeded CPU time limit.`, and the kills sit at exactly 10.00 ms. A CPU kill sits *at* the ceiling, and 10 ms is the Workers **free plan** budget -- the plan `wrangler.jsonc` records choosing. The 30 seconds reasoned from below is the *paid* Standard limit, and GraphQL analytics has no `outcome` dimension, which is why it reported `exceededResources` and the memory reading survived a whole day. Startup is not implicated either: the deploy prints `Worker Startup Time: 18-25 ms`. This retro-explains everything -- the locale bundle and the 12-to-1 Supabase client change both cut *per-request* CPU and both helped; removing `@vercel/og` cut *startup* work and changed nothing. A fourth fix (skipping `getUser()` when no `sb-` cookie is present) cut median CPU 34 ms to 23 ms and p90 56 ms to 31 ms, and the signed-in walk now draws 4 `exceededResources` against 87 successes rather than 14. It is not zero and will not reach zero: a dynamic Next.js render costs ~23 ms median against a 10 ms budget, so the remaining options are the paid plan, making public routes static, or leaving Workers. The reasoning preserved below is kept deliberately -- a worked example of a plausible number being adopted as a cause.  What produced the error was a plausible number found while looking for a cause, in a system where the real limit is invisible: Cloudflare kills the invocation, so there is no exception, no stack and no log of Eraya's own, and the only instrument that distinguishes the two ceilings is an API the deploy credentials cannot read. The general shape, worth more than the incident: when a system reports only *that* it failed, the first measurement that looks bad enough will be adopted as the explanation, and nothing in the investigation will contradict it. What settled this was not a better measurement but a falsifiable one — a number the hypothesis could not survive.", "apps/web/wrangler.jsonc"],
    ["launch blocker", "**SUPERSEDED 2026-09-24 evening -- it is CPU, and the plan is why.** `wrangler tail` reports these invocations as `outcome: exceededCpu` with the exception `Worker exceeded CPU time limit.`, and the kills sit at exactly 10.00 ms. A CPU kill sits *at* the ceiling, and 10 ms is the Workers **free plan** budget -- the plan `wrangler.jsonc` records choosing. The 30 seconds reasoned from below is the *paid* Standard limit, and GraphQL analytics has no `outcome` dimension, which is why it reported `exceededResources` and the memory reading survived a whole day. Startup is not implicated either: the deploy prints `Worker Startup Time: 18-25 ms`. This retro-explains everything -- the locale bundle and the 12-to-1 Supabase client change both cut *per-request* CPU and both helped; removing `@vercel/og` cut *startup* work and changed nothing. A fourth fix (skipping `getUser()` when no `sb-` cookie is present) cut median CPU 34 ms to 23 ms and p90 56 ms to 31 ms, and the signed-in walk now draws 4 `exceededResources` against 87 successes rather than 14. It is not zero and will not reach zero: a dynamic Next.js render costs ~23 ms median against a 10 ms budget, so the remaining options are the paid plan, making public routes static, or leaving Workers. The reasoning preserved below is kept deliberately -- a worked example of a plausible number being adopted as a cause. The entry as originally written said: an isolate serving the website exceeded its 128 MB memory ceiling, which is what produced Error 1102 for a member on 2026-09-23. A Worker isolate is not one request's worth of memory: it is a long-lived sandbox serving many requests at once out of a single 128 MB allowance, so what any module holds resident is held on behalf of all of them. Two occurrences in twenty-four hours, and the second is the one that shows the shape — 174 requests at Milan killed in a burst, each having spent ten milliseconds of CPU, which is what it looks like when an isolate is already over the line and every request handed to it dies on arrival rather than one request being expensive. The five that hit a member on 2026-09-23 were the same thing at Paris, and it reached them as a page branded Cloudflare rather than Eraya. Three things follow for a reviewer. It is not attributable to the feature that exposed it: `/login` renders a form for somebody with no session and is as costly to boot as anything else, so finishing onboarding was only the way to arrive at a route an isolate had not served yet. It gets worse rather than better as the product grows, because every route added enlarges what an isolate holds, and nothing in this repository reports that number — types, lints, builds and probes all pass on a Worker that cannot serve a request. And the failure is invisible from the inside: Cloudflare kills the invocation, so there is no exception to catch, no error boundary to render and no row in `auth_events`. The only trace is in Cloudflare's own telemetry; the account's deploy credentials cannot read Workers Logs at all, and the aggregate API that answered it reports a single word, `exceededResources`, for both ceilings. The largest contributor this repository controls — a megabyte of locale dictionaries held resident — has been removed and measured, and is described in the next entry. That is the largest contributor Eraya owns, not the largest contributor: Next's server runtime and React are the bulk of the 128 MB. **Production has now answered, and the answer is no.** With the fix live as version `37501775`, a sequential walk of the signed-in routes at about one request a second produced 14 `exceededResources` at Marseille on 2026-09-24, at 10.0 ms of CPU against 279 ms healthy. The same walk paced three seconds apart passed 9/9. The fix removed a megabyte an isolate was holding and it moved the threshold rather than the ceiling, which is what a reviewer should take from it: this remains open, it is provoked by sustained traffic to signed-in routes rather than by any one page, and the next levers are `/home` reading the session four times per render and the Next runtime itself.", "apps/web/wrangler.jsonc, apps/web/open-next.config.ts"],
    ["technical debt", "**Six languages are parsed to render one.** `packages/i18n/src/index.ts` imports all six dictionaries at module scope, and they compile into a single 507 KB chunk that appears in the server chunks and again in the browser bundle. Every cold isolate therefore evaluates Hindi, Bengali, Marathi, Telugu and Tamil in order to serve an English page, and every visitor downloads all six to read one. The structure is what makes this invisible rather than obvious: a static import of a typed object is exactly what makes the translator synchronous, total and compiler-checked, which are the properties that stopped keys going missing in the first place — so the cost arrived as a consequence of a good decision rather than a careless one. **Changed on 2026-09-23, measured on both sides, and deployed on 2026-09-24 at 06:19:32Z.** The main entry point now holds English alone; the other five are reached through `loadTranslations`, which a bundler splits into a chunk apiece, or through a new `@eraya/i18n/all` for the app, which still wants every language resident and must never await one. The dictionaries the server bundle holds without being asked fall from **1,014 KB to 85 KB** — the two 507 KB chunks become 43 KB and 42 KB, and the five languages become ten on-demand chunks of 86–112 KB, read only when somebody is reading that language. Seven files, none of them in onboarding or the OTP paths, and the app's behaviour is unchanged by design: a phone still downloads all six and still switches without waiting. Verified in `workerd` rather than argued: with each of the six set as the saved preference, the page returns with the right `lang` attribute and twenty-three to thirty-three thousand characters of the right script. What could not be verified locally is the thing that matters — `workerd` does not model isolate memory pressure, and cold-start wall times were 0.37–0.70 s on both builds, which is noise on a laptop. Worth stating as a shape: a workspace package shared by a browser bundle, a Worker and a React Native app is evaluated under three sets of constraints, and the only one with a hard ceiling is the one nothing in the repository measures. The static import that caused this is also what makes the translator synchronous, total and compiler-checked, which is why it survived review for weeks and why the fix keeps those properties on the two clients that can afford them.", "packages/i18n/src/index.ts, packages/i18n/src/all.ts, apps/web/src/features/i18n/server.ts"],
    ["technical debt", "The signed-in home reads the session four times to render once — `loadAuthSession` in the layout, again in the page, and `getUser()` again inside both `getConnections` and `getProfileCompleteness` — on top of the middleware's own call. Each is a round trip to Supabase that validates the same token and returns the same user, and they are the bulk of the 2.4–3.9 second wall times measured against production on 2026-09-23. None of it is wrong in isolation, which is how it accumulated: every one of those functions is correct to establish who is asking rather than to trust a caller. React's `cache()` is the fix and is the smallest one available, deduplicating the read for the lifetime of a request without changing a signature or a guarantee.", "apps/web/src/features/auth/load-session.ts, apps/web/src/features/members/data.ts"],
    ["technical debt", "There is no test suite in any workspace. Every check is a type check, a linter or a probe script.", "package.json"],
    ["launch blocker", "**The paywall is reachable on both clients right now, with no feature flag, no beta gate and no kill switch, and the only thing standing between it and real charges is which Razorpay key is configured.** That is a defensible position while the key is a test one and the account is still under review. It stops being defensible the moment the live key is set, because three defects ride along with it: a term that never expires (section B), two of three advertised benefits that do not exist (section B), and a refund that returns the money while Premium stays. None of the three is a design flaw in the payment system — that part is genuinely well built, and the inspection of 2026-10-03 found the server picking every price, no client write policy on `payments` or `subscriptions` for anyone including the owner, two different secrets verified over the right bytes with a constant-time comparator, and settlement idempotent by row lock and event claim. The defects are all in the *reading* of what was bought, which is the half no payment provider can test for you.",
      "supabase/migrations/20260906100100_payments.sql, apps/web/src/features/membership/entitlements.ts"],
    ["launch blocker", "**Android cannot be submitted to Play while Premium is sold the way it is sold.** The app opens the website's `/checkout` in a system browser; Play's Payments policy requires Play Billing for a digital good consumed in the app. Nothing of Play Billing exists yet (section B), so this is net-new work rather than a configuration change — a billing library and a new native build, an Android branch in the one purchase module, server-side purchase-token verification against the Android Publisher API, acknowledgement within Play's three-day window or the purchase auto-refunds, restore-purchases, and a Pub/Sub endpoint for voided purchases. The decision that shapes all of it is **one-time products, not subscriptions**: Play subscriptions auto-renew, and this product is deliberately prepaid, non-renewing and stacking, so one-time products map onto the existing model exactly and subscriptions would force back a renewal model the product has already rejected.",
      "apps/mobile/src/features/membership/payments.ts, docs/10-payments.md"],
    ["trust", "**Selling two things that do not exist is the same class of mistake as a trust mark the system has not earned, and it is the one the trust rules did not cover.** The rule written down in `CLAUDE.md` is never to show a badge for something Eraya has not checked, and it has been honoured carefully — phone verification stayed unmarked for as long as it was mocked, and came back narrower than it left. Incognito and priority visibility are the same shape pointed the other way: not a claim about a member, a claim about the product, taken on by somebody paying money for it. Nobody is misled about another person, which is why it reads as smaller, and somebody is still paying ₹299 for three things and receiving one. The honest fix is cheap in either direction — implement them, or delete the two rows and the two hardcoded strings — and it should be made before a live key, not after.",
      "CLAUDE.md, supabase/migrations/20260826100600_seed_membership.sql"],
    ["security", "**An exemption that is only a sentence is a regression waiting for a routine deploy.** `payments-webhook` is correctly exposed without a JWT — Razorpay has no session and its signature is the real authentication, verified over the raw bytes before the body is parsed — but nothing in the repository records that. There is no `[functions.*]` section in `supabase/config.toml` at all, so the flag survives on memory and a redeploy without it silently kills the one settlement path that does not depend on the member still holding a phone. Worth noting what the exemption is *not*: the other two payment functions take the member's token and need it, and the webhook's rejection response is deliberately terse so it cannot help anybody produce a better forgery. The hole is the deploy, not the design.",
      "supabase/config.toml, supabase/functions/payments-webhook/index.ts"],
    ["technical debt", "**Nothing in this system can take a term away, for any reason.** Not a refund, not a chargeback, not a mistake, not an account that turns out to be fraudulent. `settle_payment` only ever extends, and that asymmetry was invisible while the only direction money moved was in. Two things now need it at once — a Razorpay refund policy and Play's `VOIDED_PURCHASE` — so it is worth building once as a revocation path rather than twice as special cases. Related: `settle_payment`'s row lookup matches on `provider_order_id` without filtering on `provider`, while the unique index it relies on is `(provider, provider_order_id)`. Inert with one provider, wrong with two, and therefore a thing to fix *before* Play writes to that column rather than after.",
      "supabase/migrations/20260906100100_payments.sql"],
    ["product", "**The ₹199 rule is the one piece of the model that Play genuinely breaks.** Today the server decides the price by asking whether this member has ever had a paid payment carrying `intro_offer_applied` — a fact about payments rather than a flag, which is why reinstalling, clearing storage or signing in elsewhere cannot restore it. On Play the store owns the price, so the sequence inverts: the server must tell the client which product id it is *allowed* to buy, and verification must then assert that the product actually purchased is that one, or a client buys the ₹199 SKU and claims the annual term. That needs two monthly SKUs and the intro flag derived from the product id. The cheaper alternative is worth weighing on its merits rather than as a retreat: offer one monthly SKU at ₹299 on Android and leave the introductory month to the web, which keeps the existing rule untouched and removes the cross-store eligibility question entirely.",
      "supabase/migrations/20260906100100_payments.sql, apps/mobile/src/features/membership/payments.ts"],
    ["technical debt", "**A probe can be green for a month because it asserts the path that was already right.** `npm run payments:probe` is a good probe: it creates a throwaway account, proves the server picks the price, proves ₹199 happens once, proves a second purchase stacks rather than replaces, proves a duplicate settlement grants nothing, and proves a member can neither price nor settle nor amend their own payment. It also winds a term into the past and asserts that it expires — through `my_membership`, the single reader that checks the date. Three readers that do not were never asked. The lesson generalises past payments: a probe written alongside a correct implementation tends to assert the implementation rather than the requirement, and the gap only shows when a second caller appears.",
      "scripts/payments-probe.mjs"],
    ["product", "International cards are refused. NRIs are a plausible part of this audience and currently cannot pay at all.", "Razorpay account setting"],
    ["UX", "Mobile copy is inline in screens; the web keeps all copy in content.ts. Revising wording on mobile means touching layout files.", "apps/mobile/app/**"],

    ["shipped", "**One Android source, two artifacts, and until now the build could not tell which one it was.** `features/updates` shows a card offering a newer APK from eraya.app. For the direct download that card is the only mechanism that exists -- nothing updates a sideloaded install, so without it a member stays on whatever they installed for ever. For a build distributed on Google Play the same card is a policy breach: Device and Network Abuse forbids an app on Play from updating or replacing itself through anything but Play. The distinction cannot be drawn from `Platform.OS`, because both artifacts report `android`, and the one it would get wrong is the public download -- the population with no other way of learning a release exists. So the channel is now a build-time constant: `EXPO_PUBLIC_DISTRIBUTION` -> `src/lib/distribution.ts` -> `shouldNotify`, declared per profile in `eas.json`, with absent meaning `direct` so that forgetting it is the catchable mistake rather than the silent one. Verified in the emitted bundle and not in the source -- `t(\"play\")` with the variable set, `t(void 0)` without, and the variable name gone from both. ❗ Worth knowing before anyone repeats that check: **Metro's transform cache does not key on `EXPO_PUBLIC_*` values**, so a second `expo export` with the variable changed silently reuses the first bundle and reports the channel you set last. `--clear` is not optional. EAS builds start cold and cannot hit it.",
      "apps/mobile/src/lib/distribution.ts, apps/mobile/src/features/updates/version.ts, apps/mobile/eas.json, apps/mobile/src/features/updates/version.test.ts"],

    ["shipped", "**The Android app is offered to the public from eraya.app, and Google Play's closed-testing period runs beside it rather than ahead of it.** The surface already existed and was addressed to testers -- an \"Android beta\" eyebrow, a `/beta` page, copy telling people the thing they were installing was unfinished. What changed is the framing and, more usefully, the shape. `features/marketing/android-app.ts` now separates *which release the bytes come from* (`release`) from *where the website's button points* (`androidCta`), because they are not the same decision: the `/downloads/*` addresses were promised to people and are in bios and messages nobody gets to go back and edit, so they keep answering after the button has moved to Play. Switching to the store is replacing one object with `{ kind: \"play\", href, version: null }`; every surface already branches on `kind`, so the install steps, the version line and the help link disappear on their own. No Play URL is written down, not even a guessed one -- a store link that 404s is worse than a direct download that works. Four surfaces offer it: the header, the hero, the homepage card and `/download` (with `/beta` 308ing there, kept out of the sitemap because a redirect is not a page to index).",
      "apps/web/src/features/marketing/android-app.ts, apps/web/src/app/download/page.tsx, apps/web/src/app/downloads/[file]/route.ts, docs/09-mobile.md"],

    ["product", "**Nothing was added to keep a directly installed build from offering a broken Play checkout, because on this branch there is nothing to break.** The app has no `expo-iap` and no `play-billing.ts`; Premium is bought through Razorpay in the system browser, and being installed from a website changes nothing about that -- no Play policy applies to a build Play is not distributing. That is worth stating because the obvious assumption is that something was switched off and will need switching back on. Nothing was. The Play Billing client exists on an unmerged, parked branch, and when it lands Android stops selling in-app until the five products exist -- an honest disabled state rather than a dead button, and a payments decision rather than a distribution one. Which is also why no APK was rebuilt for this: the published build is already signed with the preserved identity and a rebuild changes what members can buy.",
      "apps/mobile/src/features/membership/payments.ts, docs/09-mobile.md"],

    ["trust", "**The public platform line states where the app runs and promises nothing about when that changes.** It reads \"The app is currently available on Android. You can also use Eraya in your web browser\", in all six languages. The rule behind it is the point: **no release timeline in this sentence, in any language** -- not \"coming soon\", not \"we are working on iOS\", and not a softer synonym. It is recorded beside the string and in `09-mobile.md` because an earlier draft of this same sentence did promise iOS, and it got there by being made clearer rather than by carelessness, which is how most unearned claims arrive. There is no StoreKit work, no iOS in-app purchase path, Apple generally requires its own billing for digital goods, and iOS is recorded as undecided in `07-open-questions.md`. A date the product has not committed to is the same class of claim as a trust mark the system has not checked.",
      "packages/i18n/src/locales/*.ts (marketing.androidApp.platformNote), docs/09-mobile.md"],

    ["technical debt", "**The desktop header overflows in Tamil and Telugu, it did so before this work, and nothing in this repository can see it.** Measured at a 1,280 viewport while fitting a download control into the row: Tamil needed 1,623 px and Telugu 1,242 against a 1,152 px content measure *before* anything was added. English, Hindi, Marathi and Bengali fit. The cause is five nav labels in scripts that set wider than Latin. `npm run i18n:check` compares keys and `npm run locale:probe` reads rendered strings, so neither can see a row that does not fit -- only a browser at a real width can. The header was given its own wider measure so the labelled \"Download for Android\" control fits alongside the nav in English, Hindi, Bengali and Marathi; Tamil and Telugu still overflow, by more than before, and fixing that means restructuring the navigation rather than nudging a gap. Deliberately out of scope for the direct-distribution release.",
      "apps/web/src/features/marketing/layout/SiteHeader.tsx, apps/web/src/shared/ui/Container.tsx"],

    ["technical debt", "**A primary call to action was being flex-shrunk into three lines and no check could see it.** Adding anything to the header made \"Begin your journey\" wrap to 88 px tall, because the right-hand cluster carried no `shrink-0` and the CTA no `whitespace-nowrap` -- flex was shrinking the cluster to fit the nav beside it. Types, lint and the production build all passed throughout, as they would have for as long as the condition existed. The same lesson the auth screens taught: layout faults are invisible to every check this repository runs, and the only instrument is a browser at a real width.",
      "apps/web/src/features/marketing/layout/SiteHeader.tsx"],

    ["technical debt", "**A security check that cannot fail the way it reads.** `security-probe.mjs` asserts that \"a member cannot delete another member's photo files\" by attempting the delete as the wrong member and then requiring that files remain — `stillThere.length > 0 || theft.status >= 400`. Supabase Storage answers a refused bulk delete with **200 and an empty list** rather than an error, and the member it targets has no files under that prefix, so the check fails on `status 200, 0 of meera's file(s) left` — and it would fail identically if the theft had **succeeded**. It is one of the nine by-design failures, which is where it does the most harm: a line that cannot distinguish \"blocked\" from \"stole everything\" is sitting inside a count everybody has learned to read past. The fix is a before-count, so the assertion is about a change rather than about a number. Pre-existing and untouched by the child safety work, which added two passing checks to the same file.",
      "scripts/security-probe.mjs"],

    ["shipped", "**Two probe defects in one week, both of the same shape: a thing reporting success it had not earned.** `moderation-probe.mjs` now writes to `member_reports_archive` by way of deleting its own fixtures, so its teardown had to sweep what it archived. The first attempt swept **before** the account-deletion loop — and those deletions are precisely what fire `profiles_archive_reports` and write the rows, so the sweep cleaned a table that was about to be repopulated and every run would still have left \"Probe fixture\" reports in the one table a moderator reads to find out what happened to somebody who left. The comment above it read \"before the accounts go\", naming the bug as if it were the design. Separately, the admin screen's Preserved view returned `[]` on a failed read and rendered it as \"No account with a report against it has been deleted\" — a confident statement of fact, most likely during the window between a web deploy and its migration. Both are fixed, and the lesson was turned into assertions rather than comments: the probe now proves **its own cleanup** (`the probe left no fixture reports in the archive`) and that **the borrowed moderator allowlist went back exactly as it was found** — because restoring in a `finally` makes the restore *run*, not succeed, and a failed PATCH would have left production with a throwaway address as its only moderator and the operator locked out of /admin/reports, silently, with every other check still green.",
      "scripts/moderation-probe.mjs, apps/web/src/features/admin/data.ts"],
  ],
};

/* ------------------------------------------------------------------------ */
/* Markdown helpers                                                          */
/* ------------------------------------------------------------------------ */

const lines = [];
const w = (s = "") => lines.push(s);
const h1 = (s) => w(`# ${s}\n`);
const h2 = (s) => w(`\n## ${s}\n`);
const h3 = (s) => w(`\n### ${s}\n`);
const bullet = (s) => w(`- ${s}`);

function table(headers, rows) {
  if (!rows.length) return w("_None found._");
  w(`| ${headers.join(" | ")} |`);
  w(`| ${headers.map(() => "---").join(" | ")} |`);
  for (const row of rows) w(`| ${row.map((c) => String(c ?? "").replace(/\|/g, "\\|")).join(" | ")} |`);
}

const rupees = (paise) => `₹${(paise / 100).toLocaleString("en-IN")}`;

/* ------------------------------------------------------------------------ */
/* Gather                                                                    */
/* ------------------------------------------------------------------------ */

console.log("Collecting repository state…");
const meta = collect.buildMetadata();
const web = collect.webRoutes();
const mobile = collect.mobileRoutes();
const copy = collect.copyInventory();
const tokens = collect.designTokens();
const brand = collect.brandUsage();
const perms = collect.permissions();
const auth = collect.authConfig();
const planData = collect.plans();
const entitlements = collect.entitlementMatrix();
const payments = collect.paymentSurface();
const events = collect.analyticsEvents();
const backend = collect.backendSurface();
const mod = collect.moderation();
const states = collect.stateHandling();
const parity = collect.onboardingParity();
const i18n = collect.localization();
const db = collect.schema();
const age = collect.ageEligibility();
const legal = collect.legalSurface();
const envNames = collect.environmentVariableNames();
const debt = collect.technicalDebt();

console.log(skipChecks ? "Skipping checks (--skip-checks)…" : "Running existing checks (this takes a few minutes)…");
const checks = collect.runChecks({ skip: skipChecks });

/* ------------------------------------------------------------------------ */
/* Change tracking                                                           */
/* ------------------------------------------------------------------------ */

const manifest = {
  commit: meta.commit,
  generatedAt: meta.generatedAt,
  surfaces: {
    webRoutes: web.map((r) => r.route).sort(),
    mobileScreens: mobile.map((r) => r.screen).sort(),
    androidPermissions: [...perms.android].sort(),
    analyticsEvents: events.recorded,
    plans: planData.rows.map((p) => `${p.code}:${p.pricePaise}`).sort(),
    tables: db.tables,
    edgeFunctions: backend.edgeFunctions.sort(),
    authProviders: auth.providers.filter((p) => p.enabled).map((p) => p.provider).sort(),
    ...collect.trackedSurfaces(),
  },
};

let previous = null;
try {
  previous = JSON.parse(readFileSync(MANIFEST, "utf8"));
} catch {
  /* first run */
}

/*
 * A surface the previous manifest never recorded is not 62 new migrations.
 *
 * Introducing a tracked surface would otherwise announce every item in it as
 * NEW on the run after it is added -- the first run of this change reported all
 * 62 migrations, all 17 docs and all 29 npm scripts as additions, which is both
 * untrue and exactly the kind of noise that teaches a reader to skim the table.
 * The honest answer for that one run is "now tracked", and real deltas begin on
 * the run after.
 */
function diffSurface(key) {
  const now = manifest.surfaces[key] ?? [];
  if (!previous) return null;
  const before = previous.surfaces?.[key];
  if (before === undefined) return { firstTracked: true, count: now.length };
  const added = now.filter((x) => !before.includes(x));
  const removed = before.filter((x) => !now.includes(x));
  return { added, removed, unchanged: now.length - added.length };
}

/* ------------------------------------------------------------------------ */
/* Document                                                                  */
/* ------------------------------------------------------------------------ */

h1("ERAYA BUILD REVIEW PACKAGE");
w(
  `> Generated by \`npm run review:package\` from the repository at commit \`${meta.commitShort}\`. ` +
    `Everything measurable here was read from the repo at generation time; sections marked _hand-maintained_ are judgement. ` +
    `This generator reads the repository only and never the database. ` +
    `Two hand-maintained rows do cite production measurements, taken by hand on 2026-11-25 and labelled as such -- ` +
    `signup counts and session metadata for 22-25 November. They carry aggregates, no member's name, address or number. ` +
    `No secret values are included anywhere.`,
);

/* --- A ------------------------------------------------------------------ */
h2("A. Build metadata");
table(
  ["Field", "Value"],
  [
    ["Generated", meta.generatedAt],
    ["Branch", meta.branch],
    ["Commit", `${meta.commitShort} (${meta.commitDate})`],
    ["Working tree", meta.dirty ? `**dirty** — ${meta.dirtyFiles.length} changed path(s)` : "clean"],
    ["Web", `Next.js ${meta.web.next}, React ${meta.web.react}, Tailwind ${meta.web.tailwind}`],
    ["Mobile", `Expo ${meta.mobile.expo}, React Native ${meta.mobile.reactNative}, expo-router ${meta.mobile.expoRouter}`],
    ["App version", `${meta.mobile.appVersion} (${meta.mobile.androidPackage}, scheme \`${meta.mobile.scheme}\`)`],
    ["Web host", `${meta.deployment.host} — worker \`${meta.deployment.workerName}\``],
    ["Deploy pipeline", `${meta.deployment.pipeline} on push to \`${meta.deployment.trigger}\``],
    ["Search indexing", meta.deployment.indexingAllowedInPipeline ? "**ENABLED**" : "disabled (NEXT_PUBLIC_ALLOW_INDEXING unset)"],
  ],
);
if (meta.dirty) {
  w("\n**Uncommitted changes present** — this package may not describe any committed state:");
  meta.dirtyFiles.slice(0, 20).forEach((f) => bullet(`\`${f}\``));
}
h3("Recent commits");
table(["SHA", "Date", "Subject"], meta.recentCommits.map((c) => [c.sha, c.date, c.subject]));

h3("Environment differences");
w("Variable **names** only — values are never read into this document.");
table(
  ["Scope", "Variables"],
  [
    ["Web", envNames.web.join(", ") || "—"],
    ["Mobile", envNames.mobile.join(", ") || "—"],
    ["CI secrets", envNames.ciSecrets.join(", ") || "—"],
  ],
);
bullet(`Auth \`site_url\`: \`${auth.siteUrl}\``);
bullet(`Redirect allowlist: ${auth.redirectUrls.map((u) => `\`${u}\``).join(", ")}`);
bullet(
  "Local development uses `localhost`; EAS `preview`/`production` builds read `EXPO_PUBLIC_SITE_URL` from EAS, not from `.env.local`.",
);

/* --- B ------------------------------------------------------------------ */
h2("B. Product summary");
w(`_Hand-maintained._ ${narrative.whatItIs}`);
h3("Implemented");
narrative.implemented.forEach(([what, where]) => bullet(`${what} — \`${where}\``));
h3("Incomplete, mocked, or blocked");
table(
  ["Status", "What", "Where"],
  narrative.mockedOrIncomplete.map(([what, where, status]) => [`**${status}**`, what, `\`${where}\``]),
);
h3("Trust posture");
narrative.trustNotes.forEach(bullet);

/* --- C ------------------------------------------------------------------ */
h2("C. Screen inventory");
h3(`Web — ${web.length} routes`);
/*
 * The `noindex` column says *how* a route is kept out of search, not merely
 * whether some file mentions it. It was a boolean until 2026-09-27 and was
 * wrong in both directions: every `(app)` route reported `—` because the
 * declaration lives in the group layout rather than in the page, so member
 * profiles read as indexable; and `/guides/[slug]` reported `yes` on the
 * strength of a `generateMetadata` branch that only fires for a draft or an
 * unknown slug, while the published article carried `index, follow`.
 */
const NOINDEX_LABEL = {
  always: "yes — page",
  inherited: "yes — group layout",
  conditional: "drafts only",
};
w(
  "_`noindex` column: **yes — page** the route declares it itself; " +
    "**yes — group layout** the `(app)` or `(auth)` layout declares it for the whole group; " +
    "**drafts only** the route is indexable when published and answers 404 otherwise, " +
    "so the `index: false` in its source is the not-found branch; " +
    "**—** indexable. Site-wide indexing is gated separately by " +
    "`NEXT_PUBLIC_ALLOW_INDEXING`, and `npm run seo:probe` is what checks the served result._",
);
table(
  ["Route", "Group", "Auth", "Kind", "noindex", "File"],
  web.map((r) => [
    `\`${r.route}\``,
    r.group,
    r.authed ? "signed-in" : "public",
    r.kind + (r.dynamic ? " (dynamic)" : ""),
    NOINDEX_LABEL[r.noindex] ?? "—",
    `\`${r.file.replace("apps/web/src/app", "…/app")}\``,
  ]),
);
h3(`Mobile — ${mobile.length} screens`);
table(
  ["Screen", "Area", "File"],
  mobile.map((r) => [
    `\`${r.screen}\``,
    r.tab ? "tab" : r.onboarding ? "onboarding" : r.dynamic ? "detail" : "stack",
    `\`${r.file.replace("apps/mobile/app", "…/app")}\``,
  ]),
);
h3("Web/mobile differences");
const webOnboarding = web.filter((r) => r.route.startsWith("/onboarding")).map((r) => r.route.split("/")[2]);
const mobileOnboarding = mobile.filter((r) => r.onboarding).map((r) => r.screen.split("/")[1]);
bullet(`Web onboarding steps: ${webOnboarding.join(", ") || "—"}`);
bullet(`Mobile onboarding steps: ${mobileOnboarding.join(", ") || "—"}`);
bullet(
  `Only on mobile: ${mobileOnboarding.filter((s) => !webOnboarding.includes(s)).join(", ") || "—"} — **a reviewer should check whether this divergence is intended.**`,
);
bullet("Mobile has a five-tab bottom navigation; the web uses a signed-in shell with a header. Messaging exists on both.");

h3("Onboarding parity, by field");
w(
  "Compared by the columns each client writes, not by the screens. Two apps can ask the same thing on a different number of screens and still store the same profile; " +
    "asking for different things is what makes a profile mean something different depending on where it was created.\n",
);
table(
  ["Field", "Web", "Mobile"],
  parity.fields.map((f) => [
    `\`${f.field}\``,
    f.web ? "asked" : "**not asked**",
    f.mobile ? "asked" : "**not asked**",
  ]),
);

if (parity.onlyMobile.length || parity.onlyWeb.length) {
  w(
    `\nStill divergent — only on mobile: ${parity.onlyMobile.map((f) => `\`${f}\``).join(", ") || "—"}; ` +
      `only on the web: ${parity.onlyWeb.map((f) => `\`${f}\``).join(", ") || "—"}.`,
  );
} else {
  w("\nBoth clients now write the same set of fields.");
}
w(
  `\n_Screens are not the measure: the web asks across ${parity.webSteps} routes and the app across ${parity.mobileSteps}. ` +
    "A field can still be written by one client's save layer and unreachable in its own UI, which is what this table cannot see. " +
    "Both clients now reach every field above from a screen: the web routes include `/onboarding/seeking` and `/onboarding/photo`, " +
    "and its city step offers the typed town the app has always offered._",
);

/* --- D ------------------------------------------------------------------ */
h2("D. Navigation map");
w("```");
w("LOGGED OUT");
w("  / (landing)  →  /signup | /login");
w("                    ↓");
w("            /auth/email  →  /auth/otp        (six-digit code)");
w("                    ↓");
w("            onboarding: " + (webOnboarding.join(" → ") || "—"));
w("                    ↓");
w("SIGNED IN");
w("  /home  ·  /discovery → /discovery/[id]  ·  /connections → /connections/[id]");
w("  /account → settings | privacy | membership");
w("  /pricing → checkout → Razorpay → eraya://payment (mobile) | /account/membership (web)");
w("");
w("MOBILE TABS: " + mobile.filter((m) => m.tab).map((m) => m.screen.split("/").pop()).join(" · "));
w("DEEP LINKS : " + `${meta.mobile.scheme}://auth (OAuth return) · ${meta.mobile.scheme}://payment (checkout return)`);
w("```");
bullet("Payment redirect: the mobile app opens the **web** `/checkout` in the system browser, which hands back to `eraya://payment`. Card details never touch the app.");
bullet("Auth redirect: OAuth returns to `/auth/callback`; email codes resolve at `/auth/confirm`. Both are on the allowlist above; anything not listed fails as an error rather than a session.");

/* --- E ------------------------------------------------------------------ */
h2("E. User journeys");
w("_Hand-maintained, with file references in section B._");
table(
  ["Journey", "Current behaviour", "Gap / limitation"],
  narrative.journeys.map(([name, behaviour, gap]) => [`**${name}**`, behaviour, gap]),
);

/* --- F ------------------------------------------------------------------ */
h2("F. Copy inventory");
w(
  `Web copy is centralised in ${copy.files.length} \`content.ts\` modules (nothing user-facing is written inside a component). ` +
    `**Mobile has no equivalent** — its strings are inline across ${copy.mobileScreenFiles} screen files, so revising wording there means editing layout.`,
);
const grouped = new Map();
for (const s of copy.strings) {
  const key = s.file.replace("apps/web/src/features/", "").replace("/content.ts", "");
  if (!grouped.has(key)) grouped.set(key, []);
  grouped.get(key).push(s.text);
}
for (const [feature, strings] of grouped) {
  h3(feature);
  strings.slice(0, 22).forEach((t) => bullet(`"${t}"`));
  if (strings.length > 22) w(`\n_…and ${strings.length - 22} more in \`${feature}/content.ts\`._`);
}
h3("Copy worth a second look");
bullet("Any string implying verification: the web path is proven but the app cannot verify anybody until its SMS template is approved, so wording must not imply a checked number for every member.");
bullet("Payment failure copy must not assert 'you have not been charged' unless the server established it.");
bullet("Mobile strings are inline and therefore drift from the web's wording without anything catching it.");

/* --- F2 ----------------------------------------------------------------- */
h2("F2. Localization");

if (!i18n.present) {
  w("_No shared localization package found. The product is English only._");
} else {
  table(
    ["Locale", "Name", "Keys", "Matches English"],
    i18n.locales.map((l) => [
      `\`${l.code}\``,
      l.name,
      String(l.keys),
      l.code === i18n.defaultLocale
        ? "— (source)"
        : l.keys === i18n.keyCount
          ? "yes"
          : "**NO**",
    ]),
  );

  const behind = i18n.parity.filter((p) => !p.matches);

  /*
   * The line that matters. A locale behind on keys still renders -- every
   * missing string falls back to English -- so a half-translated app looks
   * finished to anybody who reads English, which is everybody reviewing it.
   */
  if (behind.length) {
    w(
      `\n> **${behind.length} locale(s) do not have every key:** ` +
        `${behind.map((p) => `\`${p.code}\` (${p.keys}/${i18n.keyCount})`).join(", ")}. ` +
        "The missing strings fall back to English rather than failing, so this is invisible unless you read the language.",
    );
  } else {
    w(
      `\n**${i18n.keyCount} keys, and every locale has all of them.** ` +
        "Enforced twice: each locale is typed as `typeof en`, so a gap is a build error, and " +
        "`npm run i18n:check` names every difference at once along with empty values and mismatched `{placeholders}`.\n",
    );
  }

  table(
    ["Decision", "Answer"],
    [
      ["Default locale", `\`${i18n.defaultLocale}\``],
      ["Fallback when a key is missing", `\`${i18n.fallbackLocale}\` — never the raw key`],
      ["Where the preference is stored", i18n.storedOn],
      ["Web architecture", i18n.webResolvedOn],
      ["Mobile architecture", i18n.mobileResolvedOn],
      ["Changed on the web at", "Account → Settings → Language"],
      ["Changed on mobile at", "You → Language"],
      [
        "Locale-prefixed URLs",
        i18n.localeRoutes
          ? "**present** — routes carry a locale segment"
          : "none — language is a preference, not a URL",
      ],
    ],
  );

  w(
    "\n_Interface language, not spoken languages._ `profiles.ui_locale` decides which translation of Eraya's own words " +
      "a member reads. `profile_languages` is the separate, unchanged profile field that other members see and that " +
      "discovery uses to introduce people who can talk to each other. Switching the interface to Bengali changes neither.",
  );
}

/* --- G ------------------------------------------------------------------ */
h2("G. Design system");
h3(`Web tokens — \`apps/web/src/app/globals.css\` (${tokens.web.length})`);
table(["Token", "Value"], tokens.web.map((t) => [`\`${t.name}\``, `\`${t.value}\``]));
h3(`Mobile tokens — \`apps/mobile/src/theme/tokens.ts\` (${tokens.mobile.length})`);
table(["Token", "Value"], tokens.mobile.slice(0, 40).map((t) => [`\`${t.name}\``, `\`${t.value}\``]));
h3("Colour literals outside the token files");
if (!tokens.colourLiteralsOutsideTokens.length) {
  w("None. Every colour comes from a token.");
} else {
  w("The design system's rule is that no colour literal appears outside the token files. These break it:");
  table(
    ["File", "Literals"],
    tokens.colourLiteralsOutsideTokens.map((o) => [`\`${o.file}\``, o.literals.join(", ")]),
  );
}
bullet("Light only, deliberately — the cream palette *is* the brand and a dark inversion reads as a different product.");

/* --- H ------------------------------------------------------------------ */
h2("H. Brand usage");
table(
  ["Aspect", "State"],
  [
    ["Approved assets", `${brand.assets.length} SVGs in \`assets/brand/\``],
    ["Geometry module", `\`${brand.markModule}\``],
    ["Matches approved artwork", brand.geometryMatchesApprovedAsset ? "**yes** — paths byte-identical to `eraya-approved-favicon.svg`" : "**NO — mark geometry has diverged from the asset pack**"],
    ["App icon", `\`${brand.appIcon ?? "—"}\``],
    ["Splash", brand.splash ? `\`${brand.splash.image}\` on \`${brand.splash.backgroundColor}\`` : "—"],
    ["Consumers", `${brand.consumers.length} files render the mark or wordmark`],
  ],
);
brand.consumers.slice(0, 12).forEach((f) => bullet(`\`${f}\``));

/* --- I ------------------------------------------------------------------ */
h2("I. Mobile permissions");
const permRows = perms.android.map((p) => {
  const key = p.split(".").pop().toLowerCase();
  const used =
    key.includes("audio") ? perms.evidence.microphone
    : key.includes("camera") ? perms.evidence.camera
    : key.includes("media") || key.includes("storage") ? perms.evidence.photos
    : key.includes("location") ? perms.evidence.location
    : key.includes("contacts") ? perms.evidence.contacts
    : null;
  return [
    `\`${p}\``,
    used === null ? "unknown" : used ? "yes" : "**no usage found in source**",
    used === false ? "**FLAG — remove unless a feature needs it**" : "—",
  ];
});
table(["Android permission", "Referenced in source?", "Assessment"], permRows);
h3("iOS usage strings");
table(["Key", "Present"], Object.keys(perms.ios).map((k) => [`\`${k}\``, "yes"]));
bullet(`Expo plugins requesting capabilities: ${perms.plugins.filter((p) => /image-picker|camera|location|notification|contacts|media/.test(p)).join(", ") || "expo-image-picker only"}`);
h3("Detected capability usage");
table(
  ["Capability", "Referenced in source"],
  Object.entries(perms.evidence).map(([k, v]) => [k, v ? "yes" : "no"]),
);
w(
  "\n**A permission declared but unreferenced is a trust cost for nothing** — especially the microphone, on a product for people deciding whether to meet a stranger.",
);

/* --- J ------------------------------------------------------------------ */
h2("J. Authentication");
table(
  ["Aspect", "State"],
  [
    ["Providers", auth.providers.map((p) => `${p.provider}: ${p.enabled ? "enabled" : "off"}`).join(", ")],
    ["Email", "six-digit OTP code — no password exists anywhere in the product"],
    ["Phone", auth.phoneAuthEnabled ? "Supabase phone auth ON" : "Supabase phone auth **off** — numbers are an attribute of an account, never a way to sign in"],
    [
      "Phone verification",
      `${auth.phoneWidgetOnWeb ? "MSG91 OTP widget on web (access token verified server-side)" : "**not wired on web**"}; ` +
        `${auth.phoneOtpApiOnMobile ? "MSG91 OTP API in the app" : "**not wired in the app**"} — app path not yet run end to end (needs a DLT-approved SMS template)`,
    ],
    [
      "Fixed development code",
      auth.otpDevCodeLocalOnly
        ? "refused unless `SUPABASE_URL` is a local stack, so a deployed project cannot accept it"
        : "**reachable on a deployed project** — `OTP_DEV_CODE` is not gated to local development",
    ],
    ["Email templates in VCS", auth.emailTemplates.join(", ") || "none"],
    ["Transactional sender", `\`${auth.smtpSender}\``],
    ["Session", "Supabase SSR cookies on web; `expo-secure-store` on mobile"],
    ["Redirect allowlist", `${auth.redirectUrls.length} entries — anything unlisted fails as an error, not a session`],
  ],
);
bullet("`src/proxy.ts` refreshes the session on every rendered request. It is an optimistic check, **not** the authorisation boundary — Row Level Security is.");
bullet(
  "**Flag:** the web path is verified in production (real number on eraya.app, hCaptcha enabled). The app path is not — it needs a DLT-approved SMS template before it can send. Until both work, no copy or badge may imply a checked number.",
);

/* --- K ------------------------------------------------------------------ */
h2("K. Payments and membership");
table(
  ["Plan", "Period", "Price", "Intro", "Recurring"],
  planData.rows.map((p) => [
    `${p.name} (\`${p.code}\`)`,
    `${p.periodMonths} month(s)`,
    rupees(p.pricePaise),
    p.introPricePaise ? `${rupees(p.introPricePaise)} for ${p.introPeriodMonths} month(s), once per member ever` : "—",
    p.isRecurring ? "yes" : "**no — prepaid, nothing auto-renews**",
  ]),
);
w(`\n_Prices read from \`${planData.source}\`, with later migrations replayed over it — not from the live database._`);
if (planData.corrections.length) {
  w("\nCorrections applied after the seed:");
  planData.corrections.forEach((c) =>
    bullet(`\`${c.file}\` — set \`is_recurring = ${c.value}\`${c.code ? ` for \`${c.code}\`` : " for every plan"}`),
  );
}
w(
  `\n**Product invariant: ${planData.allPrepaid ? "every plan is prepaid — nothing auto-renews." : "⚠ AT LEAST ONE PLAN IS MARKED RECURRING."}** ` +
    "There is no Razorpay subscription, mandate or standing instruction anywhere in the codebase; a term ends when it ends " +
    "and the member decides whether to buy another.",
);
table(
  ["Aspect", "State"],
  [
    ["Provider", "Razorpay"],
    ["Mode", `**TEST** — decided by ${payments.modeDecidedBy}, so a flag cannot disagree with the key in use`],
    ["Pricing authority", payments.serverPriced ? "server — the client knows a plan code and nothing about money" : "**unclear**"],
    ["Edge functions", payments.edgeFunctions.join(", ")],
    ["Webhook", `\`${payments.webhookPath}\` — JWT verification off, Razorpay signs instead`],
    ["Checkout page", `\`${payments.checkoutPage}\``],
    ["Idempotency", "`settle_payment` — callback, webhook and reconciliation race safely"],
    ["Stacking", "a new period starts when the current one ends; time already paid for is kept"],
    ["Expiry", "**Intended as a date rather than a boolean, and only one of four readers enforces it.** `my_membership_for()` requires `current_period_end > now()`; `loadMembership()`, mobile's `readTier()` and `revert_last_pass()` / `reverts_remaining()` test `status` alone, and nothing ever writes `expired` — so a lapsed term keeps granting web premium and the 15-revert allowance. See section B."],
    ["Revocation", "**None exists.** `settle_payment` only extends a term; nothing in the schema or the functions can shorten or end one, so a refund changes no entitlement and Play's `VOIDED_PURCHASE` has nothing to call."],
  ],
);
bullet("**App-store billing: no longer an open question — it is the Android submission blocker.** Play requires its own billing for a digital good consumed in the app, and the app currently opens the website's `/checkout` in a browser. No billing library, product, service account or verification endpoint exists yet. The seam held as designed: the client-side gap is one module, and the schema, the entitlement model, the stacking rules and the web checkout are all reusable — `payment_provider` already contains `google_play`, and `settle_payment` keys on an opaque text id a purchase token fits. See section B.");
bullet("**International cards are refused** by the account (`international_transaction_not_allowed`). A commercial setting, not a bug.");

/* --- L ------------------------------------------------------------------ */
h2("L. Free vs Premium");
const fmtCap = (v) => (v === "true" ? "yes" : v === "false" ? "—" : v === undefined ? "—" : `\`${v}\``);
table(
  ["Capability", "Free", "Premium", "What it means", "Client fallback agrees"],
  entitlements.rows.map((e) => [
    `\`${e.capability}\``,
    fmtCap(e.free),
    fmtCap(e.premium),
    e.description,
    e.fallback === undefined
      ? "—"
      : e.fallback === e.free
        ? "yes"
        : `**NO — client says \`${e.fallback}\`**`,
  ]),
);
w(`\n_Read from \`${entitlements.source}\`, with later migrations replayed over it — not from the live database._`);
if (entitlements.retired.length) {
  w("\nCapabilities retired after the seed, and no longer sold:");
  entitlements.retired.forEach((r) =>
    bullet(`\`${r.key}\` — deleted by \`${r.file}\``),
  );
  w(
    "\nRetirement is a delete rather than a `false` on both tiers, because the public pricing table is generated from " +
      "whatever rows exist: a `false/false` row would go on advertising a capability nobody can buy and nobody has.",
  );
}
w(
  "\nCapabilities are **data**, read from the `entitlements` table by name — adding a premium feature is an insert, not a " +
    "refactor of every component with an opinion about tiers. The last column compares the seeded free values against the " +
    "client's hardcoded fallback, which applies only if the table is unreachable: the safe failure is to withhold paid " +
    "features, never to hand them out.",
);
w(
  "\n`revertLimit` is finite on **both** tiers. Premium is \"more reverts\", never \"unlimited\" — a promise the product has " +
    "deliberately not made.",
);
w(
  "\n**The table above is what Premium promises; it is not what Premium does.** `revertLimit` is the only row enforced " +
    "anywhere — in SQL, inside `revert_last_pass()` and `reverts_remaining()`, where a client cannot edit it. " +
    "`canUseIncognito` and `canUsePriorityVisibility` have no reference in any SQL or TypeScript outside this plumbing, " +
    "and the live `discover_members` carries no tier term, so a paying profile is ordered exactly like a free one. Both " +
    "are nonetheless advertised by name on two membership screens and on the public pricing page, which is generated from " +
    "these rows. See section B.",
);
bullet("**Never compare a tier in a component** — read a named capability. Enforced by convention in `CLAUDE.md`, whose own example (`canSeeInteresters`) was deleted on 2026-09-20 and is stale.");

/* --- M ------------------------------------------------------------------ */
h2("M. Data and privacy");
table(
  ["Data", "Where", "Notes"],
  [
    ["Name, birthday, gender, relationship status, city, languages", "`profiles`", "collected during onboarding"],
    ["Photos", "Supabase Storage `profile-photos`", "optional; **not reached by foreign-key cascade — must be swept separately on deletion**"],
    ["Email", "`auth.users`", "identity"],
    ["Phone number", "`profiles` / phone verification tables", "written only by an edge function holding the service role; web path proven in production, app path pending its SMS template"],
    ["Payment metadata", "`payments`", "order and payment ids, amount, status — no card data ever"],
    ["Analytics", "`product_events`", "no client-readable rows"],
    ["Audit", "`auth_events`, `payment_events`", "actor set to null on account deletion — history kept, person unlinked"],
  ],
);
bullet("Account deletion cascades from `auth.users` through `profiles` to languages, subscriptions, blocks, connections, messages and reports. Verified in production against throwaway accounts, not only read from the migrations.");
bullet("Razorpay receives no name, address or contact details — only an order note tying a payment to a member and plan.");
bullet("The member's objects in `profile-photos` are **not** reached by any cascade, trigger or constraint: Supabase refuses `delete from storage.objects` whatever role attempts it, so the files can only be removed through the Storage API by whichever client is doing the deleting. Both clients do. Every other route to deletion — the dashboard, the admin API, `npm run demo:remove` — leaves the photographs behind.");
bullet("**Deleting an account from the web did not work in production until 2026-09-22** (section B), and everything above survived the attempt. The missing Worker secret is now set; the path has not been exercised since.");

/* --- N ------------------------------------------------------------------ */
h2("N. Moderation and safety");
table(
  ["Capability", "State"],
  [
    ["Block", "**implemented** — enforced in the database, not the UI"],
    ["Report", "**implemented** — written by members, read at the routes below"],
    [
      "Moderation queue",
      mod.adminPages.length
        ? `**implemented** — ${mod.adminPages.map((r) => `\`${r}\``).join(", ")}`
        : "**does not exist**",
    ],
    ["Moderator actions", mod.adminFunctions.map((f) => `\`${f}\``).join(", ") || "none"],
    ["Suspension", mod.suspensionSupported ? "**implemented** — reversible, `profiles.suspended_at`" : "**does not exist**"],
    ["Audit trail", mod.auditTable === "none" ? "**none**" : `\`${mod.auditTable}\``],
    ["Who may moderate", mod.guard],
    ["Allowlist location", `\`${mod.allowlistKey}\``],
    ["Profile review before going live", "**does not exist**"],
    ["Photo review", "**does not exist**"],
    ["Automated moderation", "**does not exist**"],
    ["Support address", "`support@eraya.app` — live"],
  ],
);

/*
 * The two ways this can quietly stop being true. A page that forgets the guard
 * looks identical in a route listing to one that has it, and an admin function
 * that trusts the page rather than checking for itself is a bypass waiting for
 * the first caller that is not the page.
 */
if (mod.unguardedPages.length) {
  w(
    `\n> **${mod.unguardedPages.length} admin page(s) do not call \`requireModerator()\`:** ` +
      `${mod.unguardedPages.map((f) => `\`${f}\``).join(", ")}.`,
  );
}
if (mod.functionsNotSelfChecking.length) {
  w(
    `\n> **${mod.functionsNotSelfChecking.length} admin function(s) do not check \`is_moderator()\` in their own body:** ` +
      `${mod.functionsNotSelfChecking.map((f) => `\`${f}\``).join(", ")}. ` +
      "A page guard is not a boundary — anything that can sign in can call an RPC by name.",
  );
}
if (!mod.unguardedPages.length && !mod.functionsNotSelfChecking.length && mod.adminPages.length) {
  w(
    "\nEvery admin page calls `requireModerator()` and every admin function re-checks `is_moderator()` in its own body. " +
      "The page guard answers 404 rather than 403, so the route does not confirm its own existence to somebody probing. " +
      "`npm run moderation:probe` proves the boundary against the live API as an ordinary member, not as the service role.",
  );
}

w(
  "\n**This is still the section most likely to contradict marketing copy.** " +
    "The queue is read by a founder by hand, with no staffing and no SLA — trust language must not imply review that is faster or more certain than that.",
);

/* --- N2 ----------------------------------------------------------------- */
h2("N2. Age eligibility");
w(
  `**Minimum account age: ${age.minimumAge ?? "unknown"}.** ` +
    "The same age for everyone — Eraya applies no different minimum by gender. " +
    "A member must already have reached that birthday: the rule is a whole-date comparison, never `currentYear - birthYear`, " +
    "which would treat a seventeen-year-old as an adult for most of the year.",
);
w(
  `\nThe rule is defined once, in \`${age.sharedRule ?? "— missing —"}\`, and imported by both clients. ` +
    "Three enforcement points, so bypassing the interface does not bypass the rule:",
);
table(
  ["Enforced at", "Where", "Blocks before write", "Input cannot offer it", "Message is localised"],
  [
    [
      "Web",
      `\`${age.web.file}\``,
      age.web.blocksSubmit ? "yes" : "**no**",
      age.web.picker ? "yes (`max`)" : "**no**",
      age.web.localisedMessage ? "yes" : "**no**",
    ],
    [
      "Mobile",
      `\`${age.mobile.file}\``,
      age.mobile.blocksSubmit ? "yes" : "**no**",
      age.mobile.picker ? "yes (`maximumDate`)" : "**no**",
      age.mobile.localisedMessage ? "yes" : "**no**",
    ],
    [
      "Database",
      `\`${age.database.file ?? "— none —"}\``,
      age.database.expression ? "yes (check constraint)" : "**no**",
      "n/a",
      "n/a",
    ],
  ],
);
w(
  `\nThe database is the boundary that holds when the others are skipped — a direct API call never reaches a client check. ` +
    `\`${age.database.constraint}\` is:\n`,
);
w("```sql");
w(age.database.expression ?? "-- constraint not found in migrations");
w("```");
w(
  "\nRead against the Indian calendar date rather than UTC, so the constraint and the two pickers draw the line on the same day. " +
    "Under `current_date` they disagreed for the five and a half hours after local midnight, which refused people on the morning of their eighteenth birthday.",
);

/* --- N3 ----------------------------------------------------------------- */
h2("N3. Legal documents");
w(
  `Three documents, written as data in \`packages/legal\` and rendered by both clients, so the website and the app cannot describe the same clause differently. ` +
    `Version \`${legal.version ?? "— none —"}\`, in effect from ${legal.effective ?? "— unset —"}.`,
);
table(
  ["Document", "Sections", "Web route", "App screen"],
  legal.documents.map((d) => [
    d.name,
    d.sections > 0 ? `${d.sections}` : "**0 — empty**",
    d.webRoute ? `\`${d.webRoute}\`` : "**missing**",
    d.mobileScreen ? `\`${d.mobileScreen}\`` : "**missing**",
  ]),
);

h3("Where they are surfaced");
table(
  ["Place", "Present", "File"],
  legal.surfaces.map((s) => [s.where, s.present ? "yes" : "**no**", `\`${s.file}\``]),
);

h3("Acceptance");
w(
  "There is no consent checkbox anywhere, and no pre-ticked control. Continuing from the sign-in screen is the act of agreement, and the notice there links both documents so they can be read before an account exists.",
);
bullet(
  `Recorded on \`profiles.legal_version_accepted\` and \`legal_accepted_at\`, written when onboarding completes — website ${legal.acceptance.web ? "yes" : "**no**"}, app ${legal.acceptance.mobile ? "yes" : "**no**"}.`,
);
bullet(
  legal.acceptance.migration
    ? `Migration: \`${legal.acceptance.migration}\`.`
    : "**No migration found for acceptance.**",
);
bullet(
  "Existing accounts are left null rather than backfilled. A backfilled version would manufacture the very evidence the column exists to record.",
);

h3("Languages");
w(
  "The three documents are **English only**, and every screen that shows one says so in the reader's own language. " +
    "The rest of the product speaks six. A machine translation of a privacy policy is indistinguishable from a reviewed one to the person relying on it, so the canonical English governs until a translation has been read by somebody qualified. " +
    "This is why the documents are not in `@eraya/i18n`: key parity there would demand six copies, five of them invented.",
);

h3("Indexing");
w(
  legal.signedInAreaNoindex
    ? "The signed-in area declares `noindex` in its own layout rather than inheriting the site-wide switch, so member profiles at `/discovery/[id]` stay out of search engines on the day `NEXT_PUBLIC_ALLOW_INDEXING` is turned on for the marketing pages."
    : "**The signed-in area does not declare `noindex` of its own**, so enabling site-wide indexing would expose member profiles.",
);

/* --- O ------------------------------------------------------------------ */
h2("O. Accessibility");
w("_Static inspection only. Contrast and screen-reader behaviour were **not** verified at runtime for this package._");
const a11y = [
  ["Semantic landmarks and skip link", "implemented (web)"],
  ["One `<h1>` per page", "convention documented"],
  ["Labelled form controls, `aria-invalid`, `role=\"alert\"`", "implemented (web)"],
  ["Visible focus rings", "defined once in `globals.css`"],
  ["44px+ tap targets", "convention documented"],
  ["`prefers-reduced-motion`", "honoured on the web"],
  ["Image alt text", "mark is `aria-hidden`; wordmark carries the name"],
  ["Screen-reader pass", "**not done**"],
  ["200% zoom testing", "**not done**"],
  ["Dynamic type / font scaling on mobile", "**not verified**"],
];
table(["Item", "State"], a11y);

/* --- P ------------------------------------------------------------------ */
h2("P. Error, loading and empty states");
table(
  ["State", "Handling"],
  [
    ["Payment paid", "`Premium is active`"],
    ["Payment processing", "`Confirming your payment` — never claims no charge"],
    ["Payment cancelled", "`Payment cancelled` — only when the sheet was dismissed"],
    ["Payment failed", "declined; copy does not name the bank or assert no charge"],
    ["Payment unconfirmed", "`unconfirmed` — our fault, kept apart from a decline and excluded from `payment_failed` analytics"],
    ["Checkout unreachable", "`unavailable`"],
    ["Auth failure", "handled at `/auth/*`"],
    ["OTP failure", "handled in the code screens"],
  ],
);

/*
 * Measured rather than asserted. The previous version of this section claimed
 * the list screens' empty states "needed review", for screens that had had them
 * all along -- which sends a reviewer looking for work that does not exist.
 */
w("\n**Per screen.** Web loading and error come from Next's `loading.tsx` / `error.tsx` conventions; mobile holds the branch in the screen.\n");
table(
  ["App", "Screen", "Empty", "Loading", "Error / retry"],
  states.rows.map((r) => [
    r.app,
    r.screen,
    r.empty ? "yes" : "—",
    r.loading ? "yes" : "—",
    r.error ? "yes" : "**no**",
  ]),
);

w(
  states.webErrorBoundaries.length
    ? `\nWeb error boundaries: ${states.webErrorBoundaries.map((f) => `\`${f}\``).join(", ")}.`
    : "\n> **The web app has no `error.tsx` or `global-error.tsx` anywhere.** Any throw in a server component replaces the product with Next's default error page.",
);

w(
  "\n_A screen with no error branch is not neutral: every one of these fetches returns an empty list when it fails, " +
    "so the member is told there is nobody to introduce when in fact the request never arrived. " +
    "Empty and broken are different sentences and the product must not confuse them._",
);

/* --- Q ------------------------------------------------------------------ */
h2("Q. Analytics");
table(
  ["Event", "Recorded by", "Accepted by the table"],
  events.recorded.map((e) => [
    `\`${e}\``,
    events.server.includes(e) ? "the database, on the write itself" : "a client",
    events.allowed.includes(e) ? "yes" : "**NO — silently discarded**",
  ]),
);

/*
 * The line that matters. `product_events` constrains `event` to a known list
 * and the recording function swallows every exception, so a name that is not on
 * the list produces no error, no log and no row. A funnel broken that way reads
 * exactly like a product nobody is using, which is the wrong conclusion and the
 * easier one to reach.
 */
if (events.unrecordable.length) {
  w(
    `\n> **${events.unrecordable.length} event(s) are being thrown away right now:** ` +
      `${events.unrecordable.map((e) => `\`${e}\``).join(", ")}. ` +
      "They are recorded by the code but rejected by the `product_events_known_event` constraint, " +
      "and the recording function swallows the error — so nothing anywhere reports this. " +
      "Adding an event is two changes: the instrumentation, and the allowlist.",
  );
} else {
  w(
    `\n**${events.recorded.length} events, and every one of them is on the allowlist.** ` +
      `${events.server.length} are recorded by the database on the write itself, which is why the two clients ` +
      "cannot drift or double-count, and why no event can carry anything personal — the recording function takes " +
      "an event name and payment fields, and reads the actor from the session. " +
      "`npm run analytics:probe` proves each one by performing the transition and looking for the row.",
  );
}

if (events.unused.length) {
  w(
    `\n_On the allowlist but recorded by nothing: ${events.unused.map((e) => `\`${e}\``).join(", ")}._`,
  );
}

/* --- R ------------------------------------------------------------------ */
h2("R. Backend surface");
table(
  ["Kind", "Items"],
  [
    ["Edge functions", backend.edgeFunctions.map((f) => `\`${f}\``).join(", ")],
    ["Route handlers", backend.routeHandlers.map((f) => `\`${f.replace("apps/web/src/app", "…")}\``).join(", ") || "—"],
    ["Server actions", backend.serverActions.map((f) => `\`${f}\``).join(", ") || "—"],
    ["RPCs called by clients", backend.rpcsCalled.map((r) => `\`${r}\``).join(", ")],
  ],
);
h3("Security assumptions");
bullet("Row Level Security is the authorisation boundary. Middleware and UI checks are conveniences.");
bullet("`subscriptions` has no client insert/update/delete policy — membership is written only by what takes the money, under the service role.");
bullet("Functions revoke EXECUTE from `public` and `anon` then grant to `authenticated`; `revoke ... from anon` alone would do nothing because `anon` inherits from PUBLIC. `npm run security` checks this.");
bullet("CORS on edge functions is `*` deliberately: the mobile app calls them with no browser origin, and they are protected by JWT verification rather than by origin.");

/* --- S ------------------------------------------------------------------ */
h2("S. Database schema");
w(`${db.migrationCount} migrations. ${db.tables.length} tables, ${db.rlsEnabled.length} with RLS enabled, ${db.functions.length} functions.`);
h3("Tables");
w(db.tables.map((t) => `\`${t}\``).join(" · "));
h3("Row Level Security");
const noRls = db.tables.filter((t) => !db.rlsEnabled.includes(t));
table(
  ["Table", "RLS", "Policies"],
  db.tables.map((t) => [
    `\`${t}\``,
    db.rlsEnabled.includes(t) ? "enabled" : "**NOT ENABLED**",
    (db.policies[t] ?? []).length ? String((db.policies[t] ?? []).length) : "**none**",
  ]),
);
if (noRls.length) {
  w(`\n**Tables without an RLS statement:** ${noRls.map((t) => `\`${t}\``).join(", ")} — worth confirming each is deliberate.`);
} else {
  w("\nEvery table has RLS enabled.");
}
w(
  "\nPolicy count matters as much as the flag: RLS enabled with no policy denies everything, which is safe but usually " +
    "means the table is reached only through `SECURITY DEFINER` functions. Both are legitimate here — the functions are the " +
    "boundary for anything a member should not query directly.",
);
h3("Recent migrations");
db.latest.forEach((m) => bullet(`\`${m}\``));

/* --- T ------------------------------------------------------------------ */
h2("T. Known gaps and technical debt");
h3("Pre-launch blockers (from `docs/07-open-questions.md`)");
debt.preLaunchBlockers.forEach((b) => bullet(b));
h3("Code markers");
if (!debt.codeMarkers.length) {
  w("No `TODO`, `FIXME` or `HACK` comments in first-party source. Known gaps live in `docs/07-open-questions.md` instead, which is the convention here.");
} else {
  table(["File", "Line", "Marker"], debt.codeMarkers.map((m) => [`\`${m.file}\``, m.line, m.text]));
}

/* --- U ------------------------------------------------------------------ */
h2("U. Changes since the last review package");
if (!previous) {
  w("**First package.** No previous manifest to compare against — `artifacts/review/manifest.json` has been written for next time.");
} else {
  w(
    `Comparing against commit \`${String(previous.commit).slice(0, 7)}\`, the state this document described when it was last generated on ${previous.generatedAt}. ` +
      "Everything in this section is a difference between that package and this one.",
  );

  /*
   * The commits themselves, which this document used to omit in favour of "the
   * last 15" in section A -- a number that answers a question nobody asked. What
   * a reviewer wants is what moved since the copy they read last, and the
   * manifest records exactly which commit that was.
   */
  const since = collect.commitsSince(previous.commit);
  h3("Commits");
  if (since === null) {
    w(
      "The commit the previous package recorded is not an ancestor of `HEAD` — a rebase, a force-push, or a different clone. " +
        "No commit range can be trusted, so none is shown. The surface deltas below are still valid, because they compare content rather than history.",
    );
  } else if (since.length === 0) {
    w("None. The repository has not moved since the last package was generated.");
  } else {
    w(`${since.length} commit${since.length === 1 ? "" : "s"} since the last package.`);
    table(
      ["SHA", "Date", "Subject"],
      since.map((c) => [c.sha, c.date, c.subject]),
    );
  }

  h3("Surfaces");
  const labels = {
    webRoutes: "Web routes",
    mobileScreens: "Mobile screens",
    androidPermissions: "Android permissions",
    analyticsEvents: "Analytics events",
    plans: "Plans and prices",
    tables: "Database tables",
    edgeFunctions: "Edge functions",
    authProviders: "Enabled auth providers",
    /*
     * The five below were added on 2026-09-27, each because it moved while this
     * section reported "unchanged": two npm scripts (`seo:probe`, `test`), a new
     * documentation file, and the Guides content directory going from empty to a
     * published article. A "what changed" section that misses the change is worse
     * than none, because it is read as an all-clear.
     */
    guides: "Published guides",
    npmScripts: "npm scripts",
    docs: "Docs",
    migrations: "Migrations",
    webDependencies: "Web dependencies",
    /*
     * Added 2026-11-25, for the reason the five above were: it moved while this
     * section said nothing, because `analyticsEvents` covers `product_events`
     * and has never covered `auth_events`. The sign-in funnel's vocabulary
     * changed -- `*_auth_success` split from `*_auth_requested` after three
     * Facebook "successes" turned out to be three handoffs -- and no row here
     * would have reported it.
     */
    authEvents: "Auth event vocabulary",
  };
  const rows = [];
  for (const key of Object.keys(labels)) {
    const d = diffSurface(key);
    if (!d) continue;
    rows.push(
      d.firstTracked
        ? [labels[key], "—", "—", `_now tracked_ — ${d.count} recorded for next time`]
        : [
            labels[key],
            d.added.length ? `**NEW:** ${d.added.join(", ")}` : "—",
            d.removed.length ? `**REMOVED:** ${d.removed.join(", ")}` : "—",
            `${d.unchanged} unchanged`,
          ],
    );
  }
  table(["Surface", "Added", "Removed", "Status"], rows);
  w("\n_Focus this review on the deltas above rather than re-reading the whole product._");
}

/*
 * The one staleness check a generator can actually perform.
 *
 * It cannot know whether a hand-written sentence is still true -- that is what
 * makes the narrative the risky half of this document, and why a row claiming
 * "deployed but noindex" survived for as long as the site had been indexable.
 * What it can know is whether the file a row points at still exists, which
 * catches the common rot: a row surviving a rename or a deletion while still
 * being cited as the evidence for itself.
 */
h3("Hand-maintained rows citing files that no longer exist");
const rot = collect.narrativeFileRot(narrative);
if (rot.length === 0) {
  w("None. Every file path cited by a hand-maintained row resolves.");
} else {
  w(
    "**These rows cite evidence that is gone.** Each was true when it was written and may still be; what is certain is that the file it names no longer exists, so the citation cannot be followed. " +
      "Correct the row in `scripts/review-package.mjs`.",
  );
  table(
    ["Section", "Missing path"],
    rot.map((r) => [`\`${r.where}\``, `\`${r.ref}\``]),
  );
}

/* --- V ------------------------------------------------------------------ */
h2("V. Screenshots");
w(
  "**Not generated.** No E2E or browser-automation tooling exists in this repository, and introducing a headless browser " +
    "stack purely for screenshots would add a fragile dependency that breaks on its own schedule — the opposite of what a " +
    "repeatable review workflow needs.",
);
w(
  "\nThe screen inventory in section C is the substitute: every route, its file, and whether it is public or signed-in. " +
    "If visual review is needed, the running product is at the deployed URL and `npm run demo:seed` populates clearly " +
    "fictional members (`@demo.eraya.invalid`) for a realistic signed-in view without touching real people.",
);

/* --- W ------------------------------------------------------------------ */
h2("W. Automated checks");
table(
  ["Check", "Result", "Detail"],
  checks.map((c) => [
    c.name,
    c.status === "pass" ? "✅ pass" : c.status === "fail" ? "❌ **fail**" : c.status === "could not run" ? "⚠ could not run" : c.status,
    /*
     * A probe detail is prose that already contains code spans, so it is not
     * wrapped again -- doing so produced a doubled backtick and swallowed the
     * markup. A failure detail is raw compiler output, which does need it.
     */
    c.detail
      ? c.status === "not run here" || c.status === "absent"
        ? String(c.detail)
        : `\`${String(c.detail).split("\n")[0].slice(0, 120)}\``
      : c.seconds
        ? `${c.seconds}s`
        : "",
  ]),
);
w(
  "\n_The probes above are the only checks that test a boundary rather than a type. " +
    "Each signs in as an ordinary member against the live project, which is the only way to prove that an unauthorised caller " +
    "is actually refused — and the reason a document generator must not run them on its own._",
);

/* --- X ------------------------------------------------------------------ */
h2("X. Observations from the repository");
w("_Hand-maintained, ordered by consequence._");
table(
  ["Severity", "Observation", "Evidence"],
  narrative.observations.map(([sev, text, where]) => [`**${sev}**`, text, `\`${where}\``]),
);

/* --- Y ------------------------------------------------------------------ */
h2("Y. Questions for this review");
w("Please review this build for:");
w("");
[
  "Product and UX issues",
  "Trust and safety concerns",
  "Copywriting issues",
  "Brand consistency",
  "Mobile/web inconsistencies",
  "Payment and membership issues",
  "Missing states and journeys",
  "Unnecessary permissions",
  "Launch blockers",
  "What should **not** be changed",
].forEach((q, i) => w(`${i + 1}. ${q}`));
w(
  "\nContext worth holding while reviewing: Eraya serves divorced, separated and widowed adults in India, many over 40 and " +
    "many not confident with apps. Every screen must work for someone who is not technical, on a phone, without instructions. " +
    "It is deliberately not a dating app and not a matrimony site. A trust mark that runs ahead of what the system actually " +
    "checks is treated as worse than none, because the person relying on it is a stranger deciding whether to meet someone.",
);

/* ------------------------------------------------------------------------ */
/* Write                                                                     */
/* ------------------------------------------------------------------------ */

mkdirSync(REVIEW_DIR, { recursive: true });

const document = redact(lines.join("\n") + "\n");
const leaks = auditForSecrets(document);

writeFileSync(OUT_FILE, document, "utf8");
writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2), "utf8");
writeFileSync(
  join(REVIEW_DIR, "checks.json"),
  JSON.stringify({ generatedAt: meta.generatedAt, commit: meta.commit, checks }, null, 2),
  "utf8",
);

const kb = Math.round(document.length / 1024);
console.log("");
console.log(`  Review package : artifacts/eraya-review-package.md  (${kb} KB, ${document.split("\n").length} lines)`);
console.log(`  Manifest       : artifacts/review/manifest.json`);
console.log(`  Checks         : artifacts/review/checks.json`);
console.log(`  Commit         : ${meta.commitShort}${meta.dirty ? " (working tree dirty)" : ""}`);
console.log(`  Secret audit   : ${leaks.length ? `⚠ ${leaks.join(", ")}` : "clean"}`);
console.log("");
console.log("  Upload artifacts/eraya-review-package.md to ChatGPT.");

if (leaks.length) process.exitCode = 1;
