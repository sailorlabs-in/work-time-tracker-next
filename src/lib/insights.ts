// Pure per-day work aggregation for the insights API (no DB access).

import { MS_PER_HOUR, MS_PER_MINUTE, dateKeyInTz, getOtMinutes, minutesOfDayInTz, roundOvertimeMinutes } from "@/lib/time";
import { eachDayKey, isWeekendOffKey } from "@/lib/leave";
import type { WeekendPolicyData } from "@/lib/weekendPolicy";

export type InsightDayType = "work" | "weekend" | "holiday" | "leave";

export interface InsightSession {
  punchIn: Date;
  punchOut: Date | null;
  status?: string;
}

/** Holiday-like entry (admin/user holiday or expanded approved leave). */
export interface InsightOffEntry {
  date: string; // ISO, UTC midnight of the day
  name: string;
  durationMinutes: number | null; // null = full day
  isLeave?: boolean;
}

export interface InsightDay {
  date: string; // YYYY-MM-DD
  dayType: InsightDayType;
  workedMs: number;
  breakMs: number;
  sessions: number;
  firstIn: number | null; // minutes since local midnight
  lastOut: number | null; // minutes since local midnight (+1440 if it ended the next day); null while running
  expectedMs: number;
  overtimeMinutes: number;
  isActive: boolean;
  holidayName: string | null; // holiday / leave name, also for partial days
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

export interface InsightsInput {
  sessions: InsightSession[];
  tz: string;
  fromKey: string;
  toKey: string;
  now: number;
  dailyWorkMs: number;
  policy: WeekendPolicyData;
  offEntries: InsightOffEntry[];
}

/** An open session never counts for more than this. */
const MAX_OPEN_SESSION_MS = 24 * MS_PER_HOUR;
const MAX_BREAK_GAP_MS = 24 * MS_PER_HOUR;

function overtimeFor(workedMs: number, expectedMs: number): number {
  if (expectedMs > 0) return getOtMinutes(workedMs, expectedMs);
  // Off-day: everything is overtime, same 30-minute threshold + rounding.
  const min = Math.floor(workedMs / MS_PER_MINUTE);
  return min < 30 ? 0 : roundOvertimeMinutes(min);
}

/** De-duplicate by punchIn (prefer a closed copy), oldest first. */
function dedupe(sessions: InsightSession[]): InsightSession[] {
  const byIn = new Map<number, InsightSession>();
  for (const s of sessions) {
    const key = s.punchIn.getTime();
    const existing = byIn.get(key);
    if (!existing || (!existing.punchOut && s.punchOut)) byIn.set(key, s);
  }
  return [...byIn.values()].sort((a, b) => a.punchIn.getTime() - b.punchIn.getTime());
}

export function computeInsights(input: InsightsInput): { days: InsightDay[]; totals: InsightTotals } {
  const { tz, now, dailyWorkMs, policy } = input;

  const byDay = new Map<string, InsightSession[]>();
  for (const s of dedupe(input.sessions)) {
    if (s.punchIn.getTime() > now) continue;
    const key = dateKeyInTz(s.punchIn, tz);
    if (key < input.fromKey || key > input.toKey) continue;
    const list = byDay.get(key) ?? [];
    list.push(s);
    byDay.set(key, list);
  }

  const offByDay = new Map<string, InsightOffEntry[]>();
  for (const e of input.offEntries) {
    const key = e.date.slice(0, 10);
    offByDay.set(key, [...(offByDay.get(key) ?? []), e]);
  }

  const days: InsightDay[] = [];
  for (const key of eachDayKey(input.fromKey, input.toKey)) {
    const list = byDay.get(key) ?? [];
    let workedMs = 0;
    let breakMs = 0;
    let isActive = false;
    list.forEach((s, i) => {
      const inMs = s.punchIn.getTime();
      let outMs: number;
      if (s.punchOut) {
        outMs = s.punchOut.getTime();
      } else {
        isActive = true;
        outMs = Math.min(now, inMs + MAX_OPEN_SESSION_MS);
      }
      workedMs += Math.max(0, outMs - inMs);
      const next = list[i + 1];
      if (s.punchOut && next) {
        const gap = next.punchIn.getTime() - s.punchOut.getTime();
        if (gap > 0 && gap < MAX_BREAK_GAP_MS) breakMs += gap;
      }
    });

    const first = list[0];
    const last = list[list.length - 1];
    const firstIn = first ? minutesOfDayInTz(first.punchIn, tz) : null;
    let lastOut: number | null = null;
    if (last?.punchOut) {
      lastOut = minutesOfDayInTz(last.punchOut, tz);
      if (dateKeyInTz(last.punchOut, tz) > key) lastOut += 1440;
    }

    // Expected time: weekend-off → 0; full holiday/leave → 0; partial → reduced.
    const offs = offByDay.get(key) ?? [];
    const fullHoliday = offs.find((e) => e.durationMinutes === null && !e.isLeave);
    const fullLeave = offs.find((e) => e.durationMinutes === null && e.isLeave);
    let dayType: InsightDayType = "work";
    let expectedMs = dailyWorkMs;
    let holidayName: string | null = null;
    if (isWeekendOffKey(key, policy)) {
      dayType = "weekend";
      expectedMs = 0;
    } else if (fullHoliday) {
      dayType = "holiday";
      expectedMs = 0;
      holidayName = fullHoliday.name;
    } else if (fullLeave) {
      dayType = "leave";
      expectedMs = 0;
      holidayName = fullLeave.name;
    } else if (offs.length > 0) {
      const offMinutes = offs.reduce((sum, e) => sum + (e.durationMinutes ?? 0), 0);
      expectedMs = Math.max(0, dailyWorkMs - offMinutes * MS_PER_MINUTE);
      holidayName = offs.map((e) => e.name).join(", ");
      if (offs.some((e) => e.isLeave)) dayType = "leave";
    }

    days.push({
      date: key,
      dayType,
      workedMs,
      breakMs,
      sessions: list.length,
      firstIn,
      lastOut,
      expectedMs,
      overtimeMinutes: overtimeFor(workedMs, expectedMs),
      isActive,
      holidayName,
    });
  }

  const worked = days.filter((d) => d.sessions > 0);
  const firstIns = worked.map((d) => d.firstIn).filter((v): v is number => v !== null);
  const lastOuts = worked.map((d) => d.lastOut).filter((v): v is number => v !== null);
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

  const totals: InsightTotals = {
    workedMs: days.reduce((s, d) => s + d.workedMs, 0),
    breakMs: days.reduce((s, d) => s + d.breakMs, 0),
    expectedMs: days.reduce((s, d) => s + d.expectedMs, 0),
    overtimeMinutes: days.reduce((s, d) => s + d.overtimeMinutes, 0),
    daysWorked: worked.filter((d) => d.workedMs > 0).length,
    avgFirstIn: avg(firstIns),
    avgLastOut: avg(lastOuts),
  };

  return { days, totals };
}
