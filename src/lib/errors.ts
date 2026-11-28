/** Error types that the API routes translate into HTTP responses. */

export class QueueFullError extends Error {
  constructor(public readonly retryAfterSeconds: number) {
    super("Too many requests are waiting for MusicBrainz. Try again shortly.");
    this.name = "QueueFullError";
  }
}

export class UpstreamRateLimitError extends Error {
  constructor(public readonly retryAfterSeconds: number) {
    super("MusicBrainz is rate limiting requests. Try again shortly.");
    this.name = "UpstreamRateLimitError";
  }
}

export class UpstreamError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "UpstreamError";
  }
}

export class NotFoundError extends Error {
  constructor(message = "Not found") {
    super(message);
    this.name = "NotFoundError";
  }
}

export class AbortError extends Error {
  constructor() {
    super("The operation was aborted.");
    this.name = "AbortError";
  }
}

export function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === "AbortError";
}
