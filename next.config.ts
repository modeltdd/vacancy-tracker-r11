import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // the local test environment builds into its own folder so it never mixes with a normal build
  distDir: process.env.NEXT_DIST_DIR || ".next",
  serverExternalPackages: ["@electric-sql/pglite", "exceljs"],
};

export default nextConfig;
