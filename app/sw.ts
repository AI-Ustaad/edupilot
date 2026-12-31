import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { Serwist, NetworkOnly } from "serwist";

// Serwist service worker (replaces the old next-pwa / hand-written
// public/sw.js offline shell). @serwist/next compiles this to
// public/sw.js at build time and injects the precache manifest.
// Runtime caching uses Serwist's defaultCache for static assets/pages,
// but API responses must NEVER be runtime-cached: defaultCache's
// `apis` rule (NetworkFirst, 10s timeout, 24h expiry) silently served
// pre-mutation GETs after deletes/creates (30 Dec audit: deleted
// subject/report remained, totals stale). /api/* is NetworkOnly and
// the legacy `apis` cache is purged on activate.
declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    {
      matcher: ({ url }) => url.pathname.startsWith("/api/"),
      handler: new NetworkOnly(),
    },
    ...defaultCache,
  ],
});

serwist.addEventListeners();

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.delete("apis"));
});
