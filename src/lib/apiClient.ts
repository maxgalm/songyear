/** Browser-side helpers for calling SongYear's own API. */
import type { ApiErrorBody, SearchResponse, SongResponse } from "./types";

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

export function fetchSearch(q: string, signal?: AbortSignal, fetchImpl?: typeof fetch) {
  return getJson<SearchResponse>(`/api/search?q=${encodeURIComponent(q)}`, signal, fetchImpl);
}

export function fetchSong(id: string, releaseId: string | undefined, signal?: AbortSignal, fetchImpl?: typeof fetch) {
  const qs = releaseId ? `?release=${encodeURIComponent(releaseId)}` : "";
  return getJson<SongResponse>(`/api/song/${encodeURIComponent(id)}${qs}`, signal, fetchImpl);
}
