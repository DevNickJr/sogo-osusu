import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry, RuntimeCaching, SerwistGlobalConfig } from "serwist";
import { ExpirationPlugin, NetworkFirst, NetworkOnly, Serwist } from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const runtimeCaching: RuntimeCaching[] =
  process.env.NODE_ENV !== "production"
    ? defaultCache
    : [
        // Never cache authenticated API responses in the SW — Dexie (IndexedDB) is our offline source of truth
        {
          matcher: ({ sameOrigin, url: { pathname } }) =>
            sameOrigin && pathname.startsWith("/api/"),
          handler: new NetworkOnly({ networkTimeoutSeconds: 15 }),
        },
        // Fast offline-ready HTML navigation cache (fixes defaultCache's Content-Type header miss & 24h expiry)
        {
          matcher: ({ request, sameOrigin, url: { pathname } }) =>
            sameOrigin &&
            request.mode === "navigate" &&
            !pathname.startsWith("/api/"),
          handler: new NetworkFirst({
            cacheName: "pages-nav",
            networkTimeoutSeconds: 4,
            plugins: [
              new ExpirationPlugin({
                maxEntries: 32,
                maxAgeSeconds: 30 * 24 * 60 * 60, // 30 days
                maxAgeFrom: "last-used",
              }),
            ],
          }),
        },
        ...defaultCache,
      ];

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching,
  fallbacks: {
    entries: [
      {
        url: "/~offline",
        matcher({ request }) {
          return request.destination === "document";
        },
      },
    ],
  },
});

serwist.addEventListeners();
