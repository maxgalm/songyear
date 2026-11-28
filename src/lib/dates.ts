/**
 * Parsing for MusicBrainz partial dates: "YYYY", "YYYY-MM", "YYYY-MM-DD".
 * Anything else (empty, missing, "????", malformed) parses to null and never throws.
 */
export interface PartialDate {
  year: number;
  month: number | null;
  day: number | null;
  /** The original string, trimmed. */
  raw: string;
}

const DATE_RE = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/;

export function parsePartialDate(input: unknown): PartialDate | null {
  if (typeof input !== "string") return null;
  const raw = input.trim();
  const m = DATE_RE.exec(raw);
  if (!m) return null;
  const year = Number(m[1]);
  if (year < 1000) return null; // "0000" and similar placeholders
  let month: number | null = m[2] ? Number(m[2]) : null;
  let day: number | null = m[3] ? Number(m[3]) : null;
  // An impossible month/day doesn't invalidate a known year; just drop the extra precision.
  if (month !== null && (month < 1 || month > 12)) {
    month = null;
    day = null;
  }
  if (day !== null && (day < 1 || day > 31)) day = null;
  return { year, month, day, raw };
}

export function parseYear(input: unknown): number | null {
  return parsePartialDate(input)?.year ?? null;
}

/** Negative if a is earlier. Unknown month/day sort after known ones in the same year. */
export function comparePartialDates(a: PartialDate, b: PartialDate): number {
  return (
    a.year - b.year ||
    (a.month ?? 13) - (b.month ?? 13) ||
    (a.day ?? 32) - (b.day ?? 32)
  );
}

/** The earliest valid date among the inputs, or null if none parse. */
export function earliestDate(inputs: Iterable<unknown>): PartialDate | null {
  let best: PartialDate | null = null;
  for (const input of inputs) {
    const d = parsePartialDate(input);
    if (d && (!best || comparePartialDates(d, best) < 0)) best = d;
  }
  return best;
}
