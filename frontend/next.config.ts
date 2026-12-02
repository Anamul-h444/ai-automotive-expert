import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native / Node-only packages used by the API routes must not be bundled.
  serverExternalPackages: ["mongoose", "mongodb", "pdfjs-dist", "@napi-rs/canvas"],
  distDir: process.env.NEXT_BUILD_DIST_DIR || ".next",
  poweredByHeader: false,
};

export default nextConfig;
