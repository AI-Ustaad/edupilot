"use client";
import { useEffect } from "react";

/** Registers the PWA service worker (gap point 8). */
export default function ServiceWorkerRegister() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => { /* offline shell is best-effort */ });
    }
  }, []);
  return null;
}
