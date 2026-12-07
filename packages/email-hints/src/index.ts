/**
 * Noticing a mistyped email address, without ever correcting one.
 *
 * ---------------------------------------------------------------------------
 * Why this exists, measured
 * ---------------------------------------------------------------------------
 * Email signups convert at 55.6% against Google's 89.1% -- 34 points worse, and
 * 19 of the 26 accounts that never finished onboarding came in by email. 10
 * addresses were never confirmed; **6 of those 10 hard-bounced**, which means
 * the address does not exist. Six people typed something, got a confirmation
 * screen, and waited for an email that was already undeliverable when it was
 * sent.
 *
 * Nothing in the product noticed. Nothing could: the only check was that the
 * string had an `@` and a dot in it, and `rahul@gmial.com` passes that.
 *
 * ---------------------------------------------------------------------------
 * ❗ It suggests. It never corrects.
 * ---------------------------------------------------------------------------
 * This returns a suggestion and the caller must put it in front of the member
 * and wait. No silent rewrite, no "we fixed it for you", no pre-filled
 * replacement -- because the one thing worse than sending a code to the wrong
 * address is sending it to an address the member never typed and cannot see.
 *
 * Somebody really does own `rahul@gmil.com`. A product that quietly redirects
 * their sign-in to Gmail has locked them out of their own account and told them
 * nothing. So the shape of this is deliberately a question, and both clients
 * render it as two buttons: the suggestion, and what they actually typed.
 *
 * ---------------------------------------------------------------------------
 * And it says nothing about accounts
 * ---------------------------------------------------------------------------
 * ❗ Everything here is a pure string function over a hardcoded list. It makes
 * no network call, reads no table, and cannot ask whether an address is
 * registered, confirmed, bounced or suppressed. That is a hard constraint
 * rather than an implementation detail: this runs before anybody is
 * authenticated, so an answer that varied with what Eraya knows about an
 * address would be an account-existence oracle for anyone who could type.
 *
 * `20261201100100` records 6 hard-bounced addresses. None of them is reachable
 * from here, and none of them should be.
 */

/**
 * The providers Eraya's members actually use, plus the Indian ones.
 *
 * Not a list of every mail host on earth -- it does not need to be. A domain
 * that is not near-identical to one of these gets no suggestion at all, which
 * is the correct behaviour for a company address, a university one, or a host
 * nobody here has heard of. The cost of an absent suggestion is zero; the cost
 * of a wrong one is a member being pointed at somebody else's inbox.
 */
export const KNOWN_DOMAINS: readonly string[] = [
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.in",
  "yahoo.co.in",
  "outlook.com",
  "outlook.in",
  "hotmail.com",
  "hotmail.co.uk",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "aol.com",
  "mail.com",
  "rediffmail.com",
  "protonmail.com",
  "proton.me",
  "zoho.com",
  "zohomail.com",
] as const;

/**
 * Typos too far from their target for the distance check to reach safely.
 *
 * Each of these is two or more edits away, which is a threshold wide enough to
 * produce false positives if applied generally -- `mail.ru` is two edits from
 * `mail.com` and is a real host with real users. So the ones worth catching are
 * named individually instead, and every entry is a string that has no plausible
 * owner.
 */
const EXPLICIT_TYPOS: Readonly<Record<string, string>> = {
  "gmai.con": "gmail.com",
  "gmial.con": "gmail.com",
  "gmil.con": "gmail.com",
  "gmaill.con": "gmail.com",
  "yaho.co": "yahoo.com",
  "yahooo.co": "yahoo.com",
  "hotmai.co": "hotmail.com",
  "hotmial.con": "hotmail.com",
  "outlok.co": "outlook.com",
  "outlook.con": "outlook.com",
  "iclou.co": "icloud.com",
  "rediff.com": "rediffmail.com",
};

/**
 * Strings that are `com` typed badly, and are not suffixes anybody owns.
 *
 * Every one of these is either not a real suffix at all (`con`, `comm`, `cmo`)
 * or is one whose use as a mail domain is vanishingly rare next to the typo it
 * resembles (`co`, `cm`, `om`). A member on a genuine `.co` address is asked a
 * question they can decline in one tap; a member who typed `gmail.co` and is
 * asked nothing waits for an email that never arrives.
 *
 * ❗ `cn`, `ru`, `in`, `uk` and every other country suffix are deliberately
 * absent. See `suggestEmailCorrection` for what their presence here would cost.
 */
const COM_LOOKALIKES: ReadonlySet<string> = new Set([
  "co",
  "cm",
  "om",
  "con",
  "comm",
  "coom",
  "cpm",
  "cim",
  "cmo",
  "ocm",
  "vom",
  "xom",
  "c0m",
  "copm",
  "coim",
]);

/**
 * Damerau-Levenshtein, bounded.
 *
 * Damerau rather than plain Levenshtein because a transposition is the single
 * commonest typing mistake and plain Levenshtein charges two for it -- `gmial`
 * and `gamil` are both one adjacent swap from `gmail` and would otherwise sit
 * outside a threshold of one, which is where almost all the value is.
 *
 * Bounded so a long corporate domain is rejected after a few cells rather than
 * filling a 40x12 matrix to prove what the length difference already said.
 */
function withinDistance(a: string, b: string, limit: number): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > limit) return false;

  const rows = a.length + 1;
  const cols = b.length + 1;
  // One flat array rather than nested ones: three rows are needed at a time
  // (Damerau looks two back) and the whole table is at most a few hundred cells.
  const d: number[] = new Array(rows * cols).fill(0);
  const at = (i: number, j: number) => d[i * cols + j] as number;
  const set = (i: number, j: number, value: number) => {
    d[i * cols + j] = value;
  };

  for (let i = 0; i < rows; i += 1) set(i, 0, i);
  for (let j = 0; j < cols; j += 1) set(0, j, j);

  for (let i = 1; i < rows; i += 1) {
    let best = Infinity;
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(
        at(i - 1, j) + 1,
        at(i, j - 1) + 1,
        at(i - 1, j - 1) + cost,
      );
      if (
        i > 1 &&
        j > 1 &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1]
      ) {
        value = Math.min(value, at(i - 2, j - 2) + 1);
      }
      set(i, j, value);
      best = Math.min(best, value);
    }
    // Every path through this row already costs more than the limit, so no
    // completion of it can come back under.
    if (best > limit) return false;
  }

  return at(rows - 1, cols - 1) <= limit;
}

export type EmailSuggestion = {
  /** Exactly what the member typed, trimmed and lowercased. */
  typed: string;
  /** What to offer them. Never applied without their say-so. */
  suggestion: string;
};

/**
 * Split on the LAST `@`, which is what every mail system does.
 *
 * `a@b@gmail.com` is not a valid address, but it is a thing people type, and
 * splitting on the first `@` would hand back a domain of `b@gmail.com` and then
 * suggest nothing. Splitting last gets the intent.
 */
function parts(address: string): { local: string; domain: string } | null {
  const at = address.lastIndexOf("@");
  if (at <= 0 || at === address.length - 1) return null;
  return { local: address.slice(0, at), domain: address.slice(at + 1) };
}

/**
 * A likely correction for an address, or null when there is nothing to say.
 *
 * Null is the common and preferred answer. It is returned for a domain that is
 * already known, for anything that is not close to a known domain, and for
 * anything that does not parse -- in every one of those cases the member is
 * shown no question at all and the address they typed is used exactly as typed.
 */
export function suggestEmailCorrection(
  address: string,
): EmailSuggestion | null {
  const typed = address.trim().toLowerCase();
  const split = parts(typed);
  if (!split) return null;

  const { local, domain } = split;

  /*
   * ❗ A known domain ends it. No distance is computed and no suggestion is
   * ever produced for an address that is already spelled like a real provider,
   * which is what stops this nagging the 92 members who typed `gmail.com`
   * correctly.
   */
  if (KNOWN_DOMAINS.includes(domain)) return null;

  const explicit = EXPLICIT_TYPOS[domain];
  if (explicit) return { typed, suggestion: `${local}@${explicit}` };

  /*
   * A trailing dot, a leading dot or a doubled dot is a slip rather than a
   * different host, and it is worth catching before the distance check because
   * the cleaned-up version is frequently an exact known domain.
   */
  const tidied = domain.replace(/\.{2,}/g, ".").replace(/^\.|\.$/g, "");
  if (tidied !== domain && KNOWN_DOMAINS.includes(tidied)) {
    return { typed, suggestion: `${local}@${tidied}` };
  }

  /*
   * Domains shorter than five characters are skipped: at that length one edit
   * is most of the string, so `qq.cn` would be offered `me.com`.
   */
  if (domain.length < 5) return null;

  /*
   * ❗ The last label is normalised first, and then NEVER changed again.
   *
   * This is the rule the first version of this file got wrong, and the unit
   * test is what found it. A plain one-edit search over the whole domain offers
   * `yahoo.in` for `yahoo.cn` -- a real Yahoo domain, one edit from another
   * real Yahoo domain, and a question that would send a Chinese member's
   * sign-in code to an Indian mailbox if they said yes.
   *
   * So a country suffix is treated as load-bearing: a suggestion may differ
   * from what was typed in the name of the provider, never in the country. The
   * one exception is the handful of strings below, which are not country
   * suffixes at all -- they are `com` typed badly, and `gmail.co` is
   * overwhelmingly a dropped `m` rather than a Colombian address.
   */
  const labels = tidied.split(".");
  const lastIndex = labels.length - 1;
  if (COM_LOOKALIKES.has(labels[lastIndex] as string)) {
    labels[lastIndex] = "com";
  }
  const normalised = labels.join(".");
  if (normalised !== domain && KNOWN_DOMAINS.includes(normalised)) {
    return { typed, suggestion: `${local}@${normalised}` };
  }

  /*
   * One edit, and only one, against the domains that share this suffix.
   *
   * Two would catch more typos and would also catch real hosts -- `mail.ru` is
   * two edits from `mail.com` and belongs to somebody. The few worth having at
   * two edits are named in EXPLICIT_TYPOS instead, where each can be judged on
   * its own.
   */
  const suffix = labels[lastIndex] as string;

  for (const known of KNOWN_DOMAINS) {
    if (!known.endsWith(`.${suffix}`)) continue;
    if (withinDistance(normalised, known, 1)) {
      return { typed, suggestion: `${local}@${known}` };
    }
  }

  return null;
}

/**
 * Whether a string is worth trying to send to at all.
 *
 * Deliberately as forgiving as the check it replaces -- Supabase creates the
 * account on first sign-in, so an unfamiliar address is somebody new rather
 * than a rejection, and a validator strict enough to be interesting would
 * eventually refuse a real address. The two things added are the ones that are
 * never anything but a mistake: whitespace inside the address, and a domain
 * with no dot in it.
 */
export function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}
