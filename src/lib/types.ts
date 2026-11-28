/** Shapes returned by SongYear's own API. */

export interface SearchSuggestion {
  /** Recording MBID */
  id: string;
  title: string;
  /** Full artist credit string, e.g. "Queen & David Bowie" */
  artist: string;
  /** Earliest resolved 4-digit year, or null */
  releaseYear: number | null;
  /** Title of the release the year came from (context only) */
  releaseTitle?: string;
  /** MBID of that release, so the detail view can show the same edition */
  releaseId?: string;
  disambiguation?: string;
}

export interface SearchResponse {
  query: string;
  results: SearchSuggestion[];
  cached: boolean;
}

export interface EditionInfo {
  releaseId: string;
  releaseTitle: string;
  date: string | null;
  year: number | null;
  country: string | null;
  status: string | null;
  /** true when this edition's year is later than the earliest known year */
  differsFromEarliest: boolean;
}

export interface SongDetail {
  id: string;
  title: string;
  artist: string;
  disambiguation?: string;
  lengthMs: number | null;
  /** The year to show: earliestYear, else the edition year, else null */
  year: number | null;
  /** Earliest valid year across the recording, its releases and their release groups */
  earliestYear: number | null;
  /** Full earliest partial date string, e.g. "1975-10-31" or "1975" */
  earliestDate: string | null;
  /** Title of the release or release group the earliest date came from */
  earliestSource: string | null;
  /** The specific release the user picked (if any and if it is on this recording) */
  edition: EditionInfo | null;
  releaseCount: number;
}

export interface SongResponse {
  song: SongDetail;
  cached: boolean;
}

export interface ApiErrorBody {
  error: string;
  code: "bad_request" | "not_found" | "rate_limited" | "upstream_error" | "internal";
  retryAfterSeconds?: number;
}
