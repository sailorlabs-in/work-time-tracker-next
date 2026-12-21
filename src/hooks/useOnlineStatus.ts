"use client";

import { useState, useEffect, useSyncExternalStore } from "react";

export interface OnlineStatus {
  isOnline: boolean;
  isServerReachable: boolean;
}

const HEALTH_PING_MS = 30_000; // 30 seconds
const HEALTH_URL = "/api/health";

function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}
const getOnline = () => navigator.onLine;
const getOnlineServer = () => true;

/**
 * useOnlineStatus
 *
 * Tracks real connectivity by combining two signals:
 *  1. browser navigator.onLine + online/offline events
 *  2. periodic lightweight ping to /api/health (server-reachable check)
 *
 *  - isOnline: false  → no network at all
 *  - isServerReachable: false → network down, or network up but server down
 */
export function useOnlineStatus(): OnlineStatus {
  const isOnline = useSyncExternalStore(subscribeOnline, getOnline, getOnlineServer);
  const [serverReachable, setServerReachable] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const ping = async () => {
      if (!navigator.onLine) return;
      try {
        const res = await fetch(HEALTH_URL, {
          method: "GET",
          cache: "no-store",
          signal: AbortSignal.timeout(5000),
        });
        if (!cancelled) setServerReachable(res.ok);
      } catch {
        if (!cancelled) setServerReachable(false);
      }
    };

    // Skip the periodic ping while the tab is hidden; re-check on return.
    const periodic = () => {
      if (document.visibilityState === "visible") void ping();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void ping();
    };

    void ping();
    const interval = setInterval(periodic, HEALTH_PING_MS);
    window.addEventListener("online", ping);
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      clearInterval(interval);
      window.removeEventListener("online", ping);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return { isOnline, isServerReachable: isOnline && serverReachable };
}
