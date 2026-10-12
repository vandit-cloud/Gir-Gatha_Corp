import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  allowedDevOrigins: ["*.trycloudflare.com"],
  experimental: {
    // Enables forbidden() so missing permissions render a 403 page (src/app/forbidden.tsx).
    authInterrupts: true,
    serverActions: {
      // Uploads go through Server Actions; default limit is 1 MB but storage.ts allows 10 MB files.
      bodySizeLimit: "11mb",
      allowedOrigins: ["*.trycloudflare.com"],
    },
  },
};

export default nextConfig;
