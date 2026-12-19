import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // Page scans are 1280px-wide PNGs (120KB–1.4MB). Serve resized WebP via next/image.
    formats: ["image/webp"],
    qualities: [85],
    // ponytail: two widths only — the prod disk is small and the optimizer cache is per-variant.
    // A server cron prunes .next/cache/images entries older than 30 days.
    deviceSizes: [640, 1280],
    // Source files are immutable static scans — keep optimized variants for a year.
    minimumCacheTTL: 60 * 60 * 24 * 365,
  },
  async redirects() {
    // The Community Fixes pages were retired (2026-09); send indexed URLs to the model hub.
    return [{ source: "/:model/fixes/:path*", destination: "/:model", permanent: true }];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "geolocation=(), microphone=(), camera=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
