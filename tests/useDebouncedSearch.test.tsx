// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDebouncedSearch } from "@/hooks/useDebouncedSearch";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("useDebouncedSearch", () => {
  it("only fires one request after rapid typing settles for 350 ms", async () => {
    const fetchImpl = vi.fn(async (url: string) =>
      jsonResponse({ query: "", results: [{ id: "1", title: decodeURIComponent(url), artist: "A", releaseYear: 2000 }], cached: false }),
    ) as unknown as typeof fetch;
    const { result, rerender } = renderHook(({ q }) => useDebouncedSearch(q, { fetchImpl }), {
      initialProps: { q: "" },
    });

    for (const q of ["b", "bo", "boh", "bohe", "bohem", "bohemian"]) {
      rerender({ q });
      await act(() => vi.advanceTimersByTimeAsync(100)); // typing faster than the debounce
    }
    expect(fetchImpl).not.toHaveBeenCalled();

    await act(() => vi.advanceTimersByTimeAsync(350));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(String(vi.mocked(fetchImpl).mock.calls[0][0])).toBe("/api/search?q=bohemian");
    expect(result.current.status).toBe("success");
    expect(result.current.forQuery).toBe("bohemian");
  });

  it("aborts a superseded in-flight request and ignores its late result", async () => {
    const signals: AbortSignal[] = [];
    const resolvers: ((r: Response) => void)[] = [];
    const fetchImpl = vi.fn((_url: string, init: RequestInit) => {
      signals.push(init.signal!);
      return new Promise<Response>((resolve) => resolvers.push(resolve));
    }) as unknown as typeof fetch;

    const { result, rerender } = renderHook(({ q }) => useDebouncedSearch(q, { fetchImpl }), {
      initialProps: { q: "queen" },
    });
    await act(() => vi.advanceTimersByTimeAsync(350));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("loading");

    rerender({ q: "queen bohemian" });
    expect(signals[0].aborted).toBe(true); // cancelled as soon as the query changed

    await act(() => vi.advanceTimersByTimeAsync(350));
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(signals[1].aborted).toBe(false);

    // The stale response arrives late: it must not overwrite state.
    await act(async () => {
      resolvers[0](jsonResponse({ query: "queen", results: [{ id: "stale", title: "Stale", artist: "X", releaseYear: 1 }], cached: false }));
      resolvers[1](jsonResponse({ query: "queen bohemian", results: [{ id: "fresh", title: "Fresh", artist: "Y", releaseYear: 2 }], cached: false }));
    });
    expect(result.current.results.map((r) => r.id)).toEqual(["fresh"]);
  });

  it("does not search below 2 characters and resets to idle", async () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const { result } = renderHook(() => useDebouncedSearch(" a ", { fetchImpl }));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result.current.status).toBe("idle");
  });

  it("shows a rate-limited state on 503 and a network error state without throwing", async () => {
    let mode: "503" | "network" = "503";
    const fetchImpl = vi.fn(async () => {
      if (mode === "503") {
        return jsonResponse({ error: "busy", code: "rate_limited", retryAfterSeconds: 3 }, 503);
      }
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    const { result, rerender } = renderHook(({ q }) => useDebouncedSearch(q, { fetchImpl }), {
      initialProps: { q: "abba" },
    });
    await act(() => vi.advanceTimersByTimeAsync(350));
    expect(result.current.status).toBe("rate_limited");
    expect(result.current.retryAfterSeconds).toBe(3);

    mode = "network";
    rerender({ q: "abba waterloo" });
    await act(() => vi.advanceTimersByTimeAsync(350));
    expect(result.current.status).toBe("error");
    expect(result.current.error).toMatch(/offline|reached/);
  });
});

describe("useDebouncedSearch whitespace", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("does not re-send or cancel when only surrounding whitespace changes", async () => {
    const signals: AbortSignal[] = [];
    const fetchImpl = vi.fn(async (_u: string, init: RequestInit) => {
      signals.push(init.signal!);
      return jsonResponse({ query: "x", results: [], cached: false });
    }) as unknown as typeof fetch;
    const { rerender } = renderHook(({ q }) => useDebouncedSearch(q, { fetchImpl }), { initialProps: { q: "queen" } });
    await act(() => vi.advanceTimersByTimeAsync(350));
    rerender({ q: "queen " });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(signals[0].aborted).toBe(false);
  });
});
