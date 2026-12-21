// Pure leave helpers (no DB): shared by the leave API, getHolidays() and the
// insights API. Calendar days are "YYYY-MM-DD" keys stored as UTC midnight.

import { addDaysToKey, dateKeyToDbDate } from "@/lib/time";
import { isWeekendOffDay, type WeekendPolicyData } from "@/lib/weekendPolicy";

export const LEAVE_TYPES = ["casual", "sick", "earned", "unpaid", "other"] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];

export const LEAVE_DAY_PARTS = ["full", "first_half", "second_half"] as const;
export type LeaveDayPart = (typeof LEAVE_DAY_PARTS)[number];

export const LEAVE_STATUSES = ["pending", "approved", "rejected", "cancelled"] as const;
export type LeaveStatus = (typeof LEAVE_STATUSES)[number];

export const MAX_LEAVE_DAYS = 31;

/** Stored Date (UTC midnight) → "YYYY-MM-DD". */
export function dbDateToKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Inclusive number of calendar days between two keys (end ≥ start). */
export function daysInclusive(startKey: string, endKey: string): number {
  return Math.round((dateKeyToDbDate(endKey).getTime() - dateKeyToDbDate(startKey).getTime()) / 86_400_000) + 1;
}

/** Every day key from start to end (inclusive). */
export function eachDayKey(startKey: string, endKey: string): string[] {
  const out: string[] = [];
  for (let k = startKey; k <= endKey; k = addDaysToKey(k, 1)) out.push(k);
  return out;
}

/** Inclusive [start, end] key ranges overlap. */
export function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

/** Weekend check for a day key, independent of the server's timezone. */
export function isWeekendOffKey(dateKey: string, policy: WeekendPolicyData): boolean {
  const [y, m, d] = dateKey.split("-").map(Number);
  return isWeekendOffDay(new Date(y, m - 1, d), policy);
}

export interface LeaveLike {
  id: string;
  startDate: Date;
  endDate: Date;
  dayPart: string;
  leaveType: string;
}

/** Holiday-shaped entry for one day of approved leave. */
export interface LeaveHolidayEntry {
  id: string; // "leave-<leaveId>-<YYYY-MM-DD>"
  name: string; // "Leave (sick)" | "Leave (sick, half day)"
  date: string; // ISO, UTC midnight of the day
  durationMinutes: number | null; // null = full day, else minutes off
  createdAt: string;
  isLeave: true;
  leaveId: string;
  leaveType: string;
  dayPart: string;
}

export interface ExpandLeaveOptions {
  policy: WeekendPolicyData;
  /** User's daily work target in minutes (workHours * 60 + workMinutes). */
  dailyWorkMinutes: number;
  /** Optional inclusive day-key window to clip to. */
  rangeStartKey?: string;
  rangeEndKey?: string;
  /** Days that already are a full-day holiday (skipped to avoid double counting). */
  fullHolidayKeys?: Set<string>;
  createdAt?: Date;
}

/**
 * One entry per working day of each leave. Weekend-off days (per the
 * effective policy) and full-day holidays are skipped, so time off is never
 * counted twice.
 */
export function expandLeavesToHolidays(leaves: LeaveLike[], opts: ExpandLeaveOptions): LeaveHolidayEntry[] {
  const out: LeaveHolidayEntry[] = [];
  const createdAt = (opts.createdAt ?? new Date(0)).toISOString();
  for (const leave of leaves) {
    let start = dbDateToKey(leave.startDate);
    let end = dbDateToKey(leave.endDate);
    if (opts.rangeStartKey && start < opts.rangeStartKey) start = opts.rangeStartKey;
    if (opts.rangeEndKey && end > opts.rangeEndKey) end = opts.rangeEndKey;
    if (start > end) continue;

    const half = leave.dayPart === "first_half" || leave.dayPart === "second_half";
    const durationMinutes = half ? Math.round(Math.max(0, opts.dailyWorkMinutes) / 2) : null;
    const name = half ? `Leave (${leave.leaveType}, half day)` : `Leave (${leave.leaveType})`;

    for (const key of eachDayKey(start, end)) {
      if (isWeekendOffKey(key, opts.policy)) continue;
      if (opts.fullHolidayKeys?.has(key)) continue;
      out.push({
        id: `leave-${leave.id}-${key}`,
        name,
        date: dateKeyToDbDate(key).toISOString(),
        durationMinutes,
        createdAt,
        isLeave: true,
        leaveId: leave.id,
        leaveType: leave.leaveType,
        dayPart: leave.dayPart,
      });
    }
  }
  return out;
}

/** Working days a leave request covers (weekend-off days excluded; halves = 0.5). */
export function countLeaveDays(leave: LeaveLike, policy: WeekendPolicyData): number {
  const days = eachDayKey(dbDateToKey(leave.startDate), dbDateToKey(leave.endDate)).filter(
    (k) => !isWeekendOffKey(k, policy),
  ).length;
  return leave.dayPart === "full" ? days : days * 0.5;
}
