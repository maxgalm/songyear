import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RateLimitedQueue } from "@/lib/rateLimiter";
import { TTLCache } from "@/lib/cache";
import { MusicBrainzClient } from "@/lib/musicbrainz";
import { SongYearService } from "@/lib/service";
import { QueueFullError } from "@/lib/errors";
import { buildUserAgent } from "@/lib/config";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
});
afterEach(() => vi.useRealTimers());

function gaps(times: number[]) {
  return times.slice(1).map((t, i) => t - times[i]);
}

describe("RateLimitedQueue", () => {
  it("spaces task starts by at least minIntervalMs under concurrency", async () => {
    const q = new RateLimitedQueue({ minIntervalMs: 1000 });
    const starts: number[] = [];
    const all = Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        q.enqueue(async () => {
          starts.push(Date.now());
          return i;
        }),
      ),
    );
    await vi.advanceTimersByTimeAsync(5000);
    expect(await all).toEqual([0, 1, 2, 3, 4]);
    expect(starts).toHaveLength(5);
    for (const g of gaps(starts)) expect(g).toBeGreaterThanOrEqual(1000);
    // first one runs immediately
    expect(starts[0]).toBe(new Date("2026-01-01T00:00:00Z").getTime());
  });

  it("does not run the next task until the previous one finished, even if it is slow", async () => {
    const q = new RateLimitedQueue({ minIntervalMs: 1000 });
    const starts: number[] = [];
    const slow = () =>
      new Promise<void>((r) => {
        starts.push(Date.now());
        setTimeout(r, 2500);
      });
    const p = Promise.all([q.enqueue(slow), q.enqueue(slow)]);
    await vi.advanceTimersByTimeAsync(6000);
    await p;
    expect(gaps(starts)[0]).toBeGreaterThanOrEqual(2500);
  });

  it("drops aborted jobs from the queue without using a slot", async () => {
    const q = new RateLimitedQueue({ minIntervalMs: 1000 });
    const ran: string[] = [];
    const a = q.enqueue(async () => ran.push("a"));
    const ctrl = new AbortController();
    const b = q.enqueue(async () => ran.push("b"), ctrl.signal);
    const c = q.enqueue(async () => ran.push("c"));
    ctrl.abort();
    await expect(b).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(1000);
    await Promise.all([a, c]);
    expect(ran).toEqual(["a", "c"]);
    expect(gaps(q.startTimes)).toEqual([1000]);
  });

  it("rejects with QueueFullError when the queue is full", async () => {
    const q = new RateLimitedQueue({ minIntervalMs: 1000, maxQueue: 1 });
    const first = q.enqueue(async () => 1); // starts immediately, not queued
    const second = q.enqueue(async () => 2); // waits
    await expect(q.enqueue(async () => 3)).rejects.toBeInstanceOf(QueueFullError);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await Promise.all([first, second])).toEqual([1, 2]);
  });
});

describe("SongYearService outbound behaviour", () => {
  function setup() {
    const calls: { url: string; ua: string | null; at: number }[] = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      calls.push({ url: u, ua: new Headers(init?.headers).get("User-Agent"), at: Date.now() });
      const body = u.includes("/recording/")
        ? { id: "11111111-1111-1111-1111-111111111111", title: "T", "first-release-date": "1999-05" }
        : { count: 1, offset: 0, recordings: [{ id: "id-" + calls.length, title: "Song", "first-release-date": "2001" }] };
      return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    }) as unknown as typeof fetch;
    const queue = new RateLimitedQueue({ minIntervalMs: 1000 });
    const ua = buildUserAgent({ APP_NAME: "SongYear", APP_VERSION: "0.1.0", USER_AGENT_CONTACT: "test@example.com" });
    const client = new MusicBrainzClient({ queue, userAgent: ua, fetchImpl });
    const service = new SongYearService({
      client,
      queue,
      searchCache: new TTLCache({ ttlMs: 60_000 }),
      songCache: new TTLCache({ ttlMs: 60_000 }),
    });
    return { service, calls, queue };
  }

  it("spaces concurrent distinct searches >= 1000 ms apart and sends the User-Agent", async () => {
    const { service, calls } = setup();
    const p = Promise.all(["alpha", "bravo", "charlie", "delta"].map((q) => service.search(q)));
    await vi.advanceTimersByTimeAsync(4000);
    await p;
    expect(calls).toHaveLength(4);
    for (const g of gaps(calls.map((c) => c.at))) expect(g).toBeGreaterThanOrEqual(1000);
    expect(calls.every((c) => c.ua === "SongYear/0.1.0 (test@example.com)")).toBe(true);
    expect(calls[0].url).toContain("fmt=json");
  });

  it("serves cache hits without touching the queue", async () => {
    const { service, calls, queue } = setup();
    const first = service.search("Hello");
    await vi.advanceTimersByTimeAsync(0);
    expect((await first).cached).toBe(false);

    // Saturate the queue with other work, then repeat the cached query.
    const busy = Promise.all(["one", "two", "three"].map((q) => service.search(q)));
    await vi.advanceTimersByTimeAsync(0);
    expect(queue.pending).toBeGreaterThan(0);

    const again = await service.search("  hello "); // same key after trim/lowercase
    expect(again.cached).toBe(true);
    expect(calls.filter((c) => c.url.includes("hello"))).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(5000);
    await busy;
  });

  it("de-duplicates concurrent identical misses into one outbound request", async () => {
    const { service, calls } = setup();
    const p = Promise.all([service.search("same"), service.search("same"), service.search("SAME")]);
    await vi.advanceTimersByTimeAsync(0);
    await p;
    expect(calls).toHaveLength(1);
  });

  it("does not call MusicBrainz for queries shorter than 2 characters", async () => {
    const { service, calls } = setup();
    expect(await service.search(" a ")).toEqual({ query: "a", results: [], cached: false });
    expect(await service.search(null)).toMatchObject({ results: [] });
    expect(calls).toHaveLength(0);
  });

  it("caches song lookups once for every edition", async () => {
    const { service, calls } = setup();
    const id = "11111111-1111-1111-1111-111111111111";
    const p1 = service.song(id, null);
    await vi.advanceTimersByTimeAsync(0);
    expect((await p1).song.year).toBe(1999);
    const p2 = await service.song(id, "22222222-2222-2222-2222-222222222222");
    expect(p2.cached).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("inc=artist-credits%2Breleases%2Brelease-groups");
  });

  it("retries a 503 once through the queue, then surfaces a rate-limit error", async () => {
    const fetchImpl = vi.fn(async () => new Response("", { status: 503 })) as unknown as typeof fetch;
    const queue = new RateLimitedQueue({ minIntervalMs: 1000 });
    const client = new MusicBrainzClient({ queue, userAgent: "x", fetchImpl, retryBackoffMs: 2000 });
    const p = client.searchRecordings("q", 5);
    const assertion = expect(p).rejects.toMatchObject({ name: "UpstreamRateLimitError" });
    await vi.advanceTimersByTimeAsync(5000);
    await assertion;
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
