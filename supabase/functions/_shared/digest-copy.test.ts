import assert from "node:assert/strict";
import { test } from "node:test";

import { digestCopy, digestCopyLocales, digestLines, renderDigest } from "./digest-copy.ts";
import { DIGEST_LOCALES, type DigestLocale } from "./digest.ts";

/**
 * What the digest says, and more importantly what it must never say.
 *
 *   npm test
 *
 * Email is the least private surface Eraya touches. It sits unencrypted in
 * somebody's inbox, is often synced to a work laptop, and is frequently read on
 * a screen somebody else can see. Eraya's members are divorced, separated and
 * widowed, and some have not told their families they are looking -- so an
 * email that discloses too much is a safety problem and not a privacy nicety.
 *
 * The prohibitions in `digest-copy.ts`'s header are asserted here rather than
 * remembered, because the next person to add a line to that file will not read
 * the header.
 */

const LOCALES = DIGEST_LOCALES as readonly DigestLocale[];
const KEYS = Object.keys(digestCopy("en")).sort();

// ---------------------------------------------------------------------------
// Six languages, and the same keys in each
// ---------------------------------------------------------------------------

test("every supported locale has copy", () => {
  assert.deepEqual([...digestCopyLocales], [...LOCALES]);
  assert.equal(LOCALES.length, 6);
});

test("all six locales carry exactly the same keys", () => {
  // The parity check `npm run i18n:check` gives packages/i18n. A missing key
  // here would render as `undefined` inside somebody's email.
  for (const locale of LOCALES) {
    assert.deepEqual(Object.keys(digestCopy(locale)).sort(), KEYS, `${locale} key set`);
  }
});

test("no string is empty, and none is left as an English placeholder", () => {
  for (const locale of LOCALES) {
    const copy = digestCopy(locale) as Record<string, string>;
    for (const key of KEYS) {
      assert.equal(typeof copy[key], "string", `${locale}.${key} must be a string`);
      assert.ok(copy[key].trim().length > 0, `${locale}.${key} must not be empty`);
    }
  }
});

test("the five translations are not silently English", () => {
  const en = digestCopy("en") as Record<string, string>;
  for (const locale of LOCALES.filter((l) => l !== "en")) {
    const copy = digestCopy(locale) as Record<string, string>;
    // `signature` is the brand name and is identical on purpose.
    const translated = KEYS.filter((k) => k !== "signature").filter((k) => copy[k] !== en[k]);
    assert.ok(
      translated.length >= KEYS.length - 2,
      `${locale} looks mostly untranslated (${translated.length} of ${KEYS.length - 1})`,
    );
  }
});

test("a plural string keeps its placeholder, so a count can be put in it", () => {
  for (const locale of LOCALES) {
    const copy = digestCopy(locale);
    for (const key of ["interestMany", "matchMany", "unreadMany"] as const) {
      assert.ok(copy[key].includes("{count}"), `${locale}.${key} needs {count}`);
    }
  }
});

test("an unknown locale falls back to English instead of throwing", () => {
  assert.equal(digestCopy("fr" as DigestLocale).subject, digestCopy("en").subject);
});

// ---------------------------------------------------------------------------
// The lines, and the counts in them
// ---------------------------------------------------------------------------

test("a zero contributes no line", () => {
  assert.deepEqual(digestLines("en", { interests: 0, matches: 0, unread: 0 }), []);
});

test("one of each produces three lines, in a stable order", () => {
  const lines = digestLines("en", { interests: 1, matches: 1, unread: 1 });
  assert.equal(lines.length, 3);
  assert.match(lines[0], /interested in getting to know you/);
  assert.match(lines[1], /new connection/);
  assert.match(lines[2], /waiting for your reply/);
});

test("singular and plural are different sentences, not an (s) suffix", () => {
  for (const locale of LOCALES) {
    const one = digestLines(locale, { interests: 1, matches: 0, unread: 0 })[0];
    const many = digestLines(locale, { interests: 2, matches: 0, unread: 0 })[0];
    assert.notEqual(one, many, `${locale} must not use one sentence for both`);
    assert.ok(!many.includes("{count}"), `${locale} must fill {count}`);
  }
});

test("❗ the count reported is the count given, never rounded or softened", () => {
  for (const n of [2, 3, 7, 12, 183]) {
    const line = digestLines("en", { interests: n, matches: 0, unread: 0 })[0];
    assert.ok(line.includes(String(n)), `${n} must appear verbatim`);
  }
});

test("a count is never inflated across kinds", () => {
  // Three interests and two matches is not "five things". Each line carries its
  // own number, because a member arriving to find three is owed three.
  const lines = digestLines("en", { interests: 3, matches: 2, unread: 0 });
  assert.ok(lines[0].includes("3"));
  assert.ok(lines[1].includes("2"));
  assert.ok(!lines.join(" ").includes("5"));
});

// ---------------------------------------------------------------------------
// What must never be in the email
// ---------------------------------------------------------------------------

const RENDERED = LOCALES.map((locale) =>
  renderDigest(
    locale,
    { interests: 3, matches: 1, unread: 2 },
    "https://eraya.app",
    "https://eraya.app/unsubscribe?token=abc",
  ),
);

test("no image, no tracking pixel, no remote asset of any kind", () => {
  for (const email of RENDERED) {
    assert.ok(!/<img/i.test(email.html), "no image tags");
    assert.ok(!/background-image/i.test(email.html), "no CSS images");
    assert.ok(!/<style/i.test(email.html), "inline styles only");
    assert.ok(!/<script/i.test(email.html), "never a script");
    // The only external host any link may point at is eraya.app.
    const hosts = [...email.html.matchAll(/https?:\/\/([^/"'\s)]+)/g)].map((m) => m[1]);
    for (const host of hosts) {
      assert.equal(host, "eraya.app", `unexpected host ${host}`);
    }
  }
});

test("❗ the subject names no number and no person", () => {
  for (const email of RENDERED) {
    assert.ok(!/\d/.test(email.subject), `subject must carry no digit: ${email.subject}`);
    assert.ok(email.subject.length > 0 && email.subject.length < 120);
  }
  // Visible in a notification shade without the mail being opened, so it says
  // only that something is waiting.
  assert.equal(renderDigest("en", { interests: 9, matches: 0, unread: 0 }, "https://eraya.app", "https://eraya.app/u").subject,
    "There is something waiting on Eraya");
});

test("nothing promotional, and no price", () => {
  for (const email of RENDERED) {
    const body = `${email.subject} ${email.text} ${email.html}`;
    for (const word of ["Premium", "premium", "₹", "upgrade", "Upgrade", "offer", "discount", "subscribe now"]) {
      assert.ok(!body.includes(word), `must not mention ${word}`);
    }
  }
});

test("no relationship status, city, religion, gender or age", () => {
  for (const email of RENDERED) {
    const body = `${email.subject} ${email.text} ${email.html}`.toLowerCase();
    for (const word of ["divorced", "separated", "widowed", "hindu", "muslim", "christian", "woman", "man", "years old"]) {
      assert.ok(!body.includes(word), `must not mention ${word}`);
    }
  }
});

test("the text and the HTML say the same things", () => {
  // A mail client with images off is a normal case here, not a degraded one, so
  // the plain part must not be a lesser email.
  for (const [i, email] of RENDERED.entries()) {
    const lines = digestLines(LOCALES[i], { interests: 3, matches: 1, unread: 2 });
    for (const line of lines) {
      assert.ok(email.text.includes(line), `text missing a line in ${LOCALES[i]}`);
    }
  }
});

test("every email carries a working unsubscribe link and says why it arrived", () => {
  for (const [i, email] of RENDERED.entries()) {
    const copy = digestCopy(LOCALES[i]);
    assert.ok(email.text.includes("https://eraya.app/unsubscribe?token=abc"));
    assert.ok(email.html.includes("https://eraya.app/unsubscribe?token=abc"));
    assert.ok(email.text.includes(copy.why), "must say why it arrived");
    assert.ok(email.text.includes(copy.unsubscribe));
  }
});

test("the call to action points at the official site", () => {
  for (const email of RENDERED) {
    assert.ok(email.text.includes("https://eraya.app/home"));
    assert.ok(email.html.includes("https://eraya.app/home"));
  }
});

test("a trailing slash on the site url does not produce a double slash", () => {
  const email = renderDigest("en", { interests: 1, matches: 0, unread: 0 }, "https://eraya.app/", "https://eraya.app/u");
  assert.ok(email.text.includes("https://eraya.app/home"));
  assert.ok(!email.text.includes("eraya.app//home"));
});

test("the privacy line is present, because an interest is not disclosed", () => {
  for (const [i, email] of RENDERED.entries()) {
    assert.ok(email.text.includes(digestCopy(LOCALES[i]).privacy));
  }
});

test("html is escaped, so a token can never break the markup", () => {
  const email = renderDigest(
    "en",
    { interests: 1, matches: 0, unread: 0 },
    "https://eraya.app",
    'https://eraya.app/unsubscribe?token=a"><script>x</script>',
  );
  assert.ok(!email.html.includes("<script>"));
  assert.ok(email.html.includes("&quot;"));
});
