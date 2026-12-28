import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { Serwist } from "serwist";

// Serwist service worker (replaces the old next-pwa / hand-written
// public/sw.js offline shell). @serwist/next compiles this to
// public/sw.js at build time and injects the precache manifest.
// Runtime caching uses Serwist's defaultCache (static assets
// cache-first, pages network-first with cache fallback); API
// responses are not precached. Update flow must be live-tested
// before this branch is merged/deployed.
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
  runtimeCaching: defaultCache,
});

serwist.addEventListeners();
