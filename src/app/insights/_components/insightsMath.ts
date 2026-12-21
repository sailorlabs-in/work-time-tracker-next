// Pure helpers for the insights page: ranges, week bucketing, scales, ticks
// and time-of-day labels. No React, no DOM — unit-tested.

import { addDaysToKey } from "@/lib/time";

export type InsightDayType = "work" | "weekend" | "holiday" | "leave";

export interface InsightDay {
  date: string; // YYYY-MM-DD
  dayType: InsightDayType;
  workedMs: number;
  breakMs: number;
  sessions: number;
  firstIn: number | null; // minutes since local midnight
  lastOut: number | null; // minutes since local midnight, may exceed 1440; null while running
  expectedMs: number;
  overtimeMinutes: number;
  isActive: boolean;
  holidayName: string | null;
}

export interface InsightTotals {
  workedMs: number;
  breakMs: number;
  expectedMs: number;
  overtimeMinutes: number;
  daysWorked: number;
  avgFirstIn: number | null;
  avgLastOut: number | null;
}

export interface InsightsResponse {
  from: string;
  to: string;
  timezone: string;
  dailyWorkMs: number;
  days: InsightDay[];
  totals: InsightTotals;
}

// ── Ranges ───────────────────────────────────────────────────────────────────

export type RangePreset = "4w" | "12w" | "thisMonth" | "lastMonth" | "thisYear" | "custom";

export const RANGE_PRESETS: { id: RangePreset; label: string }[] = [
  { id: "4w", label: "4 weeks" },
  { id: "12w", label: "12 weeks" },
  { id: "thisMonth", label: "This month" },
  { id: "lastMonth", label: "Last month" },
  { id: "thisYear", label: "This year" },
  { id: "custom", label: "Custom" },
];

export const MAX_RANGE_DAYS = 366;

function lastDayOfMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

/** Inclusive { from, to } for a preset, relative to `todayKey`. */
export function presetRange(preset: Exclude<RangePreset, "custom">, todayKey: string): { from: string; to: string } {
  const [y, m] = todayKey.split("-").map(Number);
  switch (preset) {
    case "4w":
      return { from: addDaysToKey(todayKey, -27), to: todayKey };
    case "12w":
      return { from: addDaysToKey(todayKey, -83), to: todayKey };
    case "thisMonth":
      return { from: `${todayKey.slice(0, 7)}-01`, to: todayKey };
    case "lastMonth": {
      const py = m === 1 ? y - 1 : y;
      const pm = m === 1 ? 12 : m - 1;
      const mm = String(pm).padStart(2, "0");
      return { from: `${py}-${mm}-01`, to: `${py}-${mm}-${String(lastDayOfMonth(py, pm)).padStart(2, "0")}` };
    }
    case "thisYear":
      return { from: `${y}-01-01`, to: todayKey };
  }
}

/** Inclusive day count between two keys (0 when invalid / reversed). */
export function spanDays(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 0;
  return Math.round((b - a) / 86_400_000) + 1;
}

// ── Weeks ────────────────────────────────────────────────────────────────────

/** 0 = Monday … 6 = Sunday, for a YYYY-MM-DD key. */
export function isoWeekday(key: string): number {
  const d = new Date(`${key}T00:00:00Z`).getUTCDay();
  return (d + 6) % 7;
}

/** Monday of the week containing `key`. */
export function weekStartKey(key: string): string {
  return addDaysToKey(key, -isoWeekday(key));
}

export interface WeekBucket {
  weekStart: string; // Monday
  weekEnd: string; // Sunday
  /** First / last day of the week that is inside the data. */
  firstDay: string;
  lastDay: string;
  days: number; // days of data in this week (1–7)
  partial: boolean; // fewer than 7 days of data
  workedMs: number;
  expectedMs: number;
  breakMs: number;
  overtimeMinutes: number;
  daysWorked: number;
}

/** Groups days (any order) into Monday-start weeks, oldest first. */
export function bucketWeeks(days: InsightDay[]): WeekBucket[] {
  const map = new Map<string, WeekBucket>();
  for (const d of days) {
    const ws = weekStartKey(d.date);
    let b = map.get(ws);
    if (!b) {
      b = {
        weekStart: ws,
        weekEnd: addDaysToKey(ws, 6),
        firstDay: d.date,
        lastDay: d.date,
        days: 0,
        partial: false,
        workedMs: 0,
        expectedMs: 0,
        breakMs: 0,
        overtimeMinutes: 0,
        daysWorked: 0,
      };
      map.set(ws, b);
    }
    b.days += 1;
    if (d.date < b.firstDay) b.firstDay = d.date;
    if (d.date > b.lastDay) b.lastDay = d.date;
    b.workedMs += d.workedMs;
    b.expectedMs += d.expectedMs;
    b.breakMs += d.breakMs;
    b.overtimeMinutes += d.overtimeMinutes;
    if (d.workedMs > 0) b.daysWorked += 1;
  }
  const out = [...map.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  for (const b of out) b.partial = b.days < 7;
  return out;
}

// ── Scales & ticks ───────────────────────────────────────────────────────────

/** Linear map from [d0, d1] to [r0, r1] (degenerate domains map to r0). */
export function scaleLinear(d0: number, d1: number, r0: number, r1: number): (v: number) => number {
  const span = d1 - d0;
  if (span === 0) return () => r0;
  return (v: number) => r0 + ((v - d0) / span) * (r1 - r0);
}

/** "Nice" step (1, 2, 2.5, 5 × 10^n) so that ~`count` steps cover `max`. */
export function niceStep(max: number, count = 4): number {
  if (!(max > 0)) return 1;
  const raw = max / Math.max(1, count);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  return nice * mag;
}

/**
 * Ticks from 0 up to a nice ceiling ≥ max: { ticks, max }. Picks the nice
 * step with the tightest ceiling that keeps `count - 1`…`count + 2` ticks.
 */
export function niceTicks(max: number, count = 4): { ticks: number[]; max: number } {
  const base = niceStep(max, count);
  let best = { step: base, top: Math.max(base, Math.ceil(max / base - 1e-9) * base) };
  if (max > 0) {
    const mag = Math.pow(10, Math.floor(Math.log10(base)));
    for (const m of [mag / 10, mag]) {
      for (const f of [1, 2, 2.5, 5, 10]) {
        const step = f * m;
        const top = Math.max(step, Math.ceil(max / step - 1e-9) * step);
        const n = Math.round(top / step) + 1;
        if (n > count + 2 || n < Math.max(2, count - 1)) continue;
        const bestN = Math.round(best.top / best.step) + 1;
        const closer = Math.abs(n - (count + 1)) < Math.abs(bestN - (count + 1));
        if (top < best.top - 1e-9 || (Math.abs(top - best.top) < 1e-9 && closer)) best = { step, top };
      }
    }
  }
  const ticks: number[] = [];
  for (let v = 0; v <= best.top + best.step / 1000; v += best.step) ticks.push(Math.round(v * 1000) / 1000);
  return { ticks, max: best.top };
}

/** Index step so that labels are at least `minGap` px apart with `band` px per item. */
export function labelEvery(band: number, minGap: number): number {
  if (!(band > 0)) return 1;
  return Math.max(1, Math.ceil(minGap / band));
}

// ── Time of day ──────────────────────────────────────────────────────────────

/**
 * Minutes since midnight → "09:30" (24h) or "9:30 AM" (12h). Values past
 * midnight (≥ 1440) wrap and get a "+1" day suffix.
 */
export function minutesToLabel(minutes: number, format: string = "12h"): string {
  const m = Math.round(minutes);
  const dayOffset = Math.floor(m / 1440);
  const inDay = ((m % 1440) + 1440) % 1440;
  const h = Math.floor(inDay / 60);
  const mm = String(inDay % 60).padStart(2, "0");
  const suffix = dayOffset > 0 ? ` +${dayOffset}` : dayOffset < 0 ? ` ${dayOffset}` : "";
  if (format === "24h") return `${String(h).padStart(2, "0")}:${mm}${suffix}`;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mm} ${h < 12 ? "AM" : "PM"}${suffix}`;
}

/** Hour-aligned [min, max] (minutes) covering every firstIn / lastOut, at least `minSpanH` hours tall. */
export function timeDomain(days: InsightDay[], minSpanH = 4): { min: number; max: number } {
  let lo = Infinity;
  let hi = -Infinity;
  for (const d of days) {
    if (d.firstIn !== null) {
      lo = Math.min(lo, d.firstIn);
      hi = Math.max(hi, d.firstIn);
    }
    if (d.lastOut !== null) {
      lo = Math.min(lo, d.lastOut);
      hi = Math.max(hi, d.lastOut);
    }
  }
  if (!Number.isFinite(lo)) return { min: 9 * 60, max: 18 * 60 };
  let min = Math.floor(lo / 60) * 60;
  let max = Math.ceil(hi / 60) * 60;
  if (max === min) max += 60;
  const need = minSpanH * 60 - (max - min);
  if (need > 0) {
    const before = Math.ceil(need / 120) * 60;
    min = Math.max(0, min - before);
    max = Math.max(max, min + minSpanH * 60);
  }
  return { min, max };
}

/** Hour ticks for a time domain: every 1, 2, 3 or 4 h so there are ≤ `maxTicks`. */
export function timeTicks(min: number, max: number, maxTicks = 7): number[] {
  const spanH = (max - min) / 60;
  const step = [1, 2, 3, 4, 6].find((s) => spanH / s <= maxTicks - 1) ?? 6;
  const first = Math.ceil(min / (step * 60)) * step * 60;
  const out: number[] = [];
  for (let v = first; v <= max; v += step * 60) out.push(v);
  return out;
}

// ── Formatting ───────────────────────────────────────────────────────────────

/** "7h 05m" style hours for chart labels and tooltips (sign kept). */
export function formatHours(ms: number): string {
  const sign = ms < 0 ? "−" : "";
  const totalMin = Math.round(Math.abs(ms) / 60_000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${sign}${m}m`;
  return `${sign}${h}h ${String(m).padStart(2, "0")}m`;
}

/** Short day label "Mar 3" for a key (timezone-independent). */
export function shortDay(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  });
}

/** Long day label "Mon, Mar 3, 2026". */
export function longDay(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export const DAY_TYPE_LABEL: Record<InsightDayType, string> = {
  work: "Working day",
  weekend: "Weekend off",
  holiday: "Holiday",
  leave: "Leave",
};
