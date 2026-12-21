// Pure helpers for holiday entries on the calendar and salary calculator.

import { storedDayKey } from "./dayStats";
import type { Holiday } from "./types";

type HolidayLike = Pick<Holiday, "name" | "durationMinutes"> | null | undefined;

/** True for half-day holidays (240 min or "half day" in the name). */
export function isHalfDayEntry(h: HolidayLike): boolean {
  if (!h) return false;
  return h.durationMinutes === 240 || Boolean(h.name && h.name.toLowerCase().includes("half day"));
}

/** Keeps only the fields the calendar uses when mapping holiday responses from the API. */
export function preserveHoliday(h: Holiday): Holiday {
  return {
    id: h.id,
    name: h.name,
    date: h.date,
    durationMinutes: h.durationMinutes,
  };
}

/**
 * Classifies a month's holidays for the salary calculator.
 * Half days count 0.5 days off.
 */
export function classifyMonthHolidays(monthHolidays: Holiday[]): {
  extraOffs: number;
  reducedHours: number;
  byDay: Record<string, Holiday>;
} {
  let extraOffs = 0;
  let reducedHours = 0;
  const byDay: Record<string, Holiday> = {};

  for (const h of monthHolidays) {
    const key = storedDayKey(h.date);
    if (!byDay[key]) byDay[key] = h;
    if (h.durationMinutes === null) {
      extraOffs += 1.0;
    } else if (isHalfDayEntry(h)) {
      extraOffs += 0.5;
    } else {
      reducedHours += (h.durationMinutes || 0) / 60;
    }
  }

  return { extraOffs, reducedHours, byDay };
}
