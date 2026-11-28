import { TTLCache } from "./cache";
import { MB_BASE_URL, MusicBrainzClient } from "./musicbrainz";
import { RateLimitedQueue } from "./rateLimiter";
import { SongYearService } from "./service";

/**
 * In static mode each visitor's browser talks to MusicBrainz directly. MusicBrainz's
 * limit is per IP address, so one queue per page at 1.1 s spacing keeps each visitor
 * under 1 request per second. Stale autocomplete requests are aborted and leave the
 * queue, and the cache answers repeated queries instantly.
 */
let service: SongYearService | null = null;

export function getBrowserService(): SongYearService {
  if (!service) {
    const queue = new RateLimitedQueue({ minIntervalMs: 1100, maxQueue: 10 });
    service = new SongYearService({
      client: new MusicBrainzClient({ queue, baseUrl: process.env.NEXT_PUBLIC_MUSICBRAINZ_BASE_URL || MB_BASE_URL }),
      queue,
      searchCache: new TTLCache({ ttlMs: 60 * 60 * 1000, maxEntries: 300 }),
      songCache: new TTLCache({ ttlMs: 24 * 60 * 60 * 1000, maxEntries: 300 }),
    });
  }
  return service;
}
