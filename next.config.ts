import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

// The browser only ever talks to this app; MusicBrainz is called from the server.
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'", // Next.js inlines its bootstrap scripts
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
  // Dev mode needs eval for fast refresh, so the CSP is production-only.
  ...(isProd ? [{ key: "Content-Security-Policy", value: csp }] : []),
];

// Static export for GitHub Pages (NEXT_PUBLIC_STATIC_EXPORT=1). See src/lib/runtime.ts.
const isStatic = process.env.NEXT_PUBLIC_STATIC_EXPORT === "1";
// e.g. "/songyear" when served from https://<user>.github.io/songyear/
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || undefined;

const nextConfig: NextConfig = isStatic
  ? {
      reactStrictMode: true,
      output: "export",
      basePath,
      trailingSlash: true,
      // A static export can't contain API route handlers. Only .tsx files are routes in
      // this mode, which leaves out src/app/api/**/route.ts; pages and layouts are .tsx.
      pageExtensions: ["tsx"],
    }
  : {
      reactStrictMode: true,
      poweredByHeader: false,
      // Self-contained server bundle for the Docker image (node .next/standalone/server.js).
      output: "standalone",
      async headers() {
        return [{ source: "/:path*", headers: securityHeaders }];
      },
    };

export default nextConfig;
