import Link from "next/link";

export default function NotFound() {
  return (
    <main className="container">
      <header className="masthead">
        <h1>SongYear</h1>
      </header>
      <div className="card">
        <p>This page doesn’t exist.</p>
        <Link href="/">Search for a song</Link>
      </div>
    </main>
  );
}
