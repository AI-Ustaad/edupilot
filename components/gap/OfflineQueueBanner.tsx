"use client";
import React, { useEffect, useState } from "react";
import { WifiOff, RefreshCw } from "lucide-react";
import { enqueueAction, type QueuedAction } from "@/lib/gap/core";

const KEY = "edupilot-offline-queue";
export function loadQueue(): QueuedAction[] {
  try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; }
}
export function queueOffline(action: QueuedAction) {
  localStorage.setItem(KEY, JSON.stringify(enqueueAction(loadQueue(), action)));
  window.dispatchEvent(new Event("edupilot-queue-changed"));
}

/**
 * PWA offline queue banner (gap point 8): attendance/marks taken offline
 * are queued in localStorage and synced on reconnect via the existing
 * APIs. Server wins on conflict — the notice says so honestly.
 */
export default function OfflineQueueBanner() {
  const [online, setOnline] = useState(true);
  const [count, setCount] = useState(0);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const refresh = () => { setOnline(navigator.onLine); setCount(loadQueue().length); };
    refresh();
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    window.addEventListener("edupilot-queue-changed", refresh);
    return () => { window.removeEventListener("online", refresh); window.removeEventListener("offline", refresh); window.removeEventListener("edupilot-queue-changed", refresh); };
  }, []);
  async function sync() {
    const queue = loadQueue();
    const remaining: QueuedAction[] = [];
    let applied = 0;
    for (const a of queue) {
      try {
        const url = a.kind === "attendance" ? "/api/v1/attendance" : "/api/v1/marks";
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(a.payload) });
        if (res.ok) applied++; else remaining.push(a);
      } catch { remaining.push(a); }
    }
    localStorage.setItem(KEY, JSON.stringify(remaining));
    setCount(remaining.length);
    setNotice(`Synced ${applied} offline entr${applied === 1 ? "y" : "ies"}${remaining.length ? `, ${remaining.length} still queued (server record wins on conflict)` : ""}.`);
  }
  if (online && count === 0 && !notice) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900" role="status">
      <WifiOff size={16} />
      {!online && <span>You are offline — attendance/marks will queue on this device.</span>}
      {count > 0 && <span>{count} offline entr{count === 1 ? "y" : "ies"} waiting to sync.</span>}
      {notice && <span>{notice}</span>}
      {online && count > 0 && (
        <button onClick={sync} className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 font-bold text-white hover:bg-amber-700">
          <RefreshCw size={14} /> Sync now
        </button>
      )}
    </div>
  );
}
