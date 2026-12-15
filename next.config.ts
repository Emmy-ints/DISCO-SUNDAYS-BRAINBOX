import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /*
   * Cache Components is off: every route in this app reads the signed-in
   * user's session via cookies(), so there is no meaningful static shell to
   * prerender yet. Revisit once a route has genuinely cacheable content.
   */
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
