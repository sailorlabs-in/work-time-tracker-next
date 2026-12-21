// Per-day calculations shared by the calendar grid, the day modal,
// the salary calculator and the monthly export.
//
// Every session is attributed to the *browser-local* calendar day of its
// punch-in (localDateKey), never to the UTC day of its ISO string.

import { localDateKey, roundOvertimeMinutes, MS_PER_MINUTE } from "@/lib/time";
import type { CalendarEvent, Holiday } from "./types";

/** Local "YYYY-MM-DD" of an event / timestamp. */
export function eventDayKey(start: string | number | Date): string {
  return localDateKey(start instanceof Date ? start : new Date(start));
}

/** Holiday / note dates are stored as UTC midnight of their day key. */
export function storedDayKey(isoDate: string): string {
  return isoDate.slice(0, 10);
}

/** Local-midnight Date for a "YYYY-MM-DD" key (for weekday / weekend checks). */
export function keyToLocalDate(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export interface DaySummary {
  workMs: number;
  breakMs: number;
  hasActive: boolean;
}

/** Work / break totals per local day. Open events count up to `now`. */
export function summarizeByDay(events: CalendarEvent[], now: number = Date.now()): Record<string, DaySummary> {
  const map: Record<string, DaySummary> = {};
  for (const e of events) {
    const key = eventDayKey(e.start);
    if (!map[key]) map[key] = { workMs: 0, breakMs: 0, hasActive: false };
    const dur = Math.max(0, (e.end ? new Date(e.end).getTime() : now) - new Date(e.start).getTime());
    if (e.extendedProps.type === "work") {
      map[key].workMs += dur;
      if (e.extendedProps.isActive) map[key].hasActive = true;
    } else {
      map[key].breakMs += dur;
    }
  }
  return map;
}

/** Overtime is counted from 30 minutes, then rounded to the half hour. */
export function roundedOvertimeMs(ms: number): number {
  const min = Math.floor(ms / MS_PER_MINUTE);
  return min >= 30 ? roundOvertimeMinutes(min) * MS_PER_MINUTE : 0;
}

/** Early going is counted only above 30 minutes, then rounded to the half hour. */
export function roundedEarlyMs(ms: number): number {
  const min = Math.floor(ms / MS_PER_MINUTE);
  return min > 30 ? roundOvertimeMinutes(min) * MS_PER_MINUTE : 0;
}

type HolidayLike = Pick<Holiday, "durationMinutes"> | null | undefined;

/** Hours a user is expected to work on a day (0 on off-days / full holidays). */
export function expectedWorkMs(workDurationMs: number, isOffDay: boolean, holiday: HolidayLike): number {
  if (isOffDay || (holiday && holiday.durationMinutes === null)) return 0;
  if (holiday && holiday.durationMinutes !== null) {
    return Math.max(0, workDurationMs - holiday.durationMinutes * MS_PER_MINUTE);
  }
  return workDurationMs;
}

/**
 * Rounded overtime / early-going for one day.
 * All work on an off-day or full-day holiday is overtime.
 * Early going is not reported while a session is still running.
 */
export function computeDayBalance({
  workMs,
  hasActive,
  isOffDay,
  holiday,
  workDurationMs,
}: {
  workMs: number;
  hasActive: boolean;
  isOffDay: boolean;
  holiday: HolidayLike;
  workDurationMs: number;
}): { overtimeMs: number; earlyMs: number } {
  let overtimeMs = 0;
  let earlyMs = 0;
  if (isOffDay || (holiday && holiday.durationMinutes === null)) {
    overtimeMs = workMs;
  } else {
    const effective = expectedWorkMs(workDurationMs, false, holiday);
    if (workMs > effective) overtimeMs = workMs - effective;
    else if (!hasActive && workMs < effective) earlyMs = effective - workMs;
  }
  return { overtimeMs: roundedOvertimeMs(overtimeMs), earlyMs: roundedEarlyMs(earlyMs) };
}

/** "(2h 30m) " label used for partial-day holidays. */
export function holidayDurationLabel(durationMinutes: number): string {
  return `${Math.floor(durationMinutes / 60)}h ${durationMinutes % 60}m`;
}
