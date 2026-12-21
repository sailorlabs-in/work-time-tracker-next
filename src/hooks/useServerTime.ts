"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { serverNow, setClockOffset } from "@/hooks/useNow";

/**
 * Fetches server time on mount and keeps a client→server offset so all timer
 * operations use the server's clock instead of the (possibly wrong) device
 * clock. The offset is published to the shared clock in useNow, so
 * `serverNow()` / `useNow()` are corrected everywhere.
 *
 * Re-syncs every 30 minutes to account for drift. `resync()` is throttled to
 * once per 5 minutes unless forced.
 */

const RESYNC_INTERVAL_MS = 30 * 60 * 1000;
const MIN_RESYNC_GAP_MS = 5 * 60 * 1000;

interface ServerTimeState {
  offset: number; // serverTime - clientTime
  isSynced: boolean;
  lastSyncAt: number | null;
  error: string | null;
}

async function fetchServerTime(): Promise<number> {
  const clientBefore = Date.now();
  const res = await fetch("/api/server-time", { cache: "no-store" });
  const clientAfter = Date.now();
  if (!res.ok) throw new Error(`Server time fetch failed: ${res.status}`);

  const data = await res.json();
  const serverTime = Number(data.serverTime);
  if (!Number.isFinite(serverTime)) throw new Error("Invalid server time");

  // The server stamped the time roughly half-way through the round trip.
  const clientAtServerTime = clientBefore + Math.floor((clientAfter - clientBefore) / 2);
  return serverTime - clientAtServerTime;
}

export function useServerTime() {
  const [state, setState] = useState<ServerTimeState>({
    offset: 0,
    isSynced: false,
    lastSyncAt: null,
    error: null,
  });
  const lastSyncRef = useRef(0);
  const inFlightRef = useRef<Promise<void> | null>(null);

  const sync = useCallback(async (force = false) => {
    if (inFlightRef.current) return inFlightRef.current;
    if (!force && Date.now() - lastSyncRef.current < MIN_RESYNC_GAP_MS) return;

    const run = (async () => {
      try {
        const offset = await fetchServerTime();
        lastSyncRef.current = Date.now();
        setClockOffset(offset);
        setState({ offset, isSynced: true, lastSyncAt: lastSyncRef.current, error: null });
      } catch (err) {
        // Keep using the previous offset (or 0 if never synced)
        setState((prev) => ({ ...prev, error: err instanceof Error ? err.message : "Sync failed" }));
      } finally {
        inFlightRef.current = null;
      }
    })();
    inFlightRef.current = run;
    return run;
  }, []);

  useEffect(() => {
    void sync(true);
    const interval = setInterval(() => void sync(true), RESYNC_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [sync]);

  return {
    /** Server-corrected Date.now(). */
    getServerNow: serverNow,
    isSynced: state.isSynced,
    lastSyncAt: state.lastSyncAt,
    timeOffset: state.offset,
    syncError: state.error,
    resync: sync,
  };
}
