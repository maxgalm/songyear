"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, fetchSearch } from "@/lib/apiClient";
import type { SearchSuggestion } from "@/lib/types";

export const SEARCH_DEBOUNCE_MS = 350;
export const MIN_QUERY_LENGTH = 2;

export type SearchStatus = "idle" | "loading" | "success" | "error" | "rate_limited";

export interface SearchState {
  status: SearchStatus;
  results: SearchSuggestion[];
  /** The query the current results belong to */
  forQuery: string;
  error: string | null;
  retryAfterSeconds?: number;
}

const IDLE: SearchState = { status: "idle", results: [], forQuery: "", error: null };

/**
 * Debounced autocomplete. Each keystroke resets a 350 ms timer; when it fires, any
 * still-running request is aborted with AbortController and a new one starts. Results
 * from a superseded request are ignored even if they arrive.
 */
export function useDebouncedSearch(
  query: string,
  opts: { delayMs?: number; fetchImpl?: typeof fetch } = {},
) {
  const { delayMs = SEARCH_DEBOUNCE_MS, fetchImpl } = opts;
  const [state, setState] = useState<SearchState>(IDLE);
  const controllerRef = useRef<AbortController | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  // Key on the trimmed query so a trailing space doesn't cancel and re-send the same search.
  const q = query.trim();

  useEffect(() => {
    // Anything in flight is now stale.
    controllerRef.current?.abort();
    controllerRef.current = null;

    if (q.length < MIN_QUERY_LENGTH) {
      setState(IDLE);
      return;
    }

    const timer = setTimeout(() => {
      const controller = new AbortController();
      controllerRef.current = controller;
      setState((s) => ({ ...s, status: "loading", error: null }));
      fetchSearch(q, controller.signal, fetchImpl)
        .then((data) => {
          if (controller.signal.aborted) return;
          setState({ status: "success", results: data.results, forQuery: q, error: null });
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) return;
          if (err instanceof ApiError && err.isRateLimited) {
            setState({
              status: "rate_limited",
              results: [],
              forQuery: q,
              error: "MusicBrainz is busy right now.",
              retryAfterSeconds: err.retryAfterSeconds,
            });
          } else {
            setState({
              status: "error",
              results: [],
              forQuery: q,
              error: err instanceof Error ? err.message : "Search failed.",
            });
          }
        });
    }, delayMs);

    return () => clearTimeout(timer);
  }, [q, delayMs, fetchImpl, retryToken]);

  // Abort on unmount.
  useEffect(() => () => controllerRef.current?.abort(), []);

  const retry = useCallback(() => setRetryToken((n) => n + 1), []);
  return { ...state, retry };
}
