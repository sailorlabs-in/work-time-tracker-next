// Pure day-key helpers shared by the leave API and the insights API.
// Calendar days are "YYYY-MM-DD" keys stored as UTC midnight.

import { addDaysToKey, dateKeyToDbDate } from "@/lib/time";
import { isWeekendOffDay, type WeekendPolicyData } from "@/lib/weekendPolicy";

/** Longest range a single leave entry may cover. */
export const MAX_LEAVE_DAYS = 31;
export const MAX_LEAVE_REASON = 500;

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

/** Weekend check for a day key, independent of the server's timezone. */
export function isWeekendOffKey(dateKey: string, policy: WeekendPolicyData): boolean {
  const [y, m, d] = dateKey.split("-").map(Number);
  return isWeekendOffDay(new Date(y, m - 1, d), policy);
}
