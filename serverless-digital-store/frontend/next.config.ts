import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Builds plain static files into the out/ folder, which is what S3 + CloudFront serves.
  output: "export",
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