// Pure timer logic shared by useWorkTimer and the dashboard.
// No React, no browser APIs — everything here is unit-testable.

import type { CustomNotification, TimerLog, TimerState, TimerStatus } from "@/types/timer";
import { localDateKey } from "@/lib/time";

export const LOG_START = "Start";
export const LOG_IN = "Punch In (Work)";
export const LOG_OUT = "Punch Out (Break)";

export const isInLog = (type: string) => type === LOG_START || type === LOG_IN;
export const isOutLog = (type: string) => type === LOG_OUT;

export const DEFAULT_TIMER_STATE: TimerState = {
  isActive: false,
  startTime: null,
  targetWorkMs: 0,
  targetBreakMs: 0,
  accumulatedWorkMs: 0,
  accumulatedBreakMs: 0,
  lastStatusChange: null,
  status: "idle",
  logs: [],
  hasFiredOtNotification: false,
  lastNotifiedInterval: 0,
  lastUpdated: 0,
  customNotifications: [],
};

export type ActionResult = { success: boolean; error?: string; ignored?: boolean };

// ── Parsing ─────────────────────────────────────────────────────────────────

const STATUSES: TimerStatus[] = ["idle", "working", "break", "completed"];

function num(v: unknown, fallback = 0): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = num(v, NaN);
  return Number.isFinite(n) ? n : null;
}

/** Turn untrusted JSON (server, localStorage, BroadcastChannel) into a TimerState. */
export function sanitizeTimerState(raw: unknown): TimerState | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Record<string, unknown>;
  const logs = Array.isArray(d.logs)
    ? (d.logs as unknown[])
        .filter((l): l is TimerLog => !!l && typeof l === "object" && typeof (l as TimerLog).type === "string")
        .map((l) => ({ type: l.type, time: num(l.time) }))
    : [];
  return {
    isActive: Boolean(d.isActive),
    startTime: numOrNull(d.startTime),
    targetWorkMs: num(d.targetWorkMs),
    targetBreakMs: num(d.targetBreakMs),
    accumulatedWorkMs: num(d.accumulatedWorkMs),
    accumulatedBreakMs: num(d.accumulatedBreakMs),
    lastStatusChange: numOrNull(d.lastStatusChange),
    status: STATUSES.includes(d.status as TimerStatus) ? (d.status as TimerStatus) : "idle",
    logs,
    hasFiredOtNotification: Boolean(d.hasFiredOtNotification),
    lastNotifiedInterval: num(d.lastNotifiedInterval),
    lastUpdated: num(d.lastUpdated),
    customNotifications: Array.isArray(d.customNotifications)
      ? (d.customNotifications as CustomNotification[])
      : [],
  };
}

// ── Log rebuild ─────────────────────────────────────────────────────────────

export function sortLogsDesc(logs: TimerLog[]): TimerLog[] {
  return [...logs].sort((a, b) => b.time - a.time);
}

export interface LogTotals {
  /** Work of closed sessions only. */
  accumulatedWorkMs: number;
  /** Gaps between a punch-out and the following punch-in. */
  accumulatedBreakMs: number;
  /** Punch-in of a session that has no punch-out yet. */
  openSessionStart: number | null;
  lastPunchOut: number | null;
  firstLogTime: number | null;
  lastLogTime: number | null;
}

/**
 * Recompute accumulated work/break purely from the punch logs.
 * A second punch-in while already "in" is ignored (keeps the earliest), and a
 * punch-out without a matching punch-in is ignored.
 */
export function rebuildFromLogs(logs: TimerLog[]): LogTotals {
  const asc = [...logs].sort((a, b) => a.time - b.time);
  let work = 0;
  let brk = 0;
  let openIn: number | null = null;
  let lastOut: number | null = null;
  let pendingBreakFrom: number | null = null;

  for (const log of asc) {
    if (isInLog(log.type)) {
      if (openIn !== null) continue;
      openIn = log.time;
      if (pendingBreakFrom !== null) {
        brk += log.time - pendingBreakFrom;
        pendingBreakFrom = null;
      }
    } else if (isOutLog(log.type) && openIn !== null) {
      work += log.time - openIn;
      lastOut = log.time;
      pendingBreakFrom = log.time;
      openIn = null;
    }
  }

  return {
    accumulatedWorkMs: work,
    accumulatedBreakMs: brk,
    openSessionStart: openIn,
    lastPunchOut: lastOut,
    firstLogTime: asc.length ? asc[0].time : null,
    lastLogTime: asc.length ? asc[asc.length - 1].time : null,
  };
}

/**
 * Build the next state after the log list changed (edit, delete, added break,
 * punch). Status follows the logs: an open session means "working", otherwise
 * an active day is on "break". No logs at all resets the day to idle.
 */
export function deriveStateFromLogs(prev: TimerState, logs: TimerLog[], updatedAt: number): TimerState {
  const sorted = sortLogsDesc(logs);
  if (sorted.length === 0) {
    return {
      ...prev,
      isActive: false,
      status: "idle",
      startTime: null,
      lastStatusChange: null,
      accumulatedWorkMs: 0,
      accumulatedBreakMs: 0,
      logs: [],
      lastUpdated: updatedAt,
    };
  }
  const t = rebuildFromLogs(sorted);
  const base: TimerState = {
    ...prev,
    logs: sorted,
    startTime: t.firstLogTime,
    accumulatedWorkMs: t.accumulatedWorkMs,
    accumulatedBreakMs: t.accumulatedBreakMs,
    lastUpdated: updatedAt,
  };
  if (!prev.isActive) {
    return { ...base, status: "idle", lastStatusChange: t.lastLogTime };
  }
  if (t.openSessionStart !== null) {
    return { ...base, status: "working", lastStatusChange: t.openSessionStart };
  }
  return { ...base, status: "break", lastStatusChange: t.lastPunchOut ?? t.lastLogTime };
}

// ── Live totals ─────────────────────────────────────────────────────────────

export interface TimerTotals {
  totalWork: number;
  totalBreak: number;
  remainingWork: number;
  remainingBreak: number;
  isOvertime: boolean;
}

export function computeTotals(state: TimerState, now: number): TimerTotals {
  const live = state.lastStatusChange ? Math.max(0, now - state.lastStatusChange) : 0;
  const totalWork = state.accumulatedWorkMs + (state.status === "working" ? live : 0);
  const totalBreak = state.accumulatedBreakMs + (state.status === "break" ? live : 0);
  const remainingWork = state.targetWorkMs - totalWork;
  return {
    totalWork,
    totalBreak,
    remainingWork,
    remainingBreak: state.targetBreakMs - totalBreak,
    isOvertime: remainingWork <= 0,
  };
}

// ── Sessions ────────────────────────────────────────────────────────────────

export interface SessionRow {
  punchIn: number;
  punchOut: number | null;
  inLogIndex: number;
  outLogIndex: number | null;
}

/** Pair logs into sessions. Same pairing rules as rebuildFromLogs. */
export function buildSessionRows(logs: TimerLog[], status: TimerStatus): SessionRow[] {
  const sorted = logs.map((log, index) => ({ ...log, originalIndex: index })).sort((a, b) => a.time - b.time);
  const rows: SessionRow[] = [];
  let currentIn: { time: number; originalIndex: number } | null = null;

  for (const log of sorted) {
    if (isInLog(log.type)) {
      if (currentIn === null) currentIn = { time: log.time, originalIndex: log.originalIndex };
    } else if (isOutLog(log.type) && currentIn !== null) {
      rows.push({
        punchIn: currentIn.time,
        punchOut: log.time,
        inLogIndex: currentIn.originalIndex,
        outLogIndex: log.originalIndex,
      });
      currentIn = null;
    }
  }

  if (status === "working" && currentIn !== null) {
    rows.push({ punchIn: currentIn.time, punchOut: null, inLogIndex: currentIn.originalIndex, outLogIndex: null });
  }
  return rows;
}

/**
 * A break [outMs, inMs] is only valid strictly inside one work session
 * (closed, or the ongoing one up to `now`). That rules out overlapping other
 * breaks and breaks before the day started.
 */
export function validateNewBreak(
  logs: TimerLog[],
  status: TimerStatus,
  outMs: number,
  inMs: number,
  now: number,
): string | null {
  if (!(outMs < inMs)) return "Break end must be after break start.";
  if (outMs >= now) return "Break start cannot be in the future.";
  if (inMs > now) return "Break end cannot be in the future.";
  const rows = buildSessionRows(logs, status);
  const host = rows.find((r) => r.punchIn < outMs && inMs <= (r.punchOut === null ? now : r.punchOut - 1));
  if (!host) {
    return "A break must fall inside one of today's work sessions and can't overlap an existing break.";
  }
  return null;
}

export function applyBreak(logs: TimerLog[], outMs: number, inMs: number): TimerLog[] {
  return sortLogsDesc([{ type: LOG_OUT, time: outMs }, { type: LOG_IN, time: inMs }, ...logs]);
}

export function validateSessionEdit(
  logs: TimerLog[],
  status: TimerStatus,
  rowPunchIn: number,
  newIn: number,
  newOut: number | null,
  now: number,
): string | null {
  const rows = buildSessionRows(logs, status);
  const idx = rows.findIndex((r) => r.punchIn === rowPunchIn);
  if (idx < 0) return "That session no longer exists.";
  const row = rows[idx];
  if (newIn > now) return "Start time cannot be in the future.";
  if (row.punchOut !== null) {
    if (newOut === null) return "End time is required.";
    if (!(newIn < newOut)) return "End time must be after start time.";
    if (newOut > now) return "End time cannot be in the future.";
  }
  const before = rows[idx - 1];
  const after = rows[idx + 1];
  if (before && before.punchOut !== null && newIn <= before.punchOut) {
    return "Sessions can't overlap: start must be after the previous session ended.";
  }
  if (after && (row.punchOut === null ? now : (newOut as number)) >= after.punchIn) {
    return "Sessions can't overlap: end must be before the next session starts.";
  }
  return null;
}

export function applySessionEdit(
  logs: TimerLog[],
  status: TimerStatus,
  rowPunchIn: number,
  newIn: number,
  newOut: number | null,
): TimerLog[] | null {
  const row = buildSessionRows(logs, status).find((r) => r.punchIn === rowPunchIn);
  if (!row) return null;
  const next = [...logs];
  next[row.inLogIndex] = { ...next[row.inLogIndex], time: newIn };
  if (row.outLogIndex !== null && newOut !== null) {
    next[row.outLogIndex] = { ...next[row.outLogIndex], time: newOut };
  }
  return sortLogsDesc(next);
}

export function applySessionDelete(logs: TimerLog[], status: TimerStatus, rowPunchIn: number): TimerLog[] | null {
  const row = buildSessionRows(logs, status).find((r) => r.punchIn === rowPunchIn);
  if (!row) return null;
  return logs.filter((_, i) => i !== row.inLogIndex && i !== row.outLogIndex);
}

// ── Stale (left running past midnight) ──────────────────────────────────────

export interface StaleTimerInfo {
  startTime: number;
  startDateKey: string;
  status: TimerStatus;
  /** Work in sessions that were closed before the timer was abandoned. */
  completedWorkMs: number;
  /** Start of the session still open (null when it was left on a break). */
  openSessionStart: number | null;
  lastPunchOut: number | null;
  lastLogTime: number;
  /** The chosen end must be strictly after this. */
  minEndMs: number;
  /** Inclusive upper bound; null means "up to now". */
  maxEndMs: number | null;
  defaultEndMs: number;
}

/** Non-null when an active timer was started on a different local day than `todayKey`. */
export function getStaleInfo(state: TimerState, todayKey: string | null): StaleTimerInfo | null {
  if (!todayKey || !state.isActive || !state.startTime) return null;
  const startDateKey = localDateKey(state.startTime);
  if (startDateKey === todayKey) return null;

  const t = rebuildFromLogs(state.logs);
  const lastLogTime = t.lastLogTime ?? state.lastStatusChange ?? state.startTime;

  const dayEnd = new Date(state.startTime);
  dayEnd.setHours(23, 59, 0, 0);
  const maxEndMs = lastLogTime < dayEnd.getTime() ? dayEnd.getTime() : null;

  const sixPm = new Date(state.startTime);
  sixPm.setHours(18, 0, 0, 0);
  let defaultEndMs = sixPm.getTime();
  if (defaultEndMs <= lastLogTime) {
    defaultEndMs = Math.ceil((lastLogTime + 1) / 60_000) * 60_000;
  }
  if (maxEndMs !== null && defaultEndMs > maxEndMs) defaultEndMs = maxEndMs;

  return {
    startTime: state.startTime,
    startDateKey,
    status: state.status,
    completedWorkMs: t.accumulatedWorkMs,
    openSessionStart: state.status === "working" ? t.openSessionStart ?? state.lastStatusChange : null,
    lastPunchOut: t.lastPunchOut,
    lastLogTime,
    minEndMs: lastLogTime,
    maxEndMs,
    defaultEndMs,
  };
}

export function validateStaleEnd(info: StaleTimerInfo, endMs: number, now: number): string | null {
  if (!Number.isFinite(endMs)) return "Pick a valid end time.";
  if (info.openSessionStart === null) return null; // left on a break: nothing to close
  if (endMs <= info.minEndMs) return "The end time must be after your last recorded punch.";
  if (endMs > (info.maxEndMs ?? now)) {
    return info.maxEndMs === null ? "The end time cannot be in the future." : "The end time must be on the same day the timer started.";
  }
  if (endMs > now) return "The end time cannot be in the future.";
  return null;
}

// ── Server / local reconciliation ───────────────────────────────────────────

function sameTimerDay(a: TimerState, b: TimerState): boolean {
  return Boolean(a.startTime && b.startTime && localDateKey(a.startTime) === localDateKey(b.startTime));
}

/**
 * Notification flags only ever move forward: a notification that fired
 * (anywhere) stays fired. Returns `target` itself when nothing changes.
 */
export function mergeNotificationFlags(target: TimerState, source: TimerState | null | undefined): TimerState {
  if (!source || !sameTimerDay(target, source)) return target;
  const fired = Boolean(target.hasFiredOtNotification || source.hasFiredOtNotification);
  const interval = Math.max(target.lastNotifiedInterval || 0, source.lastNotifiedInterval || 0);
  const firedIds = new Set((source.customNotifications || []).filter((n) => n.hasFired).map((n) => n.id));

  let changed = fired !== Boolean(target.hasFiredOtNotification) || interval !== (target.lastNotifiedInterval || 0);
  const notifications = (target.customNotifications || []).map((n) => {
    if (!n.hasFired && firedIds.has(n.id)) {
      changed = true;
      return { ...n, hasFired: true };
    }
    return n;
  });
  if (!changed) return target;
  return { ...target, hasFiredOtNotification: fired, lastNotifiedInterval: interval, customNotifications: notifications };
}

export function hasTimerContent(s: TimerState): boolean {
  return s.isActive || s.logs.length > 0;
}

export type Reconciliation =
  | { kind: "adopt"; state: TimerState }
  | { kind: "push"; state: TimerState }
  | { kind: "none"; state: TimerState };

/** Decide between local and server state using lastUpdated. Never drops a stale day. */
export function reconcile(local: TimerState, server: TimerState | null): Reconciliation {
  if (!server) return hasTimerContent(local) ? { kind: "push", state: local } : { kind: "none", state: local };
  const lu = local.lastUpdated || 0;
  const su = server.lastUpdated || 0;
  if (su > lu) return { kind: "adopt", state: mergeNotificationFlags(server, local) };
  if (lu > su) return { kind: "push", state: mergeNotificationFlags(local, server) };
  return { kind: "none", state: mergeNotificationFlags(local, server) };
}
