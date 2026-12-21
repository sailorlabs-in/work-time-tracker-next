"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import type { DatesSetArg, DayCellContentArg, EventClickArg } from "@fullcalendar/core";
import type { DateClickArg } from "@fullcalendar/interaction";
import { RiCloseLine, RiDownload2Line, RiErrorWarningLine, RiWifiOffLine } from "@remixicon/react";
import DayDetailModal from "./DayDetailModal";
import ManualEntryPanel from "./ManualEntryPanel";
import SalaryCalculatorModal from "./SalaryCalculatorModal";
import CalendarSkeleton from "./CalendarSkeleton";
import ExportDialog from "./ExportDialog";
import LeaveFormModal from "@/components/leave/LeaveFormModal";
import LeaveDetailModal from "@/components/leave/LeaveDetailModal";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { useDialog } from "@/hooks/useDialog";
import { useMinuteNow } from "@/hooks/useMinuteNow";
import { WeekendPolicyData, DEFAULT_WEEKEND_POLICY, isWeekendOffDay } from "@/lib/weekendPolicy";
import { addDaysToKey, formatDuration, localDateKey } from "@/lib/time";
import {
  computeDayBalance,
  eventDayKey,
  holidayDurationLabel,
  storedDayKey,
  summarizeByDay,
} from "./dayStats";
import { buildWorkReport, type ExportOptions, type WorkReport } from "./exportReport";
import { preserveHoliday } from "./holidayHelpers";
import type { CalendarEvent, DayNote, Holiday } from "./types";
import { shortReason, type Leave } from "@/types/leave";

export type { CalendarEvent, DayNote, Holiday, WorkLog } from "./types";

// FullCalendar (core + plugins) is only loaded in the browser, on demand.
const FullCalendarView = dynamic(() => import("./FullCalendarView"), {
  ssr: false,
  loading: () => <CalendarSkeleton />,
});

const CALENDAR_CACHE_KEY = "wtt_calendar_cache";

interface CalendarCache {
  events: CalendarEvent[];
  holidays: Holiday[];
  notes?: DayNote[];
  leaves?: Leave[];
  cachedAt: number;
}

interface CalendarClientProps {
  initialEvents?: CalendarEvent[];
  initialHolidays?: Holiday[];
  initialNotes?: DayNote[];
  initialLeaves?: Leave[];
  /** Inclusive "YYYY-MM-DD" range the initial data was loaded for. */
  initialRange?: { start: string; end: string };
  /** When set, the calendar shows (and edits) this user's data. */
  adminUserId?: string;
  /** Shown on exported reports, e.g. the user being viewed. */
  subjectName?: string;
  timeFormat?: string;
  workDurationMs?: number;
  initialWeekendPolicy?: WeekendPolicyData;
}

// ─── Helpers ─────────────────────────────────────────────────
const msFmt = (ms: number) => formatDuration(ms, { style: "long", empty: "" });
const msFmtCompact = (ms: number) => formatDuration(ms, { style: "compact", empty: "" });

// The cache only ever holds the signed-in user's own calendar.
function saveCalendarCache(events: CalendarEvent[], holidays: Holiday[], notes?: DayNote[], leaves?: Leave[]): void {
  try {
    const cache: CalendarCache = { events, holidays, notes, leaves, cachedAt: Date.now() };
    localStorage.setItem(CALENDAR_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // localStorage full — fail silently
  }
}

const emptySubscribe = () => () => {};
const getServerCacheRaw = () => null;
function getClientCacheRaw(): string | null {
  try {
    return localStorage.getItem(CALENDAR_CACHE_KEY);
  } catch {
    return null;
  }
}

function parseCalendarCache(raw: string | null): CalendarCache | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as CalendarCache;
  } catch {
    return null;
  }
}

/** "YYYY-MM-DDT00:00:00+05:30" — local midnight, formatted like FullCalendar's startStr. */
function localMidnightIso(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  const offsetMin = -new Date(y, m - 1, d).getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMin);
  return `${key}T00:00:00${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}

interface VisibleRange {
  startStr: string;
  endStr: string;
  /** Inclusive local day keys. */
  first: string;
  last: string;
}

// ─── Manual entry dialog ──────────────────────────────────────
function ManualEntryDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const titleId = useId();
  const ref = useDialog<HTMLDivElement>(onClose);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="manual-entry-modal-card animate-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="manual-entry-modal-header">
          <span />
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
            <RiCloseLine size={20} aria-hidden="true" />
          </button>
        </div>
        <ManualEntryPanel titleId={titleId} onRefresh={onSaved} />
      </div>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────
export default function CalendarClient({
  initialEvents = [],
  initialHolidays = [],
  initialNotes = [],
  initialLeaves = [],
  initialRange,
  adminUserId,
  subjectName,
  timeFormat,
  workDurationMs = 8 * 3600000,
  initialWeekendPolicy,
}: CalendarClientProps) {
  const { isOnline, isServerReachable } = useOnlineStatus();
  const isOffline = !isOnline || !isServerReachable;
  const useCache = !adminUserId;
  const fmt = timeFormat || "12h";

  const [serverEvents, setEvents] = useState<CalendarEvent[]>(initialEvents);
  const [serverHolidays, setHolidays] = useState<Holiday[]>(initialHolidays);
  const [serverNotes, setNotes] = useState<DayNote[]>(initialNotes);
  const [serverLeaves, setLeaves] = useState<Leave[]>(initialLeaves);
  const [hasServerUpdate, setHasServerUpdate] = useState(false);
  const [weekendPolicy, setWeekendPolicy] = useState<WeekendPolicyData>(
    initialWeekendPolicy || DEFAULT_WEEKEND_POLICY,
  );
  const [dataLoading, setDataLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [dayModalDate, setDayModalDate] = useState<string | null>(null);
  const [showManualModal, setShowManualModal] = useState(false);
  const [showSalaryModal, setShowSalaryModal] = useState(false);
  const [viewLeave, setViewLeave] = useState<Leave | null>(null);
  /** Leave form: `leave` = editing it, otherwise marking new leave (optionally from `date`). */
  const [leaveForm, setLeaveForm] = useState<{ leave?: Leave; date?: string } | null>(null);
  const nowMs = useMinuteNow();
  const [currentMonth, setCurrentMonth] = useState<string>("");
  const [showExport, setShowExport] = useState(false);

  // Offline SSR fallback via useSyncExternalStore (no hydration mismatch, no setState in effect).
  const cachedRaw = useSyncExternalStore(emptySubscribe, getClientCacheRaw, getServerCacheRaw);
  const fallbackCache = useMemo(
    () => (useCache && initialEvents.length === 0 && !hasServerUpdate ? parseCalendarCache(cachedRaw) : null),
    [useCache, initialEvents.length, hasServerUpdate, cachedRaw],
  );
  const usedCache = fallbackCache !== null;

  const baseEvents = fallbackCache ? fallbackCache.events : serverEvents;
  const holidays = fallbackCache ? fallbackCache.holidays : serverHolidays;
  const notes = fallbackCache?.notes ?? serverNotes;
  const leaves = fallbackCache?.leaves ?? serverLeaves;

  // Derive running sessions growing every minute without mutating state in an effect.
  const events = useMemo(() => {
    if (!nowMs || !baseEvents.some((e) => e.extendedProps.isActive)) return baseEvents;
    const nowIso = new Date(nowMs).toISOString();
    return baseEvents.map((event) => {
      if (!event.extendedProps.isActive) return event;
      const durationMs = nowMs - new Date(event.start).getTime();
      return {
        ...event,
        end: nowIso,
        title: `Work: ${(durationMs / 3600000).toFixed(1)}h 🟢`,
      };
    });
  }, [baseEvents, nowMs]);

  const rangeRef = useRef<VisibleRange | null>(null);
  const firstRangeHandledRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const dataRef = useRef({ events: baseEvents, holidays, notes, leaves });
  useEffect(() => {
    dataRef.current = { events: baseEvents, holidays, notes, leaves };
  }, [baseEvents, holidays, notes, leaves]);

  const logsUrl = useCallback(
    (startDate: string, endDate: string) => {
      const base = adminUserId ? `/api/admin/users/${encodeURIComponent(adminUserId)}/logs` : "/api/worklog";
      return `${base}?startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}`;
    },
    [adminUserId],
  );

  const fetchLogs = useCallback(
    async (startDate: string, endDate: string) => {
      if (isOffline) return;

      // Only the latest navigation wins
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const { signal } = controller;

      setDataLoading(true);
      try {
        const policyParams = new URLSearchParams({ startDate, endDate });
        if (adminUserId) policyParams.set("userId", adminUserId);
        // FullCalendar's range strings start with the local day key; the end is exclusive.
        const leaveParams = new URLSearchParams({
          from: startDate.slice(0, 10),
          to: addDaysToKey(endDate.slice(0, 10), -1),
        });
        if (adminUserId) leaveParams.set("userId", adminUserId);

        const [res, policyRes, leaveRes] = await Promise.all([
          fetch(logsUrl(startDate, endDate), { signal }),
          fetch(`/api/user/effective-policy?${policyParams.toString()}`, { signal }),
          fetch(`/api/leave?${leaveParams.toString()}`, { signal }).catch((err) => {
            if ((err as Error)?.name === "AbortError") throw err;
            return null; // leave is decoration: never fail the whole load for it
          }),
        ]);

        let { events: nextEvents, holidays: nextHolidays, notes: nextNotes, leaves: nextLeaves } = dataRef.current;

        if (leaveRes?.ok) {
          try {
            const leaveData = await leaveRes.json();
            if (signal.aborted) return;
            if (Array.isArray(leaveData?.leaves)) {
              nextLeaves = leaveData.leaves;
              setLeaves(nextLeaves);
            }
          } catch (err) {
            if (signal.aborted) return;
            console.error("Failed to read leave:", err);
          }
        }

        if (policyRes.ok) {
          try {
            const policyData = await policyRes.json();
            if (signal.aborted) return;
            if (policyData.weekendPolicy) setWeekendPolicy(policyData.weekendPolicy);
            if (Array.isArray(policyData.holidays)) {
              nextHolidays = policyData.holidays.map((h: Holiday) => preserveHoliday(h));
              setHolidays(nextHolidays);
            }
          } catch (err) {
            if (signal.aborted) return;
            console.error("Failed to read weekend policy:", err);
          }
        }

        if (res.ok) {
          const data = await res.json();
          if (signal.aborted) return;
          if (Array.isArray(data)) {
            nextEvents = data;
          } else {
            nextEvents = data.events || [];
            // Day notes are private: only shown on your own calendar
            if (!adminUserId && Array.isArray(data.notes)) {
              nextNotes = data.notes;
              setNotes(nextNotes);
            }
          }
          setEvents(nextEvents);
          setHasServerUpdate(true);
          setLoadError("");
        } else {
          let message = "Couldn't load this period's work logs.";
          try {
            const body = await res.json();
            if (body?.error) message = body.error;
          } catch {
            // not JSON
          }
          if (signal.aborted) return;
          setLoadError(message);
        }

        if (useCache) saveCalendarCache(nextEvents, nextHolidays, nextNotes, nextLeaves);
      } catch (err) {
        if ((err as Error)?.name === "AbortError" || signal.aborted) return;
        console.error("Failed to fetch logs:", err);
        setLoadError("Couldn't reach the server to load work logs.");
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setDataLoading(false);
        }
      }
    },
    [adminUserId, isOffline, logsUrl, useCache],
  );

  useEffect(() => () => abortRef.current?.abort(), []);

  /** Re-load whatever range is currently visible. */
  const refresh = useCallback(() => {
    const r = rangeRef.current;
    if (r) fetchLogs(r.startStr, r.endStr);
  }, [fetchLogs]);

  // Coming back online: reload the visible range.
  const wasOfflineRef = useRef(isOffline);
  useEffect(() => {
    if (wasOfflineRef.current && !isOffline) refresh();
    wasOfflineRef.current = isOffline;
  }, [isOffline, refresh]);

  const handleDatesSet = (info: DatesSetArg) => {
    const midPoint = new Date(info.start.getTime() + (info.end.getTime() - info.start.getTime()) / 2);
    setCurrentMonth(`${midPoint.getFullYear()}-${String(midPoint.getMonth() + 1).padStart(2, "0")}`);

    const range: VisibleRange = {
      startStr: info.startStr,
      endStr: info.endStr,
      first: localDateKey(info.start),
      last: addDaysToKey(localDateKey(info.end), -1),
    };
    rangeRef.current = range;

    if (isOffline) return;

    // The server already rendered this range — no need to fetch it again.
    if (!firstRangeHandledRef.current) {
      firstRangeHandledRef.current = true;
      if (
        !adminUserId &&
        !usedCache &&
        initialRange &&
        range.first >= initialRange.start &&
        range.last <= initialRange.end
      ) {
        return;
      }
    }
    fetchLogs(info.startStr, info.endStr);
  };

  // ── Leave (purely visual: red day + reason) ───────────────────
  const canEditLeave = !adminUserId && !isOffline;

  const applyLeaveChange = (next: Leave[]) => {
    setLeaves(next);
    if (useCache) {
      const { events: e, holidays: h, notes: n } = dataRef.current;
      saveCalendarCache(e, h, n, next);
    }
  };
  const handleLeaveSaved = (saved: Leave) => {
    applyLeaveChange([saved, ...dataRef.current.leaves.filter((l) => l.id !== saved.id)]);
    setLeaveForm(null);
    setViewLeave(null);
  };
  const handleLeaveDeleted = (id: string) => {
    applyLeaveChange(dataRef.current.leaves.filter((l) => l.id !== id));
    setViewLeave(null);
  };

  const openDay = (dateStr: string) => {
    if (isOffline) return;
    setDayModalDate(dateStr);
  };

  const handleDateClick = (arg: DateClickArg) => openDay(arg.dateStr.slice(0, 10));
  const handleEventClick = (info: EventClickArg) => {
    if (info.event.start) openDay(localDateKey(info.event.start));
  };

  // ── Derived maps (all keyed by local "YYYY-MM-DD") ───────────
  const dailySummaryMap = useMemo(
    () => summarizeByDay(events, nowMs),
    [events, nowMs],
  );

  const holidaysMap = useMemo(() => {
    const map: Record<string, Holiday> = {};
    holidays.forEach((h) => {
      map[storedDayKey(h.date)] = h;
    });
    return map;
  }, [holidays]);

  /** Each day covered by a leave → that leave. */
  const leavesMap = useMemo(() => {
    const map: Record<string, Leave> = {};
    for (const l of leaves) {
      for (let k = l.startDate; k <= l.endDate; k = addDaysToKey(k, 1)) map[k] = l;
    }
    return map;
  }, [leaves]);

  const notesMap = useMemo(() => {
    const map: Record<string, string> = {};
    notes.forEach((n) => {
      map[storedDayKey(n.date)] = n.note;
    });
    return map;
  }, [notes]);

  // ── Month stats ──────────────────────────────────────────────
  const stats = useMemo(() => {
    if (!currentMonth) return { totalMonthHours: 0, totalDaysWorked: 0, avgHoursPerDay: 0 };
    const daily: Record<string, number> = {};
    events.forEach((e) => {
      if (e.extendedProps.type !== "work") return;
      const day = eventDayKey(e.start);
      if (!day.startsWith(`${currentMonth}-`)) return;
      const endMs = e.end ? new Date(e.end).getTime() : nowMs;
      if (!endMs) return;
      daily[day] = (daily[day] || 0) + Math.max(0, endMs - new Date(e.start).getTime()) / 3600000;
    });
    const totalHours = Object.values(daily).reduce((s, h) => s + h, 0);
    const totalDays = Object.keys(daily).length;
    return {
      totalMonthHours: totalHours,
      totalDaysWorked: totalDays,
      avgHoursPerDay: totalDays > 0 ? totalHours / totalDays : 0,
    };
  }, [events, currentMonth, nowMs]);

  // ── Export (PDF / Excel) ─────────────────────────────────────
  /** Fetches everything a report needs for [from, to] and builds it. */
  const loadExportReport = useCallback(
    async (from: string, to: string, options: ExportOptions): Promise<WorkReport> => {
      const startIso = localMidnightIso(from);
      const endIso = localMidnightIso(addDaysToKey(to, 1));
      const policyParams = new URLSearchParams({ startDate: startIso, endDate: endIso });
      const leaveParams = new URLSearchParams({ from, to });
      if (adminUserId) {
        policyParams.set("userId", adminUserId);
        leaveParams.set("userId", adminUserId);
      }

      const [logsRes, policyRes, leaveRes] = await Promise.all([
        fetch(logsUrl(startIso, endIso)),
        fetch(`/api/user/effective-policy?${policyParams.toString()}`),
        options.includeLeave ? fetch(`/api/leave?${leaveParams.toString()}`) : Promise.resolve(null),
      ]);
      if (!logsRes.ok || !policyRes.ok || (leaveRes && !leaveRes.ok)) {
        throw new Error("Couldn't load the work logs for this period. Please try again.");
      }

      const logsData = await logsRes.json();
      const policyData = await policyRes.json();
      const leaveData = leaveRes ? await leaveRes.json() : { leaves: [] };

      const rangeEvents: CalendarEvent[] = Array.isArray(logsData) ? logsData : logsData.events || [];

      const holidaysByDay: Record<string, Holiday> = {};
      for (const h of (policyData.holidays || []) as Holiday[]) holidaysByDay[storedDayKey(h.date)] = h;

      const notesByDay: Record<string, string> = {};
      if (!adminUserId && Array.isArray(logsData.notes)) {
        for (const n of logsData.notes as DayNote[]) notesByDay[storedDayKey(n.date)] = n.note;
      }

      const leavesByDay: Record<string, string> = {};
      for (const l of (leaveData.leaves || []) as Leave[]) {
        for (let k = l.startDate; k <= l.endDate; k = addDaysToKey(k, 1)) leavesByDay[k] = l.reason;
      }

      return buildWorkReport({
        from,
        to,
        events: rangeEvents,
        holidaysByDay,
        notesByDay,
        leavesByDay,
        weekendPolicy: policyData.weekendPolicy || weekendPolicy,
        workDurationMs,
        timeFormat: fmt,
        options,
        subjectName,
      });
    },
    [adminUserId, logsUrl, weekendPolicy, workDurationMs, fmt, subjectName],
  );

  // ── Day cell rendering ───────────────────────────────────────
  const dayCellClassNames = (arg: DayCellContentArg) => {
    const key = localDateKey(arg.date);
    if (leavesMap[key]) return ["fc-leave-day"];
    const hol = holidaysMap[key];
    if (hol && hol.durationMinutes === null) return ["fc-unavailable-day"];
    if (isWeekendOffDay(arg.date, weekendPolicy)) return ["fc-unavailable-day"];
    return [];
  };

  const dayCellContent = (arg: DayCellContentArg) => {
    const dateStr = localDateKey(arg.date);
    const summary = dailySummaryMap[dateStr];
    const hol = holidaysMap[dateStr];
    const weekday = arg.date.toLocaleDateString("en-US", { weekday: "short" });
    const isOffDay = isWeekendOffDay(arg.date, weekendPolicy);

    const { overtimeMs, earlyMs } =
      summary && summary.workMs > 60000
        ? computeDayBalance({
            workMs: summary.workMs,
            hasActive: summary.hasActive,
            isOffDay,
            holiday: hol,
            workDurationMs,
          })
        : { overtimeMs: 0, earlyMs: 0 };

    const note = notesMap[dateStr];
    const leave = leavesMap[dateStr];
    const fullDate = arg.date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

    return (
      <div
        className={`fc-day-cell-inner ${hol ? "has-holiday" : ""} ${leave ? "has-leave" : ""}`}
        role="button"
        tabIndex={isOffline ? -1 : 0}
        aria-label={`Open ${fullDate}${leave ? `, leave: ${leave.reason}` : ""}${hol ? `, ${hol.name}` : ""}${summary && summary.workMs > 60000 ? `, ${msFmt(summary.workMs)} worked` : ""}`}
        onClick={(e) => {
          e.stopPropagation();
          openDay(dateStr);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            openDay(dateStr);
          }
        }}
      >
        <span className="fc-daygrid-day-number">
          <span className="show-mobile-inline" style={{ marginRight: "6px", opacity: 0.6 }}>
            {weekday}
          </span>
          {arg.date.getDate()}
        </span>
        {leave && (
          <button
            type="button"
            className="doc-leave-chip"
            title={leave.reason}
            aria-label={`Leave: ${leave.reason}. Show details`}
            onClick={(e) => {
              e.stopPropagation();
              setViewLeave(leave);
            }}
            onKeyDown={(e) => e.stopPropagation()}
          >
            {shortReason(leave.reason)}
          </button>
        )}
        {overtimeMs > 0 && (
          <span className="dcs-overtime">
            <span className="hide-mobile">O.T. ({msFmt(overtimeMs)})</span>
            <span className="show-mobile-inline">+{msFmtCompact(overtimeMs)}</span>
          </span>
        )}
        {earlyMs > 0 && (
          <span className="dcs-early">
            <span className="hide-mobile">E.G. ({msFmt(earlyMs)})</span>
            <span className="show-mobile-inline">-{msFmtCompact(earlyMs)}</span>
          </span>
        )}
        {summary && summary.workMs > 60000 && (
          <div className="day-cell-summary">
            {summary.hasActive && (
              <span className="dcs-active">
                <span className="hide-mobile">🟢 Active</span>
                <span className="show-mobile-inline">🟢</span>
              </span>
            )}
            <span className="dcs-work">
              <span className="hide-mobile">⏱ {msFmt(summary.workMs)}</span>
              <span className="show-mobile-inline">⏱{msFmtCompact(summary.workMs)}</span>
            </span>
            {summary.breakMs > 60000 && (
              <span className="dcs-break">
                <span className="hide-mobile">☕ {msFmt(summary.breakMs)}</span>
                <span className="show-mobile-inline">☕{msFmtCompact(summary.breakMs)}</span>
              </span>
            )}
          </div>
        )}
        {note && (
          <span className="dcs-note" title={note}>
            📝 Note
          </span>
        )}
        {hol && (
          <div className="doc-holiday-wrapper">
            <div
              className={`doc-holiday ${hol.durationMinutes === null ? "doc-holiday-full" : "doc-holiday-partial"}`}
              title={hol.name}
            >
              {hol.durationMinutes !== null && <span>({holidayDurationLabel(hol.durationMinutes)}) </span>}
              {hol.name}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <main className="main-content calendar-page">
      {/* Page Header */}
      <div className="calendar-header">
        <div>
          <h1 className="gradient-text">Work Calendar</h1>
        </div>
        <div className="calendar-header-right">
          <div className="calendar-stats">
            <div className="mini-stat">
              <span className="mini-stat-value mono">{stats.totalMonthHours.toFixed(1)}h</span>
              <span className="mini-stat-label">Total Hours</span>
            </div>
            <div className="mini-stat">
              <span className="mini-stat-value mono">{stats.totalDaysWorked}</span>
              <span className="mini-stat-label">Days Worked</span>
            </div>
            <div className="mini-stat">
              <span className="mini-stat-value mono">{stats.avgHoursPerDay.toFixed(1)}h</span>
              <span className="mini-stat-label">Avg / Day</span>
            </div>
          </div>
          <button
            type="button"
            className="btn-add-record calendar-export-btn"
            onClick={() => setShowExport(true)}
            disabled={isOffline}
            title={isOffline ? "Exporting needs a connection" : "Download a PDF or Excel report"}
          >
            <RiDownload2Line size={16} aria-hidden="true" /> Export
          </button>
          {!adminUserId && (
            <button
              type="button"
              className="btn-add-record"
              onClick={() => setShowSalaryModal(true)}
              style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
            >
              🧮 Salary Calculator
            </button>
          )}
          {canEditLeave && (
            <button type="button" className="btn-add-record btn-mark-leave" onClick={() => setLeaveForm({})}>
              Mark Leave
            </button>
          )}
          {/* Manual entry is for your own calendar, online only */}
          {!adminUserId && !isOffline && (
            <button type="button" className="btn-add-record" onClick={() => setShowManualModal(true)}>
              Add Past Day Record
            </button>
          )}
        </div>
      </div>

      {/* Offline notice */}
      {isOffline && (
        <div className="calendar-offline-notice" role="status">
          <span className="calendar-offline-notice__icon" aria-hidden="true">
            <RiWifiOffLine size={15} />
          </span>
          No connection — showing last cached data. Navigation &amp; editing disabled.
        </div>
      )}

      {!isOffline && loadError && (
        <div className="calendar-offline-notice calendar-error-notice" role="alert">
          <span className="calendar-offline-notice__icon" aria-hidden="true">
            <RiErrorWarningLine size={15} />
          </span>
          {loadError}
        </div>
      )}

      {/* Full-width Calendar */}
      <div className={`glass-card calendar-wrapper animate-in${isOffline ? " calendar-offline-mode" : ""}`}>
        {dataLoading && (
          <div className="calendar-data-loading-overlay" role="status">
            <div className="calendar-loading-badge">
              <div className="calendar-loading-spinner" aria-hidden="true" />
              <span>Updating schedule...</span>
            </div>
          </div>
        )}
        <FullCalendarView
          headerToolbar={{ left: "prev,next", center: "title", right: "today" }}
          dayHeaderFormat={{ weekday: "long" }}
          dayCellClassNames={dayCellClassNames}
          eventDisplay="none"
          dayCellContent={dayCellContent}
          showNonCurrentDates={false}
          fixedWeekCount={false}
          events={events}
          dateClick={handleDateClick}
          eventClick={handleEventClick}
          datesSet={handleDatesSet}
          height="auto"
          nowIndicator={true}
        />
        <div className="calendar-legend" aria-label="Calendar legend">
          <span className="legend-item">
            <i className="legend-dot-cal is-workoff" aria-hidden="true" /> Work-off
          </span>
          <span className="legend-item">
            <i className="legend-dot-cal is-holiday" aria-hidden="true" /> Holiday
          </span>
          <span className="legend-item">
            <i className="legend-dot-cal is-partial" aria-hidden="true" /> Partial holiday
          </span>
          <span className="legend-item">
            <i className="legend-dot-cal is-leave" aria-hidden="true" /> Leave
          </span>
        </div>
      </div>

      {/* Day Detail Modal — never shown when offline */}
      {dayModalDate && !isOffline && (
        <DayDetailModal
          date={dayModalDate}
          events={events}
          timeFormat={fmt}
          onClose={() => setDayModalDate(null)}
          holiday={holidaysMap[dayModalDate]}
          workDurationMs={workDurationMs}
          note={notesMap[dayModalDate]}
          leave={leavesMap[dayModalDate]}
          onOpenLeave={(leave) => {
            setDayModalDate(null);
            setViewLeave(leave);
          }}
          onMarkLeave={
            canEditLeave
              ? () => {
                  const date = dayModalDate;
                  setDayModalDate(null);
                  setLeaveForm({ date });
                }
              : undefined
          }
          weekendPolicy={weekendPolicy}
          adminUserId={adminUserId}
          onRefresh={refresh}
        />
      )}

      {viewLeave && (
        <LeaveDetailModal
          leave={viewLeave}
          readOnly={!canEditLeave}
          onClose={() => setViewLeave(null)}
          onEdit={() => {
            setLeaveForm({ leave: viewLeave });
            setViewLeave(null);
          }}
          onDeleted={() => handleLeaveDeleted(viewLeave.id)}
        />
      )}

      {leaveForm && canEditLeave && (
        <LeaveFormModal
          leave={leaveForm.leave}
          defaultDate={leaveForm.date}
          onClose={() => setLeaveForm(null)}
          onSaved={handleLeaveSaved}
        />
      )}

      {/* Manual Past-Day Entry Modal — never shown when offline */}
      {showManualModal && !isOffline && (
        <ManualEntryDialog
          onClose={() => setShowManualModal(false)}
          onSaved={() => {
            refresh();
            setShowManualModal(false);
          }}
        />
      )}

      {/* Salary Calculator Modal */}
      {showSalaryModal && (
        <SalaryCalculatorModal
          currentMonth={currentMonth}
          events={events}
          holidays={holidays}
          onClose={() => setShowSalaryModal(false)}
          workDurationMs={workDurationMs}
          weekendPolicy={weekendPolicy}
        />
      )}

      {showExport && !isOffline && (
        <ExportDialog
          viewedMonth={currentMonth}
          canIncludeNotes={!adminUserId}
          loadReport={loadExportReport}
          onClose={() => setShowExport(false)}
        />
      )}
    </main>
  );
}
