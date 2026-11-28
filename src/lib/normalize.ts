import { parsePartialDate, comparePartialDates, type PartialDate } from "./dates";
import type { MbArtistCredit, MbRecording, MbRelease } from "./musicbrainz";
import type { SearchSuggestion, SongDetail, EditionInfo } from "./types";

export function artistCreditString(credits: MbArtistCredit[] | undefined): string {
  if (!credits || credits.length === 0) return "Unknown artist";
  return credits.map((c) => c.name + (c.joinphrase ?? "")).join("").trim();
}

const LUCENE_SPECIAL = /[+\-&|!(){}[\]^"~*?:\\/]/g;
const HAS_WORD_CHAR = /[\p{L}\p{N}]/u;
export const MAX_QUERY_LENGTH = 120;
const MAX_TERMS = 10;

/** Lowercased, Lucene-escaped words; tokens with no letters or digits (like "-" or "&") are dropped. */
function toTerms(input: string): string[] {
  return input
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => HAS_WORD_CHAR.test(w))
    .slice(0, MAX_TERMS)
    .map((w) => w.replace(LUCENE_SPECIAL, "\\$&"));
}

/** `field:(w)` for each word, ANDed; the last word also matches as a prefix when `prefixLast`. */
function allIn(fields: string[], terms: string[], prefixLast: boolean): string {
  return terms
    .map((t, i) => {
      const value = prefixLast && i === terms.length - 1 && t.length >= 2 ? `(${t} OR ${t}*)` : t;
      const parts = fields.map((f) => `${f}:${value}`);
      return parts.length === 1 ? parts[0] : `(${parts.join(" OR ")})`;
    })
    .join(" AND ");
}

/**
 * Turn what the user typed into a MusicBrainz recording-search Lucene query.
 *
 * - Every word must appear in the song title or the artist credit, so
 *   "bohemian rhapsody queen" works, and the last word also matches as a prefix
 *   so results appear while the user is still typing ("bohemian rhap").
 * - "<title> by <artist>" is also tried as an explicit split, so "hello by adele"
 *   works while "stand by me" still matches the title.
 * - Exact title phrase and title-only matches are boosted above artist matches.
 */
export function buildSearchQuery(input: string): string {
  const text = input.slice(0, MAX_QUERY_LENGTH);
  const terms = toTerms(text);
  if (terms.length === 0) return "";

  const clauses = [
    `recording:"${terms.join(" ")}"^4`,
    `(${allIn(["recording"], terms, true)})^2`,
    `(${allIn(["recording", "artist"], terms, true)})`,
  ];

  const by = text.toLowerCase().lastIndexOf(" by ");
  if (by > 0) {
    const titleTerms = toTerms(text.slice(0, by));
    const artistTerms = toTerms(text.slice(by + 4));
    if (titleTerms.length && artistTerms.length) {
      clauses.push(`(${allIn(["recording"], titleTerms, false)} AND ${allIn(["artist"], artistTerms, true)})^3`);
    }
  }
  return clauses.join(" OR ");
}

function earliestRelease(releases: MbRelease[] | undefined): { release: MbRelease; date: PartialDate } | null {
  let best: { release: MbRelease; date: PartialDate } | null = null;
  for (const r of releases ?? []) {
    const d = parsePartialDate(r.date);
    if (d && (!best || comparePartialDates(d, best.date) < 0)) best = { release: r, date: d };
  }
  return best;
}

export function normalizeSearchResult(rec: MbRecording): SearchSuggestion {
  const er = earliestRelease(rec.releases);
  const firstDate = parsePartialDate(rec["first-release-date"]);
  let year: number | null = firstDate?.year ?? er?.date.year ?? null;
  if (firstDate && er && er.date.year < firstDate.year) year = er.date.year;
  const contextRelease = er?.release ?? rec.releases?.[0];
  return {
    id: rec.id,
    title: rec.title,
    artist: artistCreditString(rec["artist-credit"]),
    releaseYear: year,
    releaseTitle: contextRelease?.title,
    releaseId: contextRelease?.id,
    ...(rec.disambiguation ? { disambiguation: rec.disambiguation } : {}),
  };
}

/**
 * Normalize, then collapse duplicates (the same title by the same credit, e.g. many
 * remasters of one song) keeping the earliest year. Order follows MusicBrainz score.
 */
export function normalizeSearchResults(recs: MbRecording[], max = 8): SearchSuggestion[] {
  const byKey = new Map<string, SearchSuggestion>();
  for (const rec of recs) {
    if (rec.video) continue;
    const s = normalizeSearchResult(rec);
    const key = `${s.title.toLowerCase()}\u0000${s.artist.toLowerCase()}\u0000${s.disambiguation ?? ""}`;
    const prev = byKey.get(key);
    if (!prev) byKey.set(key, s);
    else if (s.releaseYear !== null && (prev.releaseYear === null || s.releaseYear < prev.releaseYear)) {
      byKey.set(key, s); // Map keeps the original insertion position
    }
  }
  return [...byKey.values()].slice(0, max);
}

export function normalizeSongDetail(rec: MbRecording, matchedReleaseId?: string | null): SongDetail {
  type Candidate = { date: PartialDate; source: string };
  const candidates: Candidate[] = [];
  const push = (raw: string | undefined, source: string) => {
    const d = parsePartialDate(raw);
    if (d) candidates.push({ date: d, source });
  };
  // The recording-level date has no single source release, so it carries no label.
  push(rec["first-release-date"], "");
  for (const r of rec.releases ?? []) {
    push(r.date, r.title);
    push(r["release-group"]?.["first-release-date"], r["release-group"]?.title ?? r.title);
  }
  let earliest: Candidate | null = null;
  for (const c of candidates) {
    if (!earliest || comparePartialDates(c.date, earliest.date) < 0) earliest = c;
  }
  const earliestYear = earliest?.date.year ?? null;

  let edition: EditionInfo | null = null;
  const matched = matchedReleaseId ? rec.releases?.find((r) => r.id === matchedReleaseId) : undefined;
  if (matched) {
    const d = parsePartialDate(matched.date);
    edition = {
      releaseId: matched.id,
      releaseTitle: matched.title,
      date: d?.raw ?? null,
      year: d?.year ?? null,
      country: matched.country ?? null,
      status: matched.status ?? null,
      differsFromEarliest: d !== null && earliestYear !== null && d.year !== earliestYear,
    };
  }

  return {
    id: rec.id,
    title: rec.title,
    artist: artistCreditString(rec["artist-credit"]),
    ...(rec.disambiguation ? { disambiguation: rec.disambiguation } : {}),
    lengthMs: rec.length ?? null,
    year: earliestYear ?? edition?.year ?? null,
    earliestYear,
    earliestDate: earliest?.date.raw ?? null,
    earliestSource: earliest?.source || null,
    edition,
    releaseCount: rec.releases?.length ?? 0,
  };
}

