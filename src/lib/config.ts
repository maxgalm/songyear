/** Server-side configuration read from environment variables, with local-dev defaults. */

// The project's public repository: a real contact, so the app works out of the box.
// Deployments run by someone else should set USER_AGENT_CONTACT to their own email or URL.
const DEFAULT_CONTACT = "https://github.com/maxgalm/songyear";
export const MIN_ALLOWED_INTERVAL_MS = 1000;

function intFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export interface AppConfig {
  appName: string;
  appVersion: string;
  contact: string;
  userAgent: string;
  minIntervalMs: number;
  maxQueue: number;
  searchTtlMs: number;
  songTtlMs: number;
  usingDefaultContact: boolean;
  mbBaseUrl: string;
}

export function buildUserAgent(
  env: Record<string, string | undefined> = process.env,
): string {
  const name = env.APP_NAME?.trim() || "SongYear";
  const version = env.APP_VERSION?.trim() || "0.1.0";
  const contact = env.USER_AGENT_CONTACT?.trim() || DEFAULT_CONTACT;
  return `${name}/${version} (${contact})`;
}

export function getConfig(): AppConfig {
  const contact = process.env.USER_AGENT_CONTACT?.trim() || DEFAULT_CONTACT;
  return {
    appName: process.env.APP_NAME?.trim() || "SongYear",
    appVersion: process.env.APP_VERSION?.trim() || "0.1.0",
    contact,
    userAgent: buildUserAgent(),
    // Never allow faster than 1 req/s, whatever the env says.
    minIntervalMs: Math.max(MIN_ALLOWED_INTERVAL_MS, intFromEnv("MB_MIN_INTERVAL_MS", 1100)),
    maxQueue: Math.max(1, intFromEnv("MB_MAX_QUEUE", 50)),
    searchTtlMs: intFromEnv("SEARCH_CACHE_TTL_SECONDS", 3600) * 1000,
    songTtlMs: intFromEnv("SONG_CACHE_TTL_SECONDS", 86400) * 1000,
    usingDefaultContact: contact === DEFAULT_CONTACT,
    // Only for tests or a local mirror; production should use the default.
    mbBaseUrl: (process.env.MUSICBRAINZ_BASE_URL?.trim() || "https://musicbrainz.org/ws/2").replace(/\/+$/, ""),
  };
}
