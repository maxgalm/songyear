/**
 * Static mode is for hosts that only serve files, such as GitHub Pages. There is no
 * SongYear server, so the browser calls MusicBrainz itself, through the same rate-limited
 * queue and cache the server uses. Set at build time with NEXT_PUBLIC_STATIC_EXPORT=1.
 */
export const STATIC_MODE = process.env.NEXT_PUBLIC_STATIC_EXPORT === "1";
