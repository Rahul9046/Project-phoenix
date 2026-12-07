import assert from "node:assert/strict";
import { test } from "node:test";

import {
  KNOWN_DOMAINS,
  looksLikeEmail,
  suggestEmailCorrection,
} from "./index.ts";

/**
 * What it must catch, and -- far more important -- what it must leave alone.
 *
 * A false positive here is not a cosmetic annoyance. It is a question put to
 * somebody about an address that is already correct, and if they say yes to it
 * their sign-in code goes to a stranger. So the second half of this file is
 * longer than the first: every real address that must get no suggestion.
 */

const suggestionFor = (address: string) =>
  suggestEmailCorrection(address)?.suggestion ?? null;

// ---------------------------------------------------------------------------
// The typos. Six real addresses in production hard-bounced.
// ---------------------------------------------------------------------------

test("a missing letter in the domain", () => {
  assert.equal(suggestionFor("rahul@gmai.com"), "rahul@gmail.com");
  assert.equal(suggestionFor("rahul@gmil.com"), "rahul@gmail.com");
  assert.equal(suggestionFor("rahul@hotmai.com"), "rahul@hotmail.com");
});

test("an adjacent swap, which plain Levenshtein would charge two for", () => {
  assert.equal(suggestionFor("rahul@gmial.com"), "rahul@gmail.com");
  assert.equal(suggestionFor("rahul@gamil.com"), "rahul@gmail.com");
  assert.equal(suggestionFor("rahul@yahoo.cmo"), "rahul@yahoo.com");
});

test("a wrong letter", () => {
  assert.equal(suggestionFor("rahul@gnail.com"), "rahul@gmail.com");
  assert.equal(suggestionFor("rahul@gmail.con"), "rahul@gmail.com");
  assert.equal(suggestionFor("rahul@outlool.com"), "rahul@outlook.com");
});

test("a truncated or doubled suffix", () => {
  assert.equal(suggestionFor("rahul@gmail.co"), "rahul@gmail.com");
  assert.equal(suggestionFor("rahul@gmail.comm"), "rahul@gmail.com");
  assert.equal(suggestionFor("rahul@yahooo.com"), "rahul@yahoo.com");
});

test("dots in the wrong places", () => {
  assert.equal(suggestionFor("rahul@gmail..com"), "rahul@gmail.com");
  assert.equal(suggestionFor("rahul@gmail.com."), "rahul@gmail.com");
  assert.equal(suggestionFor("rahul@.gmail.com"), "rahul@gmail.com");
});

test("the named two-edit typos", () => {
  assert.equal(suggestionFor("rahul@gmai.con"), "rahul@gmail.com");
  assert.equal(suggestionFor("rahul@outlook.con"), "rahul@outlook.com");
  // Rediff's mail domain is `rediffmail.com`; `rediff.com` is the portal, and
  // people put it in an email address constantly.
  assert.equal(suggestionFor("rahul@rediff.com"), "rahul@rediffmail.com");
});

test("the local part is carried across untouched, dots and plus included", () => {
  assert.equal(
    suggestionFor("rahul.das+eraya@gmial.com"),
    "rahul.das+eraya@gmail.com",
  );
});

test("what the member typed is reported back alongside the suggestion", () => {
  const hint = suggestEmailCorrection("  Rahul@GMIAL.com ");
  assert.equal(hint?.typed, "rahul@gmial.com");
  assert.equal(hint?.suggestion, "rahul@gmail.com");
});

// ---------------------------------------------------------------------------
// ❗ What must never be questioned
// ---------------------------------------------------------------------------

test("every known domain is left alone", () => {
  for (const domain of KNOWN_DOMAINS) {
    assert.equal(
      suggestEmailCorrection(`rahul@${domain}`),
      null,
      `${domain} is a real provider and must never be queried`,
    );
  }
});

test("a company, university or self-hosted domain gets no suggestion", () => {
  for (const address of [
    "rahul@eraya.app",
    "rahul@phoenixorigins.in",
    "someone@iitb.ac.in",
    "someone@tcs.com",
    "someone@infosys.com",
    "someone@nic.in",
    "someone@gov.in",
    "someone@sbi.co.in",
  ]) {
    assert.equal(suggestEmailCorrection(address), null, address);
  }
});

test("real hosts that sit two edits from the list are not touched", () => {
  /*
   * This is the reason the threshold is one edit and the two-edit cases are
   * named individually. Each of these belongs to somebody.
   */
  for (const address of [
    "someone@mail.ru",
    "someone@yahoo.cn",
    "someone@qq.com",
    "someone@163.com",
    "someone@gmx.com",
    "someone@mail.ee",
  ]) {
    assert.equal(suggestEmailCorrection(address), null, address);
  }
});

test("a very short domain is never offered a replacement", () => {
  // One edit is most of the string at this length, so `me.com` would be
  // proposed for anything of the same shape.
  assert.equal(suggestEmailCorrection("someone@qq.cn"), null);
  assert.equal(suggestEmailCorrection("someone@a.io"), null);
});

test("nonsense parses to no suggestion rather than to a crash", () => {
  for (const value of [
    "",
    "   ",
    "@",
    "@gmail.com",
    "rahul@",
    "rahul",
    "rahul@@",
    "a@b",
  ]) {
    assert.equal(suggestEmailCorrection(value), null, JSON.stringify(value));
  }
});

test("a double-at address is split on the last one, which is what mail does", () => {
  assert.equal(suggestionFor("a@b@gmial.com"), "a@b@gmail.com");
});

// ---------------------------------------------------------------------------
// It knows nothing about accounts, and that is structural
// ---------------------------------------------------------------------------

test("the same address always answers the same, whoever owns it", () => {
  /*
   * ❗ The guard against this becoming an account-existence oracle. The module
   * is a pure function of its argument: two calls cannot differ, so no caller
   * can learn from it whether an address is registered, confirmed or on the
   * suppression list.
   */
  const first = suggestEmailCorrection("rahul@gmial.com");
  const second = suggestEmailCorrection("rahul@gmial.com");
  assert.deepEqual(first, second);
  assert.equal(suggestEmailCorrection("rahuld707@gmail.com"), null);
});

// ---------------------------------------------------------------------------
// The shape check stays as forgiving as the one it replaces
// ---------------------------------------------------------------------------

test("looksLikeEmail accepts anything plausible and refuses only the impossible", () => {
  assert.equal(looksLikeEmail("someone@eraya.app"), true);
  assert.equal(looksLikeEmail("  someone@eraya.app  "), true);
  assert.equal(looksLikeEmail("a+b.c@sub.domain.co.in"), true);

  assert.equal(looksLikeEmail("someone"), false);
  assert.equal(looksLikeEmail("someone@localhost"), false);
  assert.equal(looksLikeEmail("some one@eraya.app"), false);
  assert.equal(looksLikeEmail("someone@eraya app"), false);
});
