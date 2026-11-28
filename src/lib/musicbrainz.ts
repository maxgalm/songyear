import { RateLimitedQueue } from "./rateLimiter";
import { AbortError, NotFoundError, UpstreamError, UpstreamRateLimitError } from "./errors";

export const MB_BASE_URL = "https://musicbrainz.org/ws/2";

/* ---- Minimal typings for the parts of the MusicBrainz JSON we use ---- */

export interface MbArtistCredit {
  name: string;
  joinphrase?: string;
  artist?: { id: string; name: string };
}

export interface MbReleaseGroup {
  id: string;
  title?: string;
  "primary-type"?: string | null;
  "first-release-date"?: string;
}

export interface MbRelease {
  id: string;
  title: string;
  date?: string;
  country?: string | null;
  status?: string | null;
  "release-group"?: MbReleaseGroup;
}

export interface MbRecording {
  id: string;
  title: string;
  score?: number;
  length?: number | null;
  disambiguation?: string;
  video?: boolean;
  "first-release-date"?: string;
  "artist-credit"?: MbArtistCredit[];
  releases?: MbRelease[];
}

export interface MbRecordingSearch {
  count: number;
  offset: number;
  recordings: MbRecording[];
}

/* ---- Client ---- */

export interface MusicBrainzClientOptions {
  queue: RateLimitedQueue;
  /**
   * Sent as User-Agent. Leave undefined in the browser: browsers don't let pages set
   * User-Agent, and a custom header would force a CORS preflight on every request.
   */
  userAgent?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  /** How many times to retry a 503 (each retry goes back through the queue). */
  max503Retries?: number;
  /** Extra pause added before a 503 retry, in ms. */
  retryBackoffMs?: number;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new AbortError());
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(new AbortError());
      },
      { once: true },
    );
  });
}

export class MusicBrainzClient {
  private readonly queue: RateLimitedQueue;
  private readonly userAgent: string | undefined;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly max503Retries: number;
  private readonly retryBackoffMs: number;

  constructor(opts: MusicBrainzClientOptions) {
    this.queue = opts.queue;
    this.userAgent = opts.userAgent;
    this.baseUrl = opts.baseUrl ?? MB_BASE_URL;
    this.fetchImpl = opts.fetchImpl ?? ((...args) => fetch(...args));
    this.max503Retries = opts.max503Retries ?? 1;
    this.retryBackoffMs = opts.retryBackoffMs ?? 2000;
  }

  /** GET a MusicBrainz path (e.g. "/recording") through the rate-limited queue. */
  async get<T>(path: string, params: Record<string, string>, signal?: AbortSignal): Promise<T> {
    const url = new URL(this.baseUrl + path);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    url.searchParams.set("fmt", "json");

    for (let attempt = 0; ; attempt++) {
      const res = await this.queue.enqueue(
        () =>
          this.fetchImpl(url.toString(), {
            headers: this.userAgent
              ? { "User-Agent": this.userAgent, Accept: "application/json" }
              : { Accept: "application/json" }, // CORS-safelisted, no preflight
            signal,
          }),
        signal,
      );

      if (res.ok) return (await res.json()) as T;

      if (res.status === 503 || res.status === 429) {
        const retryAfter = Number.parseInt(res.headers.get("retry-after") ?? "", 10);
        const retryAfterSeconds = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 2;
        if (attempt < this.max503Retries) {
          await sleep(Math.max(this.retryBackoffMs, retryAfterSeconds * 1000), signal);
          continue;
        }
        throw new UpstreamRateLimitError(retryAfterSeconds);
      }
      if (res.status === 404) throw new NotFoundError("MusicBrainz has no such entity.");
      if (res.status === 400) throw new NotFoundError("MusicBrainz rejected the identifier.");
      throw new UpstreamError(`MusicBrainz responded with HTTP ${res.status}`, res.status);
    }
  }

  searchRecordings(luceneQuery: string, limit: number, signal?: AbortSignal) {
    return this.get<MbRecordingSearch>(
      "/recording",
      { query: luceneQuery, limit: String(limit) },
      signal,
    );
  }

  lookupRecording(mbid: string, signal?: AbortSignal) {
    return this.get<MbRecording>(
      `/recording/${encodeURIComponent(mbid)}`,
      { inc: "artist-credits+releases+release-groups" },
      signal,
    );
  }
}
