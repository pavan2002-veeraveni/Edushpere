import fs from "fs";
import type { NextConfig } from "next";
import path from "path";

const monorepoRoot = path.join(__dirname, "../..");
const hasMonorepoLock = fs.existsSync(path.join(monorepoRoot, "package-lock.json"));

const nextConfig: NextConfig = {
  reactStrictMode: true,
  ...(hasMonorepoLock ? { outputFileTracingRoot: monorepoRoot } : {}),
  images: {
    unoptimized: true
  }
};

export default nextConfig;
