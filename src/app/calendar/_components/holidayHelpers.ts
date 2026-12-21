// Pure helpers for holiday / leave entries on the calendar and salary calculator.

import { storedDayKey } from "./dayStats";
import type { Holiday } from "./types";

type HolidayLike = Pick<Holiday, "name" | "durationMinutes" | "isLeave" | "leaveType" | "dayPart"> | null | undefined;

/** True for approved unpaid leave entries. */
export function isUnpaidLeave(h: HolidayLike): boolean {
  return Boolean(h?.isLeave && h.leaveType === "unpaid");
}

/** True for half-day holidays or half-day leaves (240 min or "half day" in the name). */
export function isHalfDayEntry(h: HolidayLike): boolean {
  if (!h) return false;
  return h.durationMinutes === 240 || Boolean(h.name && h.name.toLowerCase().includes("half day"));
}

/** Preserves leave metadata when mapping holiday responses from the API. */
export function preserveHoliday(h: Holiday): Holiday {
  const out: Holiday = {
    id: h.id,
    name: h.name,
    date: h.date,
    durationMinutes: h.durationMinutes,
  };
  if (h.isLeave) {
    out.isLeave = true;
    if (h.leaveId !== undefined) out.leaveId = h.leaveId;
    if (h.leaveType !== undefined) out.leaveType = h.leaveType;
    if (h.dayPart !== undefined) out.dayPart = h.dayPart;
  }
  return out;
}

/**
 * Classifies a month's holidays & leaves for the salary calculator.
 * Unpaid leave is excluded from paid time off (extraOffs / reducedHours / paidByDay).
 * Half days count 0.5 days off.
 */
export function classifyPaidMonthOffs(monthHolidays: Holiday[]): {
  extraOffs: number;
  reducedHours: number;
  paidByDay: Record<string, Holiday>;
} {
  let extraOffs = 0;
  let reducedHours = 0;
  const paidByDay: Record<string, Holiday> = {};

  for (const h of monthHolidays) {
    if (isUnpaidLeave(h)) continue;
    paidByDay[storedDayKey(h.date)] = h;
    const halfDay = isHalfDayEntry(h);
    if (h.durationMinutes === null) {
      extraOffs += 1.0;
    } else if (halfDay) {
      extraOffs += 0.5;
    } else {
      reducedHours += (h.durationMinutes || 0) / 60;
    }
  }

  return { extraOffs, reducedHours, paidByDay };
}
