import { AbortError } from "./errors";

/**
 * In-memory TTL cache with a size cap (oldest entries evicted first) and
 * in-flight de-duplication: concurrent misses for the same key share a single
 * load. The shared load is aborted only when *every* waiting caller has
 * aborted, so one cancelled browser request never breaks another user's.
 */
export interface TTLCacheOptions {
  ttlMs: number;
  maxEntries?: number;
  now?: () => number;
}

interface Entry<V> {
  value: V;
  expiresAt: number;
}

interface InFlight<V> {
  promise: Promise<V>;
  controller: AbortController;
  waiters: number;
}

export class TTLCache<V> {
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly now: () => number;
  private readonly entries = new Map<string, Entry<V>>();
  private readonly inFlight = new Map<string, InFlight<V>>();
  hits = 0;
  misses = 0;

  constructor(opts: TTLCacheOptions) {
    this.ttlMs = opts.ttlMs;
    this.maxEntries = opts.maxEntries ?? 500;
    this.now = opts.now ?? (() => Date.now());
  }

  get(key: string): V | undefined {
    const e = this.entries.get(key);
    if (!e) return undefined;
    if (e.expiresAt <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    // refresh recency for eviction order
    this.entries.delete(key);
    this.entries.set(key, e);
    return e.value;
  }

  set(key: string, value: V): void {
    this.entries.delete(key);
    this.entries.set(key, { value, expiresAt: this.now() + this.ttlMs });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value as string;
      this.entries.delete(oldest);
    }
  }

  get size(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
    this.inFlight.clear();
  }

  /**
   * Return the cached value, or run `load` once for all concurrent callers.
   * Errors are not cached.
   */
  async getOrLoad(
    key: string,
    load: (signal: AbortSignal) => Promise<V>,
    callerSignal?: AbortSignal,
  ): Promise<{ value: V; cached: boolean }> {
    const hit = this.get(key);
    if (hit !== undefined) {
      this.hits++;
      return { value: hit, cached: true };
    }
    this.misses++;
    if (callerSignal?.aborted) throw new AbortError();

    let flight = this.inFlight.get(key);
    if (!flight) {
      const controller = new AbortController();
      const promise = load(controller.signal).then(
        (value) => {
          this.set(key, value);
          return value;
        },
      );
      const f: InFlight<V> = { promise, controller, waiters: 0 };
      promise.finally(() => {
        if (this.inFlight.get(key) === f) this.inFlight.delete(key);
      }).catch(() => {});
      this.inFlight.set(key, f);
      flight = f;
    }
    const f = flight;
    f.waiters++;

    return new Promise((resolve, reject) => {
      let settled = false;
      const onAbort = () => {
        if (settled) return;
        settled = true;
        f.waiters--;
        if (f.waiters <= 0) f.controller.abort();
        reject(new AbortError());
      };
      callerSignal?.addEventListener("abort", onAbort, { once: true });
      f.promise.then(
        (value) => {
          if (settled) return;
          settled = true;
          f.waiters--;
          callerSignal?.removeEventListener("abort", onAbort);
          resolve({ value, cached: false });
        },
        (err) => {
          if (settled) return;
          settled = true;
          f.waiters--;
          callerSignal?.removeEventListener("abort", onAbort);
          reject(err);
        },
      );
    });
  }
}
