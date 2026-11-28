"use client";

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="container">
      <header className="masthead">
        <h1>SongYear</h1>
      </header>
      <div className="card error" role="alert">
        <p>Something went wrong while showing this page.</p>
        <button type="button" className="button" onClick={reset}>
          Try again
        </button>
      </div>
    </main>
  );
}
