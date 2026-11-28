"use client";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { useDebouncedSearch } from "@/hooks/useDebouncedSearch";
import type { SearchSuggestion } from "@/lib/types";

interface Props {
  onSelect: (s: SearchSuggestion) => void;
}

export function SongSearch({ onSelect }: Props) {
  // `text` is what the input shows; `query` is what we search for. They differ only after a
  // pick, so filling the input with the chosen title doesn't trigger another search.
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const search = useDebouncedSearch(query);

  const trimmed = query.trim();
  const results = search.results;
  const typingAhead = trimmed.length >= 2 && search.forQuery !== trimmed && search.status !== "error" && search.status !== "rate_limited";
  const showList = open && trimmed.length >= 2;

  function choose(s: SearchSuggestion) {
    onSelect(s);
    setOpen(false);
    setActive(-1);
    setText(s.title);
    setQuery("");
    inputRef.current?.blur();
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setOpen(true);
        if (results.length) setActive((i) => (i + 1) % results.length);
        break;
      case "ArrowUp":
        e.preventDefault();
        setOpen(true);
        if (results.length) setActive((i) => (i <= 0 ? results.length - 1 : i - 1));
        break;
      case "Enter":
        if (showList && results.length) {
          e.preventDefault();
          choose(results[active >= 0 ? active : 0]);
        }
        break;
      case "Escape":
        if (open) {
          e.preventDefault();
          setOpen(false);
          setActive(-1);
        } else {
          setText("");
          setQuery("");
        }
        break;
    }
  }

  let statusLine: React.ReactNode = null;
  if (search.status === "rate_limited") {
    statusLine = (
      <div className="dropdown-status warn" role="status">
        MusicBrainz is busy{search.retryAfterSeconds ? `, try again in about ${search.retryAfterSeconds}s` : ""}.{" "}
        <button type="button" className="link" onMouseDown={(e) => e.preventDefault()} onClick={search.retry}>
          Retry
        </button>
      </div>
    );
  } else if (search.status === "error") {
    statusLine = (
      <div className="dropdown-status error" role="alert">
        {search.error}{" "}
        <button type="button" className="link" onMouseDown={(e) => e.preventDefault()} onClick={search.retry}>
          Retry
        </button>
      </div>
    );
  } else if (search.status === "loading" || typingAhead) {
    if (results.length === 0) statusLine = <div className="dropdown-status" role="status">Searching…</div>;
  } else if (search.status === "success" && results.length === 0) {
    statusLine = <div className="dropdown-status" role="status">No songs found for “{trimmed}”.</div>;
  }

  return (
    <div className="search">
      <label htmlFor="song-search" className="sr-only">Search for a song</label>
      <div className="input-wrap">
        <input
          id="song-search"
          ref={inputRef}
          type="text"
          autoComplete="off"
          spellCheck={false}
          placeholder="Song title, optionally with artist"
          maxLength={120}
          value={text}
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-opt-${active}` : undefined}
          onChange={(e) => {
            setText(e.target.value);
            setQuery(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
        />
        {(search.status === "loading" || typingAhead) && <span className="spinner" aria-hidden />}
      </div>
      {showList && (
        <div className="dropdown">
          {results.length > 0 && (
            <ul id={listId} role="listbox" aria-label="Song suggestions">
              {results.map((s, i) => (
                <li
                  key={s.id}
                  id={`${listId}-opt-${i}`}
                  role="option"
                  aria-selected={i === active}
                  className={i === active ? "option active" : "option"}
                  onMouseDown={(e) => e.preventDefault()} // keep focus so blur doesn't close first
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(s)}
                >
                  <span className="opt-main">
                    <span className="opt-title">{s.title}</span>
                    <span className="opt-artist">{s.artist}{s.disambiguation ? ` · ${s.disambiguation}` : ""}</span>
                  </span>
                  <span className="opt-year">{s.releaseYear ?? "—"}</span>
                </li>
              ))}
            </ul>
          )}
          {statusLine}
        </div>
      )}
    </div>
  );
}
