/**
 * Dates, in the one timezone this campaign happens in.
 *
 * Every instant in the beta tables is a `timestamptz`, so the value that
 * reaches here is unambiguous and the only question is which clock to show it
 * on. That is Asia/Kolkata, always, for everybody: the programme is India-only,
 * the Play store is the Indian one, and a deadline rendered on the reader's
 * own device clock would tell somebody on a laptop still set to UTC that they
 * had five and a half hours longer than they do.
 *
 * `en-IN` rather than the reader's locale, and the digits are Western in every
 * language -- the same decision `@eraya/i18n` records for prices and counts.
 * The month name is the one English word in an otherwise translated line,
 * which is the trade: a date somebody can read unambiguously beats a date
 * rendered in a script whose numerals the product does not use anywhere else.
 */

const ZONE = "Asia/Kolkata";

const DAY: Intl.DateTimeFormatOptions = {
  timeZone: ZONE,
  day: "numeric",
  month: "long",
  year: "numeric",
};

const DAY_SHORT: Intl.DateTimeFormatOptions = {
  timeZone: ZONE,
  day: "numeric",
  month: "short",
  year: "numeric",
};

const DAY_AND_TIME: Intl.DateTimeFormatOptions = {
  ...DAY_SHORT,
  hour: "numeric",
  minute: "2-digit",
};

function parse(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function istDate(value: string | null | undefined): string {
  const date = parse(value);
  return date ? date.toLocaleDateString("en-IN", DAY) : "—";
}

export function istShort(value: string | null | undefined): string {
  const date = parse(value);
  return date ? date.toLocaleDateString("en-IN", DAY_SHORT) : "—";
}

export function istDateTime(value: string | null | undefined): string {
  const date = parse(value);
  return date ? date.toLocaleString("en-IN", DAY_AND_TIME) : "—";
}

/**
 * A `date` column, which is already an Indian calendar day.
 *
 * Not run through the formatters above, and the difference matters.
 * `testing_started_on` is a bare `2027-01-05` with no time in it; `new Date()`
 * reads that as UTC midnight, and converting UTC midnight to Asia/Kolkata
 * moves it forward five and a half hours -- which happens to stay on the same
 * day, until somebody changes the format to include a time and discovers the
 * dashboard says testing began at half past five in the morning.
 */
export function istCalendarDay(value: string | null | undefined): string {
  if (!value) return "—";
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return value;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}
