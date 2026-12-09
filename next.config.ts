import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page in Vistrel Cloud is per-user and per-tenant, so we render
  // dynamically and leave Cache Components off until we have public pages.
  cacheComponents: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  images: {
    remotePatterns: [{ protocol: "https", hostname: "*.supabase.co" }],
  },
};

export default nextConfig;
