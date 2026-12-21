"use client";

import { useSyncExternalStore } from "react";
import { localDateKey } from "@/lib/time";

// One shared clock for the whole page. Components that display live values
// subscribe with useNow(); nothing else re-renders on the 1 s tick.
// The clock is corrected by the server offset measured in useServerTime.

let offsetMs = 0;

/** Current time in ms, corrected by the measured server offset. */
export function serverNow(): number {
  return Date.now() + offsetMs;
}

export function setClockOffset(ms: number): void {
  if (!Number.isFinite(ms) || ms === offsetMs) return;
  offsetMs = ms;
  if (secondListeners.size) {
    nowValue = serverNow();
    secondListeners.forEach((l) => l());
  }
  refreshDayKey();
}

// ── 1-second ticker ─────────────────────────────────────────────────────────

let nowValue = 0;
const secondListeners = new Set<() => void>();
let secondTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleSecond() {
  // Align ticks to the second boundary so every clock on the page flips together.
  const delay = 1000 - (serverNow() % 1000) + 5;
  secondTimer = setTimeout(() => {
    nowValue = serverNow();
    secondListeners.forEach((l) => l());
    scheduleSecond();
  }, delay);
}

function subscribeSecond(cb: () => void) {
  secondListeners.add(cb);
  if (secondListeners.size === 1) {
    nowValue = serverNow();
    scheduleSecond();
  }
  return () => {
    secondListeners.delete(cb);
    if (secondListeners.size === 0 && secondTimer) {
      clearTimeout(secondTimer);
      secondTimer = null;
    }
  };
}

const noopSubscribe = () => () => {};

function getNowSnapshot() {
  if (!nowValue) nowValue = serverNow();
  return nowValue;
}

const getNowServerSnapshot = () => 0;

/**
 * Live server-corrected time, updated once per second while `enabled`.
 * Returns 0 during SSR/hydration — render a placeholder for 0.
 */
export function useNow(enabled = true): number {
  return useSyncExternalStore(enabled ? subscribeSecond : noopSubscribe, getNowSnapshot, getNowServerSnapshot);
}

// ── Local calendar day ──────────────────────────────────────────────────────

let dayKey: string | null = null;
const dayListeners = new Set<() => void>();
let dayTimer: ReturnType<typeof setTimeout> | null = null;

function refreshDayKey() {
  if (!dayListeners.size) {
    dayKey = null;
    return;
  }
  const k = localDateKey(serverNow());
  if (k !== dayKey) {
    dayKey = k;
    dayListeners.forEach((l) => l());
  }
}

function scheduleMidnight() {
  const now = serverNow();
  const next = new Date(now);
  next.setHours(24, 0, 1, 0);
  // Re-check at least hourly: timers are throttled in background tabs and the
  // device may sleep through midnight.
  dayTimer = setTimeout(
    () => {
      refreshDayKey();
      scheduleMidnight();
    },
    Math.min(next.getTime() - now, 60 * 60 * 1000),
  );
}

function onWake() {
  if (document.visibilityState === "visible") refreshDayKey();
}

function subscribeDay(cb: () => void) {
  dayListeners.add(cb);
  if (dayListeners.size === 1) {
    dayKey = localDateKey(serverNow());
    scheduleMidnight();
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("focus", onWake);
  }
  return () => {
    dayListeners.delete(cb);
    if (dayListeners.size === 0) {
      if (dayTimer) clearTimeout(dayTimer);
      dayTimer = null;
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("focus", onWake);
    }
  };
}

function getDaySnapshot() {
  if (dayKey === null) dayKey = localDateKey(serverNow());
  return dayKey;
}

const getDayServerSnapshot = () => null;

/** Today's local date key ("YYYY-MM-DD"); null during SSR/hydration. Flips at midnight. */
export function useTodayKey(): string | null {
  return useSyncExternalStore(subscribeDay, getDaySnapshot, getDayServerSnapshot);
}
