import { NextResponse } from "next/server";
import { isAbortError, NotFoundError, QueueFullError, UpstreamError, UpstreamRateLimitError } from "./errors";
import type { ApiErrorBody } from "./types";

export function jsonError(status: number, body: ApiErrorBody): NextResponse {
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (body.retryAfterSeconds) headers["Retry-After"] = String(body.retryAfterSeconds);
  return NextResponse.json(body, { status, headers });
}

/** Map service errors to API responses. */
export function errorResponse(err: unknown): NextResponse {
  if (err instanceof QueueFullError || err instanceof UpstreamRateLimitError) {
    return jsonError(503, { error: err.message, code: "rate_limited", retryAfterSeconds: err.retryAfterSeconds });
  }
  if (err instanceof NotFoundError) return jsonError(404, { error: err.message, code: "not_found" });
  if (err instanceof UpstreamError) {
    return jsonError(502, { error: "MusicBrainz could not be reached. Try again.", code: "upstream_error" });
  }
  if (isAbortError(err)) {
    // The browser went away; nobody will read this.
    return jsonError(499, { error: "Request cancelled", code: "bad_request" });
  }
  if (err instanceof TypeError) {
    // fetch() network failure
    console.error("[songyear] MusicBrainz request failed:", err.message, (err as { cause?: unknown }).cause ?? "");
    return jsonError(502, { error: "MusicBrainz could not be reached. Try again.", code: "upstream_error" });
  }
  console.error("[songyear] unexpected error", err);
  return jsonError(500, { error: "Something went wrong.", code: "internal" });
}
