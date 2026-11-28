"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, fetchSong } from "@/lib/apiClient";
import { useRecentSongs } from "@/hooks/useRecentSongs";
import type { SearchSuggestion, SongDetail } from "@/lib/types";
import { SongSearch } from "./SongSearch";
import { SongDetailCard } from "./SongDetailCard";

type DetailState =
  | { status: "idle" }
  | { status: "loading"; title: string; artist: string }
  | { status: "success"; song: SongDetail }
  | { status: "error"; message: string; rateLimited: boolean; retryAfterSeconds?: number };

interface Selection {
  id: string;
  releaseId?: string;
  title: string;
  artist: string;
}

export function SongYearApp() {
  const [detail, setDetail] = useState<DetailState>({ status: "idle" });
  const [selection, setSelection] = useState<Selection | null>(null);
  const { recent, add, clear } = useRecentSongs();
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(
    (sel: Selection) => {
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      setSelection(sel);
      setDetail({ status: "loading", title: sel.title, artist: sel.artist });
      fetchSong(sel.id, sel.releaseId, controller.signal)
        .then(({ song }) => {
          if (controller.signal.aborted) return;
          setDetail({ status: "success", song });
          add({ id: song.id, title: song.title, artist: song.artist, year: song.year, releaseId: sel.releaseId });
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) return;
          const rateLimited = err instanceof ApiError && err.isRateLimited;
          setDetail({
            status: "error",
            message: rateLimited
              ? "MusicBrainz is busy right now."
              : err instanceof Error
                ? err.message
                : "Could not load this song.",
            rateLimited,
            retryAfterSeconds: err instanceof ApiError ? err.retryAfterSeconds : undefined,
          });
        });
    },
    [add],
  );

  useEffect(() => () => controllerRef.current?.abort(), []);

  const onSelect = useCallback(
    (s: SearchSuggestion) => load({ id: s.id, releaseId: s.releaseId, title: s.title, artist: s.artist }),
    [load],
  );

  return (
    <main className="container">
      <header className="masthead">
        <h1>SongYear</h1>
        <p className="tagline">Find out when a song came out.</p>
      </header>

      <SongSearch onSelect={onSelect} />

      <section className="result" aria-label="Song details">
        {detail.status === "loading" && (
          <div className="card loading" role="status">
            <div className="year skeleton">····</div>
            <h2 className="title">{detail.title}</h2>
            <p className="artist">{detail.artist}</p>
            <p className="muted small">Looking up release dates… (MusicBrainz allows one request per second, so this can take a moment.)</p>
          </div>
        )}
        {detail.status === "success" && <SongDetailCard song={detail.song} />}
        {detail.status === "error" && (
          <div className={detail.rateLimited ? "card warn" : "card error"} role="alert">
            <p>
              {detail.message}
              {detail.retryAfterSeconds ? ` Try again in about ${detail.retryAfterSeconds}s.` : ""}
            </p>
            {selection && (
              <button type="button" className="button" onClick={() => load(selection)}>
                Retry
              </button>
            )}
          </div>
        )}
      </section>

      {recent.length > 0 && (
        <section className="recent" aria-label="Recently viewed">
          <div className="recent-head">
            <h3>Recently viewed</h3>
            <button type="button" className="link" onClick={clear}>
              Clear
            </button>
          </div>
          <ul>
            {recent.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  className="recent-item"
                  onClick={() => load({ id: r.id, releaseId: r.releaseId, title: r.title, artist: r.artist })}
                >
                  <span className="opt-main">
                    <span className="opt-title">{r.title}</span>
                    <span className="opt-artist">{r.artist}</span>
                  </span>
                  <span className="opt-year">{r.year ?? "—"}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <footer className="footer muted small">
        Data from <a href="https://musicbrainz.org" target="_blank" rel="noreferrer">MusicBrainz</a>.
      </footer>
    </main>
  );
}
