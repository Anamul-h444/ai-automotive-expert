import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // API requests are handled by the separate Express backend.
  // Allows an isolated production build while `next dev` is using `.next`.
  distDir: process.env.NEXT_BUILD_DIST_DIR || ".next",
};

export default nextConfig;
