import { AbortError, QueueFullError } from "./errors";

/**
 * A FIFO queue that runs tasks one at a time and guarantees that the *start*
 * of two consecutive tasks is at least `minIntervalMs` apart.
 *
 * Because tasks start serially with fixed spacing, the average rate can never
 * exceed 1000 / minIntervalMs requests per second, no matter how many callers
 * enqueue concurrently. Callers whose AbortSignal fires while they are still
 * waiting are removed from the queue and never consume a slot.
 */
export interface RateLimitedQueueOptions {
  minIntervalMs: number;
  maxQueue?: number;
  now?: () => number;
}

interface Job<T> {
  run: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
  signal?: AbortSignal;
  onAbort?: () => void;
}

export class RateLimitedQueue {
  readonly minIntervalMs: number;
  readonly maxQueue: number;
  private readonly now: () => number;
  private readonly jobs: Job<unknown>[] = [];
  private lastStart = Number.NEGATIVE_INFINITY;
  private running = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Start timestamps of every task, kept for diagnostics and tests. */
  readonly startTimes: number[] = [];

  constructor(opts: RateLimitedQueueOptions) {
    this.minIntervalMs = opts.minIntervalMs;
    this.maxQueue = opts.maxQueue ?? Number.POSITIVE_INFINITY;
    this.now = opts.now ?? (() => Date.now());
  }

  get pending(): number {
    return this.jobs.length;
  }

  /** Estimated seconds until a newly enqueued job would start. */
  estimatedWaitSeconds(): number {
    const sinceLast = this.now() - this.lastStart;
    const untilNext = Math.max(0, this.minIntervalMs - sinceLast);
    return Math.ceil((untilNext + this.jobs.length * this.minIntervalMs) / 1000);
  }

  enqueue<T>(run: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) return Promise.reject(new AbortError());
    if (this.jobs.length >= this.maxQueue) {
      return Promise.reject(new QueueFullError(Math.max(1, this.estimatedWaitSeconds())));
    }
    return new Promise<T>((resolve, reject) => {
      const job: Job<T> = { run, resolve, reject, signal };
      if (signal) {
        job.onAbort = () => {
          const idx = this.jobs.indexOf(job as Job<unknown>);
          if (idx !== -1) {
            this.jobs.splice(idx, 1);
            reject(new AbortError());
          }
        };
        signal.addEventListener("abort", job.onAbort, { once: true });
      }
      this.jobs.push(job as Job<unknown>);
      this.pump();
    });
  }

  private pump(): void {
    if (this.running || this.timer || this.jobs.length === 0) return;
    const wait = this.lastStart + this.minIntervalMs - this.now();
    if (wait > 0) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.pump();
      }, wait);
      return;
    }
    const job = this.jobs.shift()!;
    if (job.signal && job.onAbort) job.signal.removeEventListener("abort", job.onAbort);
    this.running = true;
    this.lastStart = this.now();
    this.startTimes.push(this.lastStart);
    let p: Promise<unknown>;
    try {
      p = job.run();
    } catch (err) {
      p = Promise.reject(err);
    }
    p.then(job.resolve, job.reject).finally(() => {
      this.running = false;
      this.pump();
    });
  }
}
