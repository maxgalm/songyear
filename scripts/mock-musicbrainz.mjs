// A tiny stand-in for the MusicBrainz web service, for local development and
// end-to-end checks without touching the real API.
//
//   node scripts/mock-musicbrainz.mjs            # listens on :4999
//   MUSICBRAINZ_BASE_URL=http://localhost:4999/ws/2 npm run dev
//
// Like the real service, it answers 503 when two requests arrive less than
// 1000 ms apart, and it logs each request's arrival time and User-Agent.
import http from "node:http";

const PORT = Number(process.env.PORT ?? 4999);
const LATENCY_MS = Number(process.env.LATENCY_MS ?? 150);

const RECORDINGS = [
  {
    id: "b1a9c0e9-d987-4042-ae91-78d6a3267d69",
    title: "Bohemian Rhapsody",
    length: 354000,
    "first-release-date": "1975-10-31",
    "artist-credit": [{ name: "Queen", artist: { id: "0383dadf-2a4e-4d10-a46a-e9e041da8eb3", name: "Queen" } }],
    releases: [
      {
        id: "7c3218d7-75e0-4e8c-971f-f097b6c308c5",
        title: "Greatest Hits",
        date: "1981-10-26",
        country: "GB",
        status: "Official",
        "release-group": { id: "e5d7c2e7-0000-4000-8000-000000000001", title: "Greatest Hits", "first-release-date": "1981-10-26" },
      },
      {
        id: "b0b7b3a5-0000-4000-8000-000000000002",
        title: "A Night at the Opera",
        date: "1975-11",
        country: "GB",
        status: "Official",
        "release-group": { id: "e5d7c2e7-0000-4000-8000-000000000003", title: "A Night at the Opera", "first-release-date": "1975-11-21" },
      },
      {
        id: "b0b7b3a5-0000-4000-8000-000000000004",
        title: "A Night at the Opera (2011 remaster)",
        date: "2011-03-14",
        country: "XE",
        status: "Official",
        "release-group": { id: "e5d7c2e7-0000-4000-8000-000000000003", title: "A Night at the Opera", "first-release-date": "1975-11-21" },
      },
    ],
  },
  {
    id: "c2b5f6a1-0000-4000-8000-0000000000aa",
    title: "Bohemian Like You",
    length: 211000,
    "first-release-date": "2000",
    "artist-credit": [{ name: "The Dandy Warhols" }],
    releases: [{ id: "c2b5f6a1-0000-4000-8000-0000000000ab", title: "Thirteen Tales From Urban Bohemia", date: "2000-08" }],
  },
  {
    id: "d3c6a7b2-0000-4000-8000-0000000000ba",
    title: "Bohemian Demo",
    "artist-credit": [{ name: "Unknown Garage Band" }],
    releases: [{ id: "d3c6a7b2-0000-4000-8000-0000000000bb", title: "Untitled tape" }],
  },
  {
    id: "e4d7b8c3-0000-4000-8000-0000000000ca",
    title: "Under Pressure",
    length: 248000,
    "first-release-date": "1981-10-26",
    "artist-credit": [{ name: "Queen", joinphrase: " & " }, { name: "David Bowie" }],
    releases: [{ id: "e4d7b8c3-0000-4000-8000-0000000000cb", title: "Under Pressure", date: "1981-10-26", country: "GB" }],
  },
];

let last = 0;
const log = [];

const server = http.createServer((req, res) => {
  const now = Date.now();
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (url.pathname === "/__log") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify(log));
  }
  const gap = now - last;
  last = now;
  const entry = { at: now, gapMs: log.length ? gap : null, path: url.pathname + url.search, ua: req.headers["user-agent"] };
  log.push(entry);
  console.log(`${new Date(now).toISOString()} gap=${entry.gapMs ?? "-"}ms ${entry.path} UA="${entry.ua}"`);

  const send = (status, body) =>
    setTimeout(() => {
      res.writeHead(status, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
      res.end(JSON.stringify(body));
    }, LATENCY_MS);

  if (entry.gapMs !== null && entry.gapMs < 1000) {
    return send(503, { error: "Your requests are exceeding the allowable rate limit." });
  }
  const lookup = url.pathname.match(/^\/ws\/2\/recording\/([0-9a-f-]{36})$/i);
  if (lookup) {
    const rec = RECORDINGS.find((r) => r.id === lookup[1]);
    return rec ? send(200, rec) : send(404, { error: "Not Found" });
  }
  if (url.pathname === "/ws/2/recording") {
    // SongYear's query starts with the exact phrase: recording:"word word"^4.
    // Approximate MusicBrainz: every word must start a word of the title or artist credit.
    const q = url.searchParams.get("query") ?? "";
    const phrase = /^recording:"((?:[^"\\]|\\.)*)"/.exec(q)?.[1] ?? "";
    const words = phrase.replace(/\\(.)/g, "$1").split(/\s+/).filter(Boolean);
    const haystack = (r) =>
      `${r.title} ${(r["artist-credit"] ?? []).map((c) => c.name).join(" ")}`.toLowerCase().split(/[\s&]+/);
    const hits = words.length ? RECORDINGS.filter((r) => words.every((w) => haystack(r).some((t) => t.startsWith(w)))) : [];
    return send(200, {
      count: hits.length,
      offset: 0,
      recordings: hits.map(({ releases, ...r }, i) => ({
        ...r,
        score: 100 - i,
        releases: releases.map(({ "release-group": rg, ...rel }) => ({ ...rel, "release-group": rg && { id: rg.id, title: rg.title } })),
      })),
    });
  }
  send(404, { error: "Not Found" });
});

server.listen(PORT, () => console.log(`mock MusicBrainz on http://localhost:${PORT}/ws/2`));
