import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // `pg` loads its native/pure-JS drivers with runtime requires; keeping it
  // out of the bundle lets Next emit it as a plain Node dependency.
  serverExternalPackages: ["pg"],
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
