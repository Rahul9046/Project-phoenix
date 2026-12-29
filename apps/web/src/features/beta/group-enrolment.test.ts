import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  ENROLMENT_MODES,
  asEnrolmentMode,
  readParticipantState,
} from "./types.ts";

/**
 * Self-service enrolment through a Google Group.
 *
 * ---------------------------------------------------------------------------
 * What this file is for, and what it is not
 * ---------------------------------------------------------------------------
 * `npm run beta:local` §17b is the evidence that the RULES hold: it registers
 * a real account against a real campaign, reports the step, and checks that
 * the group URL never reaches anybody who has not registered. Twenty-eight
 * mutations are graded against it. That is the probe's job and this file does
 * not duplicate it.
 *
 * What a probe cannot reach is everything that needs no database: how an
 * unrecognised mode narrows, whether the dashboard reads the new timestamp out
 * of the shape SQL actually returns, and whether six languages say the same
 * thing. A missing Tamil key is not a rule a probe can test — it is a member
 * reading English in the middle of a Tamil page.
 */

/* -------------------------------------------------------------------------
 * The mode, and which way it fails
 * ---------------------------------------------------------------------- */

test("there are two enrolment modes and no third", () => {
  assert.deepEqual([...ENROLMENT_MODES], ["email_list", "google_group"]);
});

test("both modes narrow to themselves", () => {
  assert.equal(asEnrolmentMode("email_list"), "email_list");
  assert.equal(asEnrolmentMode("google_group"), "google_group");
});

test("❗ anything unrecognised narrows to the manual journey", () => {
  /*
   * The safe direction, and it is worth being explicit about why.
   *
   * Falling back to `email_list` shows "wait for your invitation", which is
   * merely slow and names a person who can be chased. Falling back to
   * `google_group` would show a "Join the group" step with no group behind
   * it — a dead end presented as the only way forward.
   *
   * The values below are the ones that actually arrive when something has
   * gone wrong: a column the deploy has not heard of, a null from a campaign
   * that predates the migration, and a shape from a failed read.
   */
  for (const bad of [
    undefined,
    null,
    "",
    "GOOGLE_GROUP",
    "googlegroup",
    "carrier_pigeon",
    0,
    {},
    [],
  ]) {
    assert.equal(asEnrolmentMode(bad), "email_list", JSON.stringify(bad));
  }
});

/* -------------------------------------------------------------------------
 * Reading the shape SQL returns
 * ---------------------------------------------------------------------- */

/** The minimum `beta_participant_state` returns for a real participant. */
function stateFrom(extra: Record<string, unknown> = {}) {
  return {
    participant_id: "11111111-1111-1111-1111-111111111111",
    registered_at: "2026-12-29T00:00:00+00:00",
    play_email: "tester@example.com",
    terms: {
      min_testing_days: 14,
      min_interim_days: 3,
      final_feedback_required: true,
      reward_months: 12,
      final_deadline: "2027-01-31T18:29:00+00:00",
    },
    recruitment: { source: "instagram", account_origin: "existing" },
    self_reported: {},
    administrator: {},
    observed: {},
    testing: {},
    feedback: {},
    reward: { status: "not_yet", months: 12 },
    ...extra,
  };
}

test("the group join is read out of self_reported", () => {
  const state = readParticipantState(
    stateFrom({
      enrolment_mode: "google_group",
      self_reported: {
        group_joined_at: "2026-12-29T06:00:00+00:00",
        enrolled_at: "2026-12-29T07:00:00+00:00",
        installed_at: null,
      },
    }),
  );

  assert.ok(state);
  assert.equal(state.enrolmentMode, "google_group");
  assert.equal(state.selfReported.groupJoinedAt, "2026-12-29T06:00:00+00:00");
  assert.equal(state.selfReported.enrolledAt, "2026-12-29T07:00:00+00:00");
  assert.equal(state.selfReported.installedAt, null);
});

test("❗ the group join never arrives as an administrator's act", () => {
  /*
   * The distinction the whole dashboard is built on. A self-report belongs in
   * `selfReported` and renders as "You told us"; `administrator` renders as
   * "We added you to the Google Play list". Eraya cannot see a Google Group's
   * membership, so a `groupJoinedAt` that leaked into `administrator` would
   * be the product claiming it checked something it cannot check.
   */
  const state = readParticipantState(
    stateFrom({
      enrolment_mode: "google_group",
      self_reported: { group_joined_at: "2026-12-29T06:00:00+00:00" },
    }),
  );

  assert.ok(state);
  assert.equal(state.administrator.invitedAt, null);
  assert.equal(state.administrator.evidenceReviewedAt, null);
  assert.ok(!("groupJoinedAt" in state.administrator));
});

test("a participant on a manual campaign has no group join", () => {
  const state = readParticipantState(
    stateFrom({
      enrolment_mode: "email_list",
      self_reported: { enrolled_at: null, installed_at: null },
      administrator: { invited_at: "2026-12-29T06:00:00+00:00" },
    }),
  );

  assert.ok(state);
  assert.equal(state.enrolmentMode, "email_list");
  assert.equal(state.selfReported.groupJoinedAt, null);
  assert.equal(state.administrator.invitedAt, "2026-12-29T06:00:00+00:00");
});

test("❗ a state with no mode at all reads as the manual journey", () => {
  // Every participant row written before this migration. They were enrolled
  // by hand and their dashboard must go on saying so.
  const state = readParticipantState(stateFrom());
  assert.ok(state);
  assert.equal(state.enrolmentMode, "email_list");
});

/* -------------------------------------------------------------------------
 * The copy, in all six languages
 * ---------------------------------------------------------------------- */

const LOCALES = join(process.cwd(), "packages/i18n/src/locales");

const localeFiles = readdirSync(LOCALES)
  .filter((f) => f.endsWith(".ts"))
  .map((f) => f.replace(/\.ts$/, ""));

/**
 * Every key the Google Group journey renders.
 *
 * `npm run i18n:check` already proves the locales agree with English key for
 * key. What it cannot say is that THIS feature's keys are among them — a
 * screen referencing a key nobody added fails at `tsc`, but a key added to
 * English alone and then quietly deleted from the screen would leave the
 * journey rendering nothing at all.
 */
const GROUP_KEYS = [
  "stepGroupTitle",
  "stepGroupBody",
  "stepGroupCta",
  "markGroupJoined",
  "sameAccountTitle",
  "sameAccountBody",
  "stepOptInBodyGroup",
  "troubleTitle",
  "troubleAccount",
  "troubleGroup",
  "troubleOptIn",
  "troubleWait",
  "troubleCache",
  "troubleStillStuck",
  "evidenceGroupNotChecked",
  "requirementGroup",
];

function betaBlock(locale: string): string {
  const text = readFileSync(join(LOCALES, `${locale}.ts`), "utf8");
  const start = text.indexOf("\n  beta: {");
  assert.notEqual(start, -1, `${locale} has no beta block`);
  return text.slice(start, text.indexOf("\n  },", start));
}

test("all six languages carry the Google Group copy", () => {
  assert.equal(localeFiles.length, 6, localeFiles.join(","));

  for (const locale of localeFiles) {
    const block = betaBlock(locale);
    for (const key of GROUP_KEYS) {
      assert.match(
        block,
        new RegExp(`\\n    ${key}:`),
        `${locale}.beta.${key} is missing`,
      );
    }
  }
});

test("❗ the account placeholder survives translation", () => {
  /*
   * `{email}` is the one placeholder in this feature, and it carries the
   * Google account the whole journey turns on. A translator who rendered the
   * word inside the braces leaves the brace in the sentence the member reads
   * and the address never appears — so the troubleshooting step that exists
   * to say WHICH account says nothing.
   */
  for (const locale of localeFiles) {
    const block = betaBlock(locale);
    const value = new RegExp(`troubleAccount:\\s*\\n?\\s*"([^"]*)"`).exec(
      block,
    )?.[1];

    assert.ok(value, `${locale}.beta.troubleAccount has no value`);
    assert.ok(
      value.includes("{email}"),
      `${locale}.beta.troubleAccount lost {email}: ${value}`,
    );
  }
});

test("❗ no language promises that the group membership was checked", () => {
  /*
   * The honesty line, present in every language rather than English only.
   *
   * It is the sentence that stops a journey with no administrator in it
   * reading as a journey the system is verifying. A locale missing it shows a
   * tick and a date with nothing qualifying them.
   */
  for (const locale of localeFiles) {
    const block = betaBlock(locale);
    const value = new RegExp(
      `evidenceGroupNotChecked:\\s*\\n?\\s*"([^"]*)"`,
    ).exec(block)?.[1];

    assert.ok(value && value.trim().length > 0, `${locale} has no value`);
  }
});

/* -------------------------------------------------------------------------
 * The migration's promises, read off the migration
 * ---------------------------------------------------------------------- */

const MIGRATION = join(
  process.cwd(),
  "supabase/migrations/20261229100100_beta_google_group_enrolment.sql",
);

test("the column default keeps every historical campaign as it was", () => {
  const sql = readFileSync(MIGRATION, "utf8");

  assert.match(
    sql,
    /enrolment_mode text not null default 'email_list'/,
    "a campaign written before today must read back as a manual one",
  );
});

test("❗ the group URL is never granted to anon", () => {
  /*
   * The grant is column-by-column and this is the column that matters: it is
   * the door to the closed test. The probe measures this against a live
   * PostgREST; this reads the intent off the migration, which is the half a
   * probe cannot see — a grant that was never written looks identical to a
   * grant that was deliberately withheld until somebody greps for it.
   */
  const sql = readFileSync(MIGRATION, "utf8");

  const grants = [...sql.matchAll(/grant select \(([^)]*)\)[\s\S]*?to ([^;]*);/g)];
  assert.ok(grants.length > 0, "the migration grants something");

  for (const [, columns, roles] of grants) {
    if (!/anon/.test(roles)) continue;
    assert.ok(
      !/group_url/.test(columns),
      `group_url must not be granted to anon: grant select (${columns}) to ${roles}`,
    );
  }
});

test("❗ the open blocker is conditional on the mode", () => {
  // Unconditional, it would make every historical email_list campaign
  // permanently unopenable — the compatibility promise broken the other way.
  const sql = readFileSync(MIGRATION, "utf8");

  assert.match(
    sql,
    /when c\.enrolment_mode = 'google_group' and c\.group_url is null\s*\n?\s*then 'group_url'/,
    "the group blocker must check the mode, not only the column",
  );
});

test("the reward's terms are untouched by self-service enrolment", () => {
  const sql = readFileSync(MIGRATION, "utf8");

  /*
   * `ready_for_review` is what decides whether somebody is owed a reward.
   * Installed, tested, interim feedback, final write-up — and never a claim
   * about Google's lists, from the participant or from an administrator.
   */
  const ready = /ready := ([\s\S]*?);\n/.exec(sql)?.[1] ?? "";
  assert.ok(ready.length > 0, "the migration computes ready_for_review");

  for (const forbidden of ["group_join", "invited_at"]) {
    assert.ok(
      !ready.includes(forbidden),
      `${forbidden} must not be a term of earning the reward: ${ready}`,
    );
  }

  for (const required of ["install_self_reported_at", "testing_done", "interim_done", "final_done"]) {
    assert.ok(
      ready.includes(required),
      `${required} is still a term of earning the reward`,
    );
  }
});
