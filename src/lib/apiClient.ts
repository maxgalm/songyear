/** Browser-side helpers for calling SongYear's own API. */
import type { ApiErrorBody, SearchResponse, SongResponse } from "./types";
import { STATIC_MODE } from "./runtime";
import { getBrowserService } from "./browserService";
import { NotFoundError, QueueFullError, UpstreamError, UpstreamRateLimitError } from "./errors";

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: ApiErrorBody["code"] | "network",
    public readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
  get isRateLimited(): boolean {
    return this.code === "rate_limited" || this.status === 503 || this.status === 429;
  }
}

async function getJson<T>(url: string, signal?: AbortSignal, fetchImpl: typeof fetch = fetch): Promise<T> {
  let res: Response;
  try {
    res = await fetchImpl(url, { signal, headers: { Accept: "application/json" } });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") throw err;
    throw new ApiError("You appear to be offline, or the server could not be reached.", 0, "network");
  }
  if (res.ok) return (await res.json()) as T;
  let body: Partial<ApiErrorBody> = {};
  try {
    body = await res.json();
  } catch {
    /* non-JSON error page */
  }
  const headerRetry = Number.parseInt(res.headers.get("retry-after") ?? "", 10);
  const retryAfter = body.retryAfterSeconds ?? (Number.isFinite(headerRetry) ? headerRetry : undefined);
  const code = body.code ?? (res.status === 503 ? "rate_limited" : "upstream_error");
  throw new ApiError(body.error ?? `Request failed (HTTP ${res.status})`, res.status, code, retryAfter);
}

/** Same error mapping as the server's API routes, for static mode. */
function toApiError(err: unknown): unknown {
  if (err instanceof Error && err.name === "AbortError") return err;
  if (err instanceof QueueFullError || err instanceof UpstreamRateLimitError) {
    return new ApiError("MusicBrainz is busy right now.", 503, "rate_limited", err.retryAfterSeconds);
  }
  if (err instanceof NotFoundError) return new ApiError("This song wasn't found on MusicBrainz.", 404, "not_found");
  if (err instanceof UpstreamError) return new ApiError("MusicBrainz could not be reached. Try again.", 502, "upstream_error");
  // fetch() rejects with TypeError when offline, and also when MusicBrainz answers an
  // overload error without CORS headers, which the browser then hides from us.
  return new ApiError("Couldn't reach MusicBrainz. Check your connection, or wait a moment and retry.", 0, "network");
}

/** `fetchImpl` set means "use the SongYear API with this fetch" (tests), even in static mode. */
export async function fetchSearch(q: string, signal?: AbortSignal, fetchImpl?: typeof fetch): Promise<SearchResponse> {
  if (STATIC_MODE && !fetchImpl) {
    try {
      return await getBrowserService().search(q, signal);
    } catch (err) {
      throw toApiError(err);
    }
  }
  return getJson<SearchResponse>(`/api/search?q=${encodeURIComponent(q)}`, signal, fetchImpl);
}

const MBID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function fetchSong(
  id: string,
  releaseId: string | undefined,
  signal?: AbortSignal,
  fetchImpl?: typeof fetch,
): Promise<SongResponse> {
  if (STATIC_MODE && !fetchImpl) {
    if (!MBID_RE.test(id)) throw new ApiError("That is not a valid MusicBrainz recording ID.", 400, "bad_request");
    try {
      return await getBrowserService().song(id, releaseId && MBID_RE.test(releaseId) ? releaseId : null, signal);
    } catch (err) {
      throw toApiError(err);
    }
  }
  const qs = releaseId ? `?release=${encodeURIComponent(releaseId)}` : "";
  return getJson<SongResponse>(`/api/song/${encodeURIComponent(id)}${qs}`, signal, fetchImpl);
}
