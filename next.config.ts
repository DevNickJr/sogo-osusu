import { spawnSync } from "node:child_process";
import withSerwistInit from "@serwist/next";

const gitRev = spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf-8" }).stdout?.trim();
const revision = gitRev || crypto.randomUUID();

const nextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

const withSerwist = withSerwistInit({
  // Precache core app shell routes so repeat visits open immediately offline
  additionalPrecacheEntries: [
    { url: "/", revision },
    { url: "/customers", revision },
    { url: "/~offline", revision },
  ],
  swSrc: "app/sw.ts",
  swDest: "public/sw.js",
  cacheOnNavigation: true,
  reloadOnOnline: false, // Never wipe in-progress forms when signal flickers back on
  disable: process.env.NODE_ENV === "development",
});

export default withSerwist(nextConfig);
