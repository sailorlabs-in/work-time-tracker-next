// Monthly report built from the data already loaded in the calendar:
// used by the CSV export and the print / PDF view.

import { formatClockTime } from "@/lib/time";
import { isWeekendOffDay, type WeekendPolicyData } from "@/lib/weekendPolicy";
import {
  computeDayBalance,
  eventDayKey,
  expectedWorkMs,
  keyToLocalDate,
  summarizeByDay,
} from "./dayStats";
import { isUnpaidLeave } from "./holidayHelpers";
import type { CalendarEvent, Holiday } from "./types";

export interface SessionRow {
  date: string;
  weekday: string;
  punchIn: string;
  punchOut: string;
  durationMs: number;
  /** Gap until the next session of the same day, if any. */
  breakAfterMs: number | null;
  notes: string;
  active: boolean;
}

export type DayType = "Workday" | "Weekend" | "Holiday" | "Partial holiday" | "Leave" | "Partial leave" | "Unpaid leave";

export interface DailyRow {
  date: string;
  weekday: string;
  workMs: number;
  breakMs: number;
  expectedMs: number;
  overtimeMs: number;
  earlyMs: number;
  dayType: DayType;
  holidayName: string;
  note: string;
}

export interface MonthReport {
  month: string; // YYYY-MM
  title: string; // "December 2026"
  sessions: SessionRow[];
  days: DailyRow[];
  totals: { workMs: number; breakMs: number; expectedMs: number; overtimeMs: number; earlyMs: number; daysWorked: number };
}

interface BuildInput {
  month: string;
  events: CalendarEvent[];
  holidaysByDay: Record<string, Holiday>;
  notesByDay: Record<string, string>;
  weekendPolicy: WeekendPolicyData;
  workDurationMs: number;
  timeFormat: string;
  now?: number;
}

const weekdayOf = (key: string) => keyToLocalDate(key).toLocaleDateString("en-US", { weekday: "short" });

export function buildMonthReport({
  month,
  events,
  holidaysByDay,
  notesByDay,
  weekendPolicy,
  workDurationMs,
  timeFormat,
  now = Date.now(),
}: BuildInput): MonthReport {
  const [year, mon] = month.split("-").map(Number);
  const daysInMonth = new Date(year, mon, 0).getDate();
  const title = new Date(year, mon - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });

  // ── Sessions ──
  const work = events
    .filter((e) => e.extendedProps.type === "work" && eventDayKey(e.start).startsWith(`${month}-`))
    .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());

  const sessions: SessionRow[] = work.map((e, i) => {
    const date = eventDayKey(e.start);
    const startMs = new Date(e.start).getTime();
    const active = Boolean(e.extendedProps.isActive);
    const endMs = e.end ? new Date(e.end).getTime() : now;
    const next = work[i + 1];
    let breakAfterMs: number | null = null;
    if (next && !active && eventDayKey(next.start) === date) {
      const gap = new Date(next.start).getTime() - endMs;
      if (gap >= 1000) breakAfterMs = gap;
    }
    return {
      date,
      weekday: weekdayOf(date),
      punchIn: formatClockTime(startMs, timeFormat),
      punchOut: active ? "running" : formatClockTime(e.end ?? null, timeFormat),
      durationMs: Math.max(0, endMs - startMs),
      breakAfterMs,
      notes: e.extendedProps.log?.notes || "",
      active,
    };
  });

  // ── Daily totals ──
  const summaries = summarizeByDay(events, now);
  const days: DailyRow[] = [];
  const totals = { workMs: 0, breakMs: 0, expectedMs: 0, overtimeMs: 0, earlyMs: 0, daysWorked: 0 };

  for (let d = 1; d <= daysInMonth; d++) {
    const date = `${month}-${String(d).padStart(2, "0")}`;
    const summary = summaries[date] || { workMs: 0, breakMs: 0, hasActive: false };
    const holiday = holidaysByDay[date];
    const isOffDay = isWeekendOffDay(keyToLocalDate(date), weekendPolicy);
    const expectedMs = expectedWorkMs(workDurationMs, isOffDay, holiday);
    const { overtimeMs, earlyMs } =
      summary.workMs > 60000
        ? computeDayBalance({ workMs: summary.workMs, hasActive: summary.hasActive, isOffDay, holiday, workDurationMs })
        : { overtimeMs: 0, earlyMs: 0 };

    let dayType: DayType = "Workday";
    if (holiday?.isLeave) {
      dayType = isUnpaidLeave(holiday)
        ? "Unpaid leave"
        : holiday.durationMinutes === null
          ? "Leave"
          : "Partial leave";
    } else if (holiday) {
      dayType = holiday.durationMinutes === null ? "Holiday" : "Partial holiday";
    } else if (isOffDay) {
      dayType = "Weekend";
    }

    days.push({
      date,
      weekday: weekdayOf(date),
      workMs: summary.workMs,
      breakMs: summary.breakMs,
      expectedMs,
      overtimeMs,
      earlyMs,
      dayType,
      holidayName: holiday?.name || "",
      note: notesByDay[date] || "",
    });

    totals.workMs += summary.workMs;
    totals.breakMs += summary.breakMs;
    totals.expectedMs += expectedMs;
    totals.overtimeMs += overtimeMs;
    totals.earlyMs += earlyMs;
    if (summary.workMs > 0) totals.daysWorked += 1;
  }

  return { month, title, sessions, days, totals };
}

/** "7:05" — hours:minutes, spreadsheet friendly. */
export function hoursMinutes(ms: number | null): string {
  if (ms === null) return "";
  const totalMin = Math.floor(Math.max(0, ms) / 60000);
  return `${Math.floor(totalMin / 60)}:${String(totalMin % 60).padStart(2, "0")}`;
}

// ── CSV ──────────────────────────────────────────────────────────────────────

/**
 * One CSV field. Cells that a spreadsheet would treat as a formula
 * (= + - @, tab, CR) are prefixed with a single quote; fields containing
 * quotes, commas or line breaks are quoted.
 */
export function csvCell(value: string | number | null | undefined): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  // BOM so Excel opens UTF-8 (₹, names, notes) correctly
  return "\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export function sessionsCsv(report: MonthReport): string {
  return toCsv([
    ["Date", "Day", "Punch in", "Punch out", "Duration (h:mm)", "Break after (h:mm)", "Notes"],
    ...report.sessions.map((s) => [
      s.date,
      s.weekday,
      s.punchIn,
      s.punchOut,
      hoursMinutes(s.durationMs),
      hoursMinutes(s.breakAfterMs),
      s.notes,
    ]),
  ]);
}

export function dailyTotalsCsv(report: MonthReport): string {
  const t = report.totals;
  return toCsv([
    [
      "Date",
      "Day",
      "Worked (h:mm)",
      "Break (h:mm)",
      "Expected (h:mm)",
      "Overtime (h:mm)",
      "Early going (h:mm)",
      "Day type",
      "Holiday",
      "Note",
    ],
    ...report.days.map((d) => [
      d.date,
      d.weekday,
      hoursMinutes(d.workMs),
      hoursMinutes(d.breakMs),
      hoursMinutes(d.expectedMs),
      hoursMinutes(d.overtimeMs),
      hoursMinutes(d.earlyMs),
      d.dayType,
      d.holidayName,
      d.note,
    ]),
    [],
    [
      "Total",
      `${t.daysWorked} days worked`,
      hoursMinutes(t.workMs),
      hoursMinutes(t.breakMs),
      hoursMinutes(t.expectedMs),
      hoursMinutes(t.overtimeMs),
      hoursMinutes(t.earlyMs),
      "",
      "",
      "",
    ],
  ]);
}

export function downloadTextFile(filename: string, content: string, mime = "text/csv;charset=utf-8"): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
