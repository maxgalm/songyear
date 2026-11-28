"use client";
import { useCallback, useEffect, useState } from "react";

export interface RecentSong {
  id: string;
  title: string;
  artist: string;
  year: number | null;
  releaseId?: string;
  viewedAt: number;
}

export const RECENT_KEY = "songyear:recent";
export const MAX_RECENT = 10;

function isRecent(x: unknown): x is RecentSong {
  if (!x || typeof x !== "object") return false;
  const r = x as Record<string, unknown>;
  return typeof r.id === "string" && typeof r.title === "string" && typeof r.artist === "string";
}

export function readRecent(): RecentSong[] {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(isRecent).slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

function writeRecent(list: RecentSong[]) {
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    /* storage full or blocked: recents just won't persist */
  }
}

export function useRecentSongs() {
  const [recent, setRecent] = useState<RecentSong[]>([]);

  // Read after mount so server and client render the same HTML.
  useEffect(() => setRecent(readRecent()), []);

  const add = useCallback((song: Omit<RecentSong, "viewedAt">) => {
    setRecent((prev) => {
      const next = [{ ...song, viewedAt: Date.now() }, ...prev.filter((r) => r.id !== song.id)].slice(0, MAX_RECENT);
      writeRecent(next);
      return next;
    });
  }, []);

  const clear = useCallback(() => {
    setRecent([]);
    writeRecent([]);
  }, []);

  return { recent, add, clear };
}
