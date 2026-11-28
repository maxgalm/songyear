import type { SongDetail } from "@/lib/types";

function formatLength(ms: number | null): string | null {
  if (!ms) return null;
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function SongDetailCard({ song }: { song: SongDetail }) {
  const length = formatLength(song.lengthMs);
  const ed = song.edition;
  return (
    <article className="card" aria-live="polite">
      <div className={song.year ? "year" : "year unknown"}>{song.year ?? "Year unknown"}</div>
      <h2 className="title">{song.title}</h2>
      <p className="artist">
        {song.artist}
        {song.disambiguation ? <span className="muted"> · {song.disambiguation}</span> : null}
        {length ? <span className="muted"> · {length}</span> : null}
      </p>
      <dl className="facts">
        {song.earliestYear !== null && (
          <>
            <dt>First released</dt>
            <dd>
              {song.earliestDate}
              {song.earliestSource ? <span className="muted"> on {song.earliestSource}</span> : null}
            </dd>
          </>
        )}
        {ed && (
          <>
            <dt>This edition</dt>
            <dd>
              {ed.releaseTitle}
              <span className="muted">
                {" "}· {ed.date ?? "date unknown"}
                {ed.country ? ` · ${ed.country}` : ""}
              </span>
              {ed.differsFromEarliest && (
                <div className="note">
                  This edition is from {ed.year}; the song was originally released in {song.earliestYear}.
                </div>
              )}
            </dd>
          </>
        )}
        <dt>Releases</dt>
        <dd>
          {song.releaseCount} on MusicBrainz ·{" "}
          <a href={`https://musicbrainz.org/recording/${song.id}`} target="_blank" rel="noreferrer">
            view recording
          </a>
        </dd>
      </dl>
      {song.year === null && (
        <p className="muted small">MusicBrainz has no release date for this recording yet.</p>
      )}
    </article>
  );
}
