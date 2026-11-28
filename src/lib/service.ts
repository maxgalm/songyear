import { TTLCache } from "./cache";
import { getConfig } from "./config";
import { MusicBrainzClient, type MbRecording } from "./musicbrainz";
import { buildSearchQuery, normalizeSearchResults, normalizeSongDetail } from "./normalize";
import { RateLimitedQueue } from "./rateLimiter";
import type { SearchSuggestion, SongDetail } from "./types";

export const MIN_QUERY_LENGTH = 2;
const MB_SEARCH_LIMIT = 25;
const MBID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isMbid(value: string): boolean {
  return MBID_RE.test(value);
}

export function normalizeQuery(q: string | null | undefined): string {
  return (q ?? "").trim().replace(/\s+/g, " ");
}

export interface SongYearServiceDeps {
  client: MusicBrainzClient;
  queue: RateLimitedQueue;
  searchCache: TTLCache<SearchSuggestion[]>;
  /** Raw recording lookups; the edition is applied per request so one entry serves every edition. */
  songCache: TTLCache<MbRecording>;
}

export class SongYearService {
  constructor(readonly deps: SongYearServiceDeps) {}

  async search(
    rawQuery: string | null,
    signal?: AbortSignal,
  ): Promise<{ query: string; results: SearchSuggestion[]; cached: boolean }> {
    const query = normalizeQuery(rawQuery);
    if (query.length < MIN_QUERY_LENGTH) return { query, results: [], cached: false };
    const { value, cached } = await this.deps.searchCache.getOrLoad(
      query.toLowerCase(),
      async (loadSignal) => {
        const data = await this.deps.client.searchRecordings(buildSearchQuery(query), MB_SEARCH_LIMIT, loadSignal);
        return normalizeSearchResults(data.recordings ?? []);
      },
      signal,
    );
    return { query, results: value, cached };
  }

  async song(
    mbid: string,
    releaseId: string | null,
    signal?: AbortSignal,
  ): Promise<{ song: SongDetail; cached: boolean }> {
    const id = mbid.toLowerCase();
    const { value, cached } = await this.deps.songCache.getOrLoad(
      id,
      (loadSignal) => this.deps.client.lookupRecording(id, loadSignal),
      signal,
    );
    return { song: normalizeSongDetail(value, releaseId?.toLowerCase() ?? null), cached };
  }
}

export function createService(overrides: { fetchImpl?: typeof fetch } = {}): SongYearService {
  const cfg = getConfig();
  if (cfg.usingDefaultContact && process.env.NODE_ENV === "production") {
    console.warn("[songyear] USER_AGENT_CONTACT is not set; MusicBrainz asks for a real contact in the User-Agent.");
  }
  const queue = new RateLimitedQueue({ minIntervalMs: cfg.minIntervalMs, maxQueue: cfg.maxQueue });
  const client = new MusicBrainzClient({ queue, userAgent: cfg.userAgent, baseUrl: cfg.mbBaseUrl, fetchImpl: overrides.fetchImpl });
  return new SongYearService({
    client,
    queue,
    searchCache: new TTLCache({ ttlMs: cfg.searchTtlMs, maxEntries: 1000 }),
    songCache: new TTLCache({ ttlMs: cfg.songTtlMs, maxEntries: 1000 }),
  });
}

/**
 * One service (one queue, one cache) per server process. Stored on globalThis so
 * Next.js dev hot reloads don't create a second queue that would double the rate.
 */
const g = globalThis as typeof globalThis & { __songyearService?: SongYearService };
export function getService(): SongYearService {
  return (g.__songyearService ??= createService());
}
