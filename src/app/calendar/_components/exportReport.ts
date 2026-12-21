// Day-by-day work report for any date range, shared by the PDF and Excel
// exports. Each day is one section: its totals, then its sessions.

import { addDaysToKey } from "@/lib/time";
import { isWeekendOffDay, type WeekendPolicyData } from "@/lib/weekendPolicy";
import { computeDayBalance, eventDayKey, expectedWorkMs, keyToLocalDate, summarizeByDay } from "./dayStats";
import type { CalendarEvent, Holiday } from "./types";

export type DayType = "Workday" | "Weekend" | "Holiday" | "Partial holiday";

/** Which days a report lists. */
export type DayFilter = "all" | "worked" | "workdays";

export interface ExportOptions {
  dayFilter: DayFilter;
  /** List each session (in / out) under its day. */
  includeSessions: boolean;
  includeNotes: boolean;
  includeLeave: boolean;
}

export interface ReportSession {
  /** Epoch ms. */
  startMs: number;
  /** Epoch ms; null while the session is still running. */
  endMs: number | null;
  durationMs: number;
  /** Gap until the next session of the same day, if any. */
  breakAfterMs: number | null;
  notes: string;
}

export interface ReportDay {
  date: string; // YYYY-MM-DD
  dayType: DayType;
  holidayName: string;
  leaveReason: string;
  note: string;
  workMs: number;
  breakMs: number;
  expectedMs: number;
  overtimeMs: number;
  earlyMs: number;
  hasActive: boolean;
  sessions: ReportSession[];
}

export interface ReportTotals {
  workMs: number;
  breakMs: number;
  expectedMs: number;
  overtimeMs: number;
  earlyMs: number;
  daysListed: number;
  daysWorked: number;
  leaveDays: number;
}

export interface WorkReport {
  from: string;
  to: string;
  subjectName?: string;
  generatedAt: number;
  timeFormat: string;
  options: ExportOptions;
  days: ReportDay[];
  totals: ReportTotals;
}

interface BuildInput {
  from: string;
  to: string;
  events: CalendarEvent[];
  holidaysByDay: Record<string, Holiday>;
  notesByDay: Record<string, string>;
  leavesByDay: Record<string, string>;
  weekendPolicy: WeekendPolicyData;
  workDurationMs: number;
  timeFormat: string;
  options: ExportOptions;
  subjectName?: string;
  now?: number;
}

export function buildWorkReport({
  from,
  to,
  events,
  holidaysByDay,
  notesByDay,
  leavesByDay,
  weekendPolicy,
  workDurationMs,
  timeFormat,
  options,
  subjectName,
  now = Date.now(),
}: BuildInput): WorkReport {
  const summaries = summarizeByDay(events, now);

  // Work sessions per local day, oldest first.
  const workByDay: Record<string, CalendarEvent[]> = {};
  for (const e of events) {
    if (e.extendedProps.type !== "work") continue;
    (workByDay[eventDayKey(e.start)] ??= []).push(e);
  }

  const days: ReportDay[] = [];
  const totals: ReportTotals = {
    workMs: 0,
    breakMs: 0,
    expectedMs: 0,
    overtimeMs: 0,
    earlyMs: 0,
    daysListed: 0,
    daysWorked: 0,
    leaveDays: 0,
  };

  for (let date = from; date <= to; date = addDaysToKey(date, 1)) {
    const summary = summaries[date] || { workMs: 0, breakMs: 0, hasActive: false };
    const holiday = holidaysByDay[date];
    const isOffDay = isWeekendOffDay(keyToLocalDate(date), weekendPolicy);
    const dayType: DayType = holiday
      ? holiday.durationMinutes === null
        ? "Holiday"
        : "Partial holiday"
      : isOffDay
        ? "Weekend"
        : "Workday";

    const worked = summary.workMs > 0;
    if (options.dayFilter === "worked" && !worked) continue;
    if (options.dayFilter === "workdays" && (dayType === "Weekend" || dayType === "Holiday") && !worked) continue;

    const expectedMs = expectedWorkMs(workDurationMs, isOffDay, holiday);
    const { overtimeMs, earlyMs } =
      summary.workMs > 60000
        ? computeDayBalance({ workMs: summary.workMs, hasActive: summary.hasActive, isOffDay, holiday, workDurationMs })
        : { overtimeMs: 0, earlyMs: 0 };

    const work = (workByDay[date] || []).sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
    const sessions: ReportSession[] = work.map((e, i) => {
      const startMs = new Date(e.start).getTime();
      const active = Boolean(e.extendedProps.isActive);
      const endMs = active || !e.end ? null : new Date(e.end).getTime();
      const next = work[i + 1];
      let breakAfterMs: number | null = null;
      if (next && endMs !== null) {
        const gap = new Date(next.start).getTime() - endMs;
        if (gap >= 1000) breakAfterMs = gap;
      }
      return {
        startMs,
        endMs,
        durationMs: Math.max(0, (endMs ?? now) - startMs),
        breakAfterMs,
        notes: e.extendedProps.log?.notes || "",
      };
    });

    const leaveReason = options.includeLeave ? leavesByDay[date] || "" : "";
    days.push({
      date,
      dayType,
      holidayName: holiday?.name || "",
      leaveReason,
      note: options.includeNotes ? notesByDay[date] || "" : "",
      workMs: summary.workMs,
      breakMs: summary.breakMs,
      expectedMs,
      overtimeMs,
      earlyMs,
      hasActive: summary.hasActive,
      sessions,
    });

    totals.workMs += summary.workMs;
    totals.breakMs += summary.breakMs;
    totals.expectedMs += expectedMs;
    totals.overtimeMs += overtimeMs;
    totals.earlyMs += earlyMs;
    totals.daysListed += 1;
    if (worked) totals.daysWorked += 1;
    if (leaveReason) totals.leaveDays += 1;
  }

  return { from, to, subjectName, generatedAt: now, timeFormat, options, days, totals };
}

// ── Formatting shared by both exports ────────────────────────────────────────

/** "1-1-27" (day-month-2-digit year). */
export function shortDate(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return `${d}-${m}-${String(y).slice(-2)}`;
}

/** "Fri, 1-1-27". */
export function dayLabel(key: string): string {
  return `${keyToLocalDate(key).toLocaleDateString("en-US", { weekday: "short" })}, ${shortDate(key)}`;
}

/** "7:05" — hours:minutes. */
export function hoursMinutes(ms: number | null): string {
  if (ms === null) return "";
  const totalMin = Math.floor(Math.max(0, ms) / 60000);
  return `${Math.floor(totalMin / 60)}:${String(totalMin % 60).padStart(2, "0")}`;
}

/** "+1:15" / "-0:40" / "0:00". */
export function signedHoursMinutes(ms: number): string {
  if (Math.abs(ms) < 60000) return "0:00";
  return `${ms > 0 ? "+" : "-"}${hoursMinutes(Math.abs(ms))}`;
}

/** Clock time in the user's format ("9:05 AM" / "09:05"). */
export function clock(ms: number, timeFormat: string): string {
  return new Date(ms).toLocaleTimeString("en-US", {
    hour: timeFormat === "24h" ? "2-digit" : "numeric",
    minute: "2-digit",
    hour12: timeFormat !== "24h",
  });
}

/** Holiday / leave / note text shown on a day's line. */
export function dayDetails(day: ReportDay): string {
  const parts: string[] = [];
  if (day.dayType !== "Workday") parts.push(day.holidayName ? `${day.dayType}: ${day.holidayName}` : day.dayType);
  if (day.leaveReason) parts.push(`Leave: ${day.leaveReason}`);
  if (day.note) parts.push(`Note: ${day.note}`);
  return parts.join("\n");
}

/** File name base, e.g. "work-report-1-12-26-to-31-12-26". */
export function reportFileBase(report: Pick<WorkReport, "from" | "to" | "subjectName">): string {
  const who = report.subjectName
    ? `${report.subjectName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-`
    : "";
  return `${who}work-report-${shortDate(report.from)}-to-${shortDate(report.to)}`;
}

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
