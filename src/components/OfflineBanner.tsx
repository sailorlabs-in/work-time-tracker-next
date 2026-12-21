"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import * as offlineQueue from "@/lib/offlineQueue";
import { RiWifiOffLine, RiRefreshLine, RiCheckLine, RiUploadCloud2Line } from "@remixicon/react";

/**
 * Connectivity + sync pill:
 *  - offline / server unreachable (with the number of queued changes)
 *  - "Syncing your data…" while the offline queue is replayed
 *  - "N changes pending sync · Retry now" when online but items remain
 *  - "All synced" briefly after the queue drains
 */
export default function OfflineBanner() {
  const { isOnline, isServerReachable } = useOnlineStatus();
  const isOffline = !isOnline || !isServerReachable;
  const { pending, flushing } = useSyncExternalStore(
    offlineQueue.subscribe,
    offlineQueue.getSnapshot,
    offlineQueue.getServerSnapshot,
  );

  const [justSynced, setJustSynced] = useState(false);
  const wasOfflineRef = useRef(false);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const runFlush = useCallback(() => {
    void offlineQueue.flush().then((r) => {
      if (!r.skipped && r.remaining === 0 && r.synced + r.dropped > 0) {
        setJustSynced(true);
        if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
        hideTimerRef.current = setTimeout(() => setJustSynced(false), 3000);
      }
    });
  }, []);

  // Back online → replay the queue (shares the in-flight flush with useWorkTimer).
  useEffect(() => {
    if (isOffline) {
      wasOfflineRef.current = true;
    } else if (wasOfflineRef.current) {
      wasOfflineRef.current = false;
      runFlush();
    }
  }, [isOffline, runFlush]);

  useEffect(
    () => () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    },
    [],
  );

  let variant: "offline" | "syncing" | "pending" | "synced";
  if (isOffline) variant = "offline";
  else if (flushing) variant = "syncing";
  else if (pending > 0) variant = "pending";
  else if (justSynced) variant = "synced";
  else return null;

  const changes = `${pending} change${pending === 1 ? "" : "s"}`;

  return (
    <div className={`offline-banner offline-banner--${variant}`} role="status" aria-live="polite">
      <span className="offline-banner__icon" aria-hidden="true">
        {variant === "syncing" ? (
          <RiRefreshLine size={16} className="offline-banner__spin" />
        ) : variant === "synced" ? (
          <RiCheckLine size={16} />
        ) : variant === "pending" ? (
          <RiUploadCloud2Line size={16} />
        ) : (
          <RiWifiOffLine size={16} />
        )}
      </span>

      <span className="offline-banner__text">
        {variant === "offline" && (
          <>
            {!isOnline ? "No internet connection" : "Server unreachable"}
            {pending > 0 && <span className="offline-banner__badge">{changes} pending</span>}
          </>
        )}
        {variant === "syncing" && "Syncing your data…"}
        {variant === "synced" && "All synced"}
        {variant === "pending" && (
          <>
            {changes} pending sync
            <button type="button" className="offline-banner__retry" onClick={runFlush}>
              Retry now
            </button>
          </>
        )}
      </span>
    </div>
  );
}
