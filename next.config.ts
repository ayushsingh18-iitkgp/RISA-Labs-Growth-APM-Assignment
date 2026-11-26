import type { NextConfig } from "next";

// GitHub Pages serves a project site under /<repo-name>. The deploy workflow sets NEXT_PUBLIC_BASE_PATH;
// leave it empty for local runs or a user/org site (<name>.github.io).
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

const nextConfig: NextConfig = {
  output: "export", // fully static: no server needed
  basePath,
  assetPrefix: basePath || undefined,
  trailingSlash: true,
  images: { unoptimized: true },
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
};

export default nextConfig;
