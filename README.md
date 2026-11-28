# SongYear

Search for any song and instantly look up its release year, using the [MusicBrainz](https://musicbrainz.org) web service.

Type a few letters, pick a suggestion (mouse or keyboard), and SongYear shows the year the song first came out, the artist, and the edition you picked, with a note when that edition is a later reissue. Recently viewed songs are kept in your browser.

**Live:** https://maxgalm.github.io/songyear/

Built with Next.js (App Router) and TypeScript. There are two builds from the same code: a static site for GitHub Pages, where the browser calls MusicBrainz itself through a rate-limited queue, and a server build where every MusicBrainz call goes through SongYear's own API with a shared queue and cache.

## Getting started

Requires Node.js 20 or newer.

```bash
npm install
npm run dev                  # http://localhost:3000
```

No configuration is needed: every setting has a working default. Copy `.env.example` to `.env.local` only if you want to change one.

Other scripts:

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests (Vitest) |
| `npm run typecheck` | TypeScript check |
| `npm run build && npm start` | Production build and server |
| `npm run build:static` | Static site for GitHub Pages, written to `out/` |

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `APP_NAME` | `SongYear` | First part of the User-Agent |
| `APP_VERSION` | `0.1.0` | Version in the User-Agent |
| `USER_AGENT_CONTACT` | `https://github.com/maxgalm/songyear` | Contact in the User-Agent. The default is this project's repository. If you fork or run your own public deployment, set your own email or URL so MusicBrainz can reach you. |
| `MB_MIN_INTERVAL_MS` | `1100` | Minimum gap between outbound MusicBrainz requests. Values under 1000 are raised to 1000. |
| `MB_MAX_QUEUE` | `50` | Requests allowed to wait in the queue. Beyond this the API answers `503` with `Retry-After`. |
| `SEARCH_CACHE_TTL_SECONDS` | `3600` | How long search results are cached |
| `SONG_CACHE_TTL_SECONDS` | `86400` | How long song lookups are cached |
| `MUSICBRAINZ_BASE_URL` | `https://musicbrainz.org/ws/2` | Testing only: point at a mirror or the mock server |

Every request to MusicBrainz sends `User-Agent: ${APP_NAME}/${APP_VERSION} (${USER_AGENT_CONTACT})`, for example `SongYear/0.1.0 (https://github.com/maxgalm/songyear)`.

## API

### `GET /api/search?q=<query>`

- `q` is trimmed and capped at 120 characters. Under 2 characters returns `{ "results": [] }` without calling MusicBrainz.
- Every word must appear in the song title or the artist credit, so `bohemian rhapsody queen` and `pressure bowie` both work. The last word also matches as a prefix, so suggestions appear mid-word. `<title> by <artist>` (e.g. `hello by adele`) is tried as an explicit split too, while `stand by me` still matches the title. Exact title matches rank highest.
- Returns up to 8 suggestions:

```json
{
  "query": "bohemian rhap",
  "cached": false,
  "results": [
    {
      "id": "b1a9c0e9-d987-4042-ae91-78d6a3267d69",
      "title": "Bohemian Rhapsody",
      "artist": "Queen",
      "releaseYear": 1975,
      "releaseTitle": "A Night at the Opera",
      "releaseId": "…"
    }
  ]
}
```

`artist` is the full credit string (e.g. `Queen & David Bowie`). `releaseYear` is the earliest valid year from the recording and its releases, or `null`. Suggestions with the same title and artist (remasters, compilations) are collapsed into one, keeping the earliest year.

### `GET /api/song/:mbid[?release=<releaseMbid>]`

Looks up the recording with `inc=artist-credits+releases+release-groups`.

```json
{
  "cached": false,
  "song": {
    "id": "…", "title": "Bohemian Rhapsody", "artist": "Queen", "lengthMs": 354000,
    "year": 1975,
    "earliestYear": 1975, "earliestDate": "1975-10-31", "earliestSource": null,
    "edition": {
      "releaseId": "…", "releaseTitle": "A Night at the Opera (2011 remaster)",
      "date": "2011-03-14", "year": 2011, "country": "XE", "status": "Official",
      "differsFromEarliest": true
    },
    "releaseCount": 3
  }
}
```

- `earliestYear` is the earliest valid year across the recording's own first-release date, every release date, and every release group's first-release date.
- `edition` describes the release passed as `?release=` (the UI passes the release shown in the suggestion). It is `null` when no release is given or it isn't on this recording.
- `year` is `earliestYear`, else the edition's year, else `null`.

Errors are JSON `{ error, code, retryAfterSeconds? }`: `400` bad ID, `404` unknown recording, `503` rate limited or queue full (with a `Retry-After` header), `502` MusicBrainz unreachable.

Responses carry `X-Cache: HIT` or `MISS`. Successful responses are publicly cacheable (`search`: 5 min in browsers, 1 h on a CDN; `song`: 1 h / 1 day), so a CDN in front of the app takes load off the queue too.

### `GET /api/health`

`{ "status": "ok", "queue": { "pending", "minIntervalMs" }, "cache": { "search", "song" } }`. Never calls MusicBrainz; use it for load-balancer and container health checks.

## Rate limiting and caching

MusicBrainz allows about 1 request per second per IP and answers `503` above that. SongYear handles it in `src/lib/rateLimiter.ts` and `src/lib/cache.ts`:

1. **Cache first.** Search results (keyed by the lowercased, trimmed query) and song lookups (keyed by recording ID) live in an in-memory TTL cache capped at 1,000 entries each. A hit returns immediately and never touches the queue.
2. **One shared request per miss.** If several requests miss on the same key at once, they share a single outbound call.
3. **A single FIFO queue.** Every outbound call waits its turn. A call starts only after the previous one has finished *and* at least `MB_MIN_INTERVAL_MS` (default 1100 ms, never under 1000 ms) has passed since the previous start. So the rate can't exceed 1 request per second however many users are searching.
4. **Cancelled requests leave the queue.** When the browser aborts a stale autocomplete request, the server request's signal fires and a job that hasn't started yet is removed, so it doesn't use up a slot. A shared call is only cancelled once every waiting caller has gone.
5. **Back-pressure.** When `MB_MAX_QUEUE` jobs are waiting, new ones get `503` with an estimated `Retry-After` straight away instead of waiting for minutes.
6. **503 from MusicBrainz** is retried once (after `Retry-After` or 2 s, back through the queue). If it fails again, the API returns `503` and the UI shows a "MusicBrainz is busy" state with a Retry button.

The queue and caches are per server process (stored on `globalThis` so dev hot reloads don't create a second queue). If you run several instances behind one IP, they each have their own queue, so you'd need a shared limiter (e.g. Redis) or a single instance. See *Known limitations*.

## Frontend behaviour

- Typing is debounced by **350 ms**. When the query changes, any request still running is aborted with `AbortController`, and late responses from superseded requests are ignored. Only changes to the trimmed query count, so a trailing space doesn't re-send.
- Keyboard: `ArrowDown` / `ArrowUp` move through suggestions, `Enter` picks (the first one if none is highlighted), `Escape` closes the list (a second `Escape` clears the input). Mouse clicks work too. The input is an ARIA combobox.
- States: searching, no results, error with Retry, and rate limited with Retry. Network failures and `503`s are shown, never thrown.
- The year is shown large, or "Year unknown". When the chosen edition is from a later year than the original, a note says so.
- The last 10 viewed songs are saved in `localStorage` (`songyear:recent`) and can be reopened or cleared. If storage is blocked, the list simply doesn't persist.

## Known edge cases

- **Reissues vs. original releases.** A recording that appears on a 2011 remaster usually also appears on the 1975 album, and the release group's first-release date points back to the original. SongYear shows the earliest of these as the year and the picked edition separately. Note that MusicBrainz often has a *separate recording* for a remaster, live version or re-recording; those genuinely have later years. Search collapses identical title + artist pairs to the earliest one, but a "(2011 remaster)" recording with a different title or disambiguation stays separate.
- **Release group dates can be earlier than the recording.** If a recording was added to a later edition of an album (a bonus track, say), the release group's first-release date is the album's original date, which predates that track. SongYear still uses it as "earliest", which can be a year too early for bonus tracks.
- **Partial dates.** MusicBrainz dates can be `YYYY`, `YYYY-MM` or `YYYY-MM-DD`. All three parse; only the year is required. Within the same year, a more precise date sorts first.
- **Missing or bad dates.** Empty, missing, `????`, `0000` or malformed dates are ignored. If nothing is left, the year is `null` and the UI says "Year unknown". An impossible month or day (`1999-13-01`) keeps the year and drops the rest.
- **Search relevance.** Results are ranked by MusicBrainz. Very common titles ("Intro", "Home") return many unrelated recordings; adding the artist's name narrows them.
- **Cold searches are slow under load.** With one request per second shared by everyone, a busy server queues searches. The cache helps for common queries; uncommon ones may wait a few seconds or get a `503`.

## Deploying

### GitHub Pages (static, no server)

The live site is **https://maxgalm.github.io/songyear/**. Every push to `main` runs `.github/workflows/pages.yml`, which tests, builds a static export and publishes it to the `gh-pages` branch. If the site doesn't appear, open the repository's **Settings → Pages** and set the source to **Deploy from a branch → `gh-pages` / root**.

GitHub Pages can only serve files, so the static build (`npm run build:static`, which sets `NEXT_PUBLIC_STATIC_EXPORT=1`) has no `/api` routes. Instead, each visitor's browser calls MusicBrainz directly, using the same code as the server:

- **Rate limit:** each browser tab has its own queue with 1.1 s spacing. MusicBrainz limits per IP address, and every visitor has their own, so each stays under 1 request per second.
- **Cache:** in memory for the open tab (search 1 h, songs 24 h). Recently viewed songs stay in `localStorage` as usual.
- **User-Agent:** browsers don't let a page set `User-Agent`, so MusicBrainz sees the visitor's normal browser string. That is the expected setup for client-side apps; the server build still sends `SongYear/0.1.0 (…)`.
- **Errors:** if MusicBrainz answers an overload error without CORS headers, the browser can't read it, so the app shows "Couldn't reach MusicBrainz… retry" instead of the rate-limit message.
- Build-time options: `NEXT_PUBLIC_BASE_PATH` (e.g. `/songyear`) and, for testing, `NEXT_PUBLIC_MUSICBRAINZ_BASE_URL`.

To preview the static build locally: `npm run build:static && npx serve out`.

### Server build

The server build keeps the original design: the browser talks only to SongYear's `/api`, and the server holds one queue and cache for everyone. Use it if you want caching shared across visitors or a custom User-Agent.

SongYear needs **one long-running Node.js process**. The rate limiter and caches live in that process's memory, and the 1 request/second budget is per IP address.

#### Docker

```bash
docker build -t songyear .
docker run -d -p 3000:3000 --restart unless-stopped --name songyear songyear
# optional: -e USER_AGENT_CONTACT=you@example.com
```

The image uses Next.js's standalone output (about 330 MB, Node 22 Alpine), runs as a non-root user, and has a `HEALTHCHECK` on `/api/health`. Put it behind any reverse proxy or host that runs containers (Fly.io, Render, Railway, a VPS with Caddy or nginx, and so on).

#### Without Docker

```bash
npm ci
npm run build
npm start            # PORT=3000 by default
```

#### Things to know

- **Run a single instance.** Each instance has its own queue. Two instances behind the same outbound IP could together send 2 requests/second and get `503`s from MusicBrainz. Scale up rather than out, or replace the queue with a shared limiter (e.g. Redis) first.
- **Serverless hosts (Vercel, Netlify, AWS Lambda) are not a good fit.** Each function instance gets its own memory, so the queue and cache don't hold across instances and cold starts lose the cache. The app runs there, but the 1 req/s guarantee doesn't.
- **Security headers** are set in `next.config.ts`: a strict Content-Security-Policy (production only), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy` and `Permissions-Policy`. The browser only ever talks to this app.
- **Load.** One request per second shared by everyone is the hard ceiling for cache misses. The cache and CDN headers absorb repeated queries; `MB_MAX_QUEUE` (default 50, roughly 55 s of waiting) caps how long a request can queue before getting a fast `503`.

## Testing

```bash
npm test
```

The suites in `tests/` cover:

- `useDebouncedSearch.test.tsx`: rapid typing sends one request after 350 ms; a superseded request is aborted and its late result ignored; whitespace-only changes don't re-send; nothing is sent under 2 characters; `503` and network failures become states.
- `rateLimiter.test.ts`: concurrent jobs start ≥ 1000 ms apart; a slow job holds the next one; aborted jobs leave the queue; a full queue rejects; concurrent searches through the real client are spaced and carry the User-Agent; cache hits return while the queue is busy, without an outbound call; identical concurrent misses share one call; a `503` is retried once and then surfaces.
- `dates.test.ts` and `normalize.test.ts`: `YYYY`, `YYYY-MM`, `YYYY-MM-DD`, missing and malformed dates; earliest-year selection; edition detection.
- `query.test.ts`: title-or-artist matching, `X by Y` splitting, Lucene escaping, operator words, length caps.

### Running against a mock MusicBrainz

`scripts/mock-musicbrainz.mjs` is a small fake of the two endpoints SongYear uses. Like the real one it returns `503` when requests arrive less than 1000 ms apart, and it logs each request's gap and User-Agent, which makes it easy to watch the queue at work:

```bash
node scripts/mock-musicbrainz.mjs &
MUSICBRAINZ_BASE_URL=http://localhost:4999/ws/2 npm run dev
# try: bohemian, pressure bowie, bohemian demo (no date)
curl localhost:4999/__log   # arrival gaps between outbound requests
```

## Project structure

```
src/
  app/
    api/search/route.ts        GET /api/search
    api/song/[mbid]/route.ts   GET /api/song/:mbid
    api/health/route.ts        GET /api/health
    page.tsx, layout.tsx, error.tsx, not-found.tsx, globals.css
  components/                  SongYearApp, SongSearch (combobox), SongDetailCard
  hooks/                       useDebouncedSearch, useRecentSongs
  lib/
    rateLimiter.ts             FIFO queue with minimum spacing
    cache.ts                   TTL cache with shared in-flight loads
    musicbrainz.ts             MusicBrainz client (User-Agent, 503 retry)
    dates.ts                   partial-date parsing
    normalize.ts               search query building, response normalization
    service.ts                 wires cache + queue + client; one per process
    config.ts                  environment variables
scripts/mock-musicbrainz.mjs   fake MusicBrainz for local testing
Dockerfile                     production image (standalone server)
tests/                         Vitest suites
```

## Data

Song data comes from MusicBrainz and is available under [their licenses](https://musicbrainz.org/doc/About/Data_License). Please keep `USER_AGENT_CONTACT` accurate and respect their [rate limits](https://musicbrainz.org/doc/MusicBrainz_API/Rate_Limiting).
