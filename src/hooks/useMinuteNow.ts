"use client";

import { useSyncExternalStore } from "react";

// A coarse clock for relative timestamps ("5 min ago"): ticks once a minute,
// shared by every subscriber. Returns 0 during SSR / hydration.

let value = 0;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function subscribe(cb: () => void) {
  listeners.add(cb);
  if (listeners.size === 1) {
    value = Date.now();
    timer = setInterval(() => {
      value = Date.now();
      listeners.forEach((l) => l());
    }, 60_000);
  }
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

function getSnapshot() {
  if (!value) value = Date.now();
  return value;
}

const getServerSnapshot = () => 0;

export function useMinuteNow(): number {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** "just now" / "5 min ago" / "3 h ago" / "2 days ago" / "in 5 min". */
export function formatRelative(iso: string | number, now: number): string {
  const t = typeof iso === "number" ? iso : new Date(iso).getTime();
  if (!now || !Number.isFinite(t)) return "";
  const diff = now - t;
  const abs = Math.abs(diff);
  const future = diff < 0;
  const fmt = (n: number, unit: string) => (future ? `in ${n} ${unit}` : `${n} ${unit} ago`);
  if (abs < 45_000) return "just now";
  const min = Math.round(abs / 60_000);
  if (min < 60) return fmt(min, "min");
  const h = Math.round(abs / 3_600_000);
  if (h < 24) return fmt(h, "h");
  const d = Math.round(abs / 86_400_000);
  if (d < 30) return fmt(d, d === 1 ? "day" : "days");
  const mo = Math.round(d / 30);
  if (mo < 12) return fmt(mo, mo === 1 ? "month" : "months");
  const y = Math.round(d / 365);
  return fmt(y, y === 1 ? "year" : "years");
}
