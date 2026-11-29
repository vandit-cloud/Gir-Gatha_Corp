import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

// Quick-tunnel testing (cloudflared) only — never trusted in production.
const devTunnelOrigins = isDev ? ["*.trycloudflare.com"] : [];

const securityHeaders = [
  // Browsers remember to use HTTPS only for this host for a year.
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  // No other site may embed these pages in a frame (clickjacking).
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
  // Stops the browser from guessing a file's type (e.g. running an upload as script).
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Other sites see only our origin, never full URLs (which can carry record ids).
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // The app uses none of these device features.
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  output: "standalone",
  // Don't advertise the framework in an x-powered-by header.
  poweredByHeader: false,
  allowedDevOrigins: devTunnelOrigins,
  experimental: {
    // Enables forbidden() so missing permissions render a 403 page (src/app/forbidden.tsx).
    authInterrupts: true,
    serverActions: {
      // Uploads go through Server Actions; default limit is 1 MB but storage.ts allows 10 MB files.
      bodySizeLimit: "11mb",
      allowedOrigins: devTunnelOrigins,
    },
  },
  headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
