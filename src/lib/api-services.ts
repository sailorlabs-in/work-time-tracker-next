import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { TimerState, TimerStatus, TimerLog, CustomNotification } from "@/types/timer";
import { DATE_KEY_RE, MS_PER_HOUR, dateKeyInTz, dateKeyToDbDate, dayRangeInTz, safeTimeZone } from "@/lib/time";
import { type LeaveHolidayEntry, expandLeavesToHolidays } from "@/lib/leave";
import { z } from "@/lib/validation";

/** Default look-back when a history endpoint is called without a range. */
export const DEFAULT_HISTORY_DAYS = 62;
const MS_PER_DAY = 24 * MS_PER_HOUR;

// ── Small shared helpers ─────────────────────────────────────────────────────

/** The user's configured timezone (falls back to the app default). */
export async function getUserTimeZone(userId: string): Promise<string> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { timezone: true },
  });
  return safeTimeZone(user?.timezone);
}

/** True when `value` falls on the current calendar day in `tz`. */
export function isTodayInTz(value: Date | number, tz: string, now: number = Date.now()): boolean {
  return dateKeyInTz(value, tz) === dateKeyInTz(now, tz);
}

/** Duration between two instants in hours, rounded (never negative). */
export function hoursBetween(start: Date, end: Date, digits = 4): number {
  return parseFloat((Math.max(0, end.getTime() - start.getTime()) / MS_PER_HOUR).toFixed(digits));
}

/** WorkLog filter for "sessions that started on `dateKey` in `tz`". */
export function workLogDayWhere(userId: string, dateKey: string, tz: string): Prisma.WorkLogWhereInput {
  const { start, end } = dayRangeInTz(dateKey, tz);
  return { userId, punchIn: { gte: start, lte: end } };
}

/**
 * Resolves the user an API call acts on. Admins may pass `targetUserId` to act
 * on behalf of someone else. Returns null when a non-admin tries to.
 */
export async function resolveEffectiveUserId(
  sessionUserId: string,
  targetUserId: string | null | undefined,
): Promise<string | null> {
  if (!targetUserId || targetUserId === sessionUserId) return sessionUserId;
  const caller = await prisma.user.findUnique({
    where: { id: sessionUserId },
    select: { isAdmin: true },
  });
  return caller?.isAdmin ? targetUserId : null;
}

function parseRange(startDate?: string, endDate?: string): { start: Date; end: Date } {
  if (startDate && endDate) {
    const start = new Date(startDate);
    const end = new Date(endDate);
    if (!isNaN(start.getTime()) && !isNaN(end.getTime())) return { start, end };
  }
  // No (valid) range: cap to recent history instead of returning everything.
  const now = Date.now();
  return {
    start: new Date(now - DEFAULT_HISTORY_DAYS * MS_PER_DAY),
    end: new Date(now + MS_PER_DAY),
  };
}

/**
 * DayNote range: notes are keyed by calendar day (UTC midnight of the key), so
 * the bounds are reduced to their date part as the client wrote it.
 */
export function noteDateRange(startDate?: string, endDate?: string): { start: Date; end: Date } {
  if (startDate && endDate) {
    const start = new Date(startDate.split("T")[0]);
    const end = new Date(endDate.split("T")[0]);
    if (!isNaN(start.getTime()) && !isNaN(end.getTime())) return { start, end };
  }
  const { start, end } = parseRange();
  return {
    start: new Date(start.toISOString().slice(0, 10)),
    end: new Date(end.toISOString().slice(0, 10)),
  };
}

// ── Timer state ──────────────────────────────────────────────────────────────

export async function getTimerState(
  userId: string,
): Promise<TimerState | null> {
  try {
    const timerState = await prisma.timerState.findUnique({
      where: { userId },
    });

    if (!timerState) {
      return null;
    }

    // Convert BigInt to number for JSON serialization
    return {
      ...timerState,
      startTime: timerState.startTime ? Number(timerState.startTime) : null,
      targetWorkMs: Number(timerState.targetWorkMs),
      targetBreakMs: Number(timerState.targetBreakMs),
      accumulatedWorkMs: Number(timerState.accumulatedWorkMs),
      accumulatedBreakMs: Number(timerState.accumulatedBreakMs),
      lastStatusChange: timerState.lastStatusChange
        ? Number(timerState.lastStatusChange)
        : null,
      status: timerState.status as TimerStatus,
      logs: timerState.logs as unknown as TimerLog[],
      hasFiredOtNotification: timerState.hasFiredOtNotification,
      lastNotifiedInterval: timerState.lastNotifiedInterval,
      lastUpdated: timerState.lastUpdated ? Number(timerState.lastUpdated) : 0,
      customNotifications: (timerState.customNotifications as unknown as CustomNotification[]) || [],
    };
  } catch (error) {
    console.error("Get timer state error:", error);
    return null;
  }
}

export interface WorkLogSpan {
  punchIn: Date;
  punchOut: Date | null;
}

export type RebuiltTimerFields = Pick<
  TimerState,
  "isActive" | "status" | "startTime" | "lastStatusChange" | "accumulatedWorkMs" | "accumulatedBreakMs" | "logs"
>;

/**
 * Pure: derive the live-timer fields from a day's WorkLog rows, mirroring the
 * model in useWorkTimer:
 *  - logs are stored newest-first; the first session is "Start", later ones
 *    "Punch In (Work)", each closed session adds "Punch Out (Break)".
 *  - accumulatedWorkMs = sum of closed sessions; accumulatedBreakMs = sum of
 *    gaps between a punch-out and the next punch-in.
 *  - working: lastStatusChange = start of the open session (live work is
 *    added on top by the client); break: lastStatusChange = last punch-out.
 * Whether the timer is running is taken from the previous state — an edit
 * never starts or stops the live timer by itself.
 */
export function rebuildTimerFields(
  prev: { isActive: boolean; status: string },
  rows: WorkLogSpan[],
): RebuiltTimerFields {
  // Sort + de-duplicate by punchIn (prefer the closed copy), like getWorkLogs.
  const byIn = new Map<number, WorkLogSpan>();
  for (const r of rows) {
    const key = r.punchIn.getTime();
    const existing = byIn.get(key);
    if (!existing || (!existing.punchOut && r.punchOut)) byIn.set(key, r);
  }
  const sorted = [...byIn.values()].sort((a, b) => a.punchIn.getTime() - b.punchIn.getTime());

  if (sorted.length === 0) {
    return {
      isActive: false,
      status: "idle",
      startTime: null,
      lastStatusChange: null,
      accumulatedWorkMs: 0,
      accumulatedBreakMs: 0,
      logs: [],
    };
  }

  const ascLogs: TimerLog[] = [];
  let accWork = 0;
  let accBreak = 0;

  sorted.forEach((row, i) => {
    const inMs = row.punchIn.getTime();
    ascLogs.push({ type: i === 0 ? "Start" : "Punch In (Work)", time: inMs });
    if (row.punchOut) {
      const outMs = row.punchOut.getTime();
      ascLogs.push({ type: "Punch Out (Break)", time: outMs });
      accWork += Math.max(0, outMs - inMs);
      const next = sorted[i + 1];
      if (next) accBreak += Math.max(0, next.punchIn.getTime() - outMs);
    }
  });

  const last = sorted[sorted.length - 1];
  const wasRunning = prev.isActive && (prev.status === "working" || prev.status === "break");
  const keptIdleStatus: TimerStatus = prev.status === "completed" ? "completed" : "idle";

  let status: TimerStatus;
  let isActive: boolean;
  let lastStatusChange: number;

  if (wasRunning) {
    isActive = true;
    if (last.punchOut) {
      status = "break";
      lastStatusChange = last.punchOut.getTime();
    } else {
      status = "working";
      lastStatusChange = last.punchIn.getTime();
    }
  } else {
    isActive = false;
    status = keptIdleStatus;
    lastStatusChange = (last.punchOut ?? last.punchIn).getTime();
  }

  return {
    isActive,
    status,
    startTime: sorted[0].punchIn.getTime(),
    lastStatusChange,
    accumulatedWorkMs: accWork,
    accumulatedBreakMs: accBreak,
    logs: ascLogs.reverse(),
  };
}

/**
 * After today's WorkLog rows were changed by something other than the live
 * timer (calendar edits, admin actions…), rewrite today's TimerState from the
 * rows so the dashboard doesn't resurrect deleted sessions on its next
 * today/sync. Bumps lastUpdated so the client's handshake adopts it.
 * No-op when there is no TimerState or it isn't for today (in `tz`).
 */
export async function rebuildTimerStateFromWorkLogs(
  userId: string,
  tz: string,
  db: Prisma.TransactionClient = prisma,
): Promise<boolean> {
  const ts = await db.timerState.findUnique({ where: { userId } });
  if (!ts || ts.startTime === null) return false;

  const nowMs = Date.now();
  const todayKey = dateKeyInTz(nowMs, tz);
  if (dateKeyInTz(Number(ts.startTime), tz) !== todayKey) return false;

  const { start, end } = dayRangeInTz(todayKey, tz);
  const rows = await db.workLog.findMany({
    where: { userId, punchIn: { gte: start, lte: end } },
    orderBy: { punchIn: "asc" },
    select: { punchIn: true, punchOut: true },
  });

  const f = rebuildTimerFields({ isActive: ts.isActive, status: ts.status }, rows);

  await db.timerState.update({
    where: { userId },
    data: {
      isActive: f.isActive,
      status: f.status,
      startTime: f.startTime === null ? null : BigInt(f.startTime),
      lastStatusChange: f.lastStatusChange === null ? null : BigInt(f.lastStatusChange),
      accumulatedWorkMs: BigInt(Math.round(f.accumulatedWorkMs)),
      accumulatedBreakMs: BigInt(Math.round(f.accumulatedBreakMs)),
      logs: f.logs as unknown as Prisma.InputJsonValue,
      lastUpdated: BigInt(Math.max(nowMs, Number(ts.lastUpdated) + 1)),
    },
  });
  return true;
}

// ── Request schemas shared by several routes ─────────────────────────────────

/** "YYYY-MM-DD", or an ISO string whose date part is the day. */
export const zDayKeyLoose = z
  .string()
  .transform((v) => v.trim().split("T")[0])
  .pipe(z.string().regex(DATE_KEY_RE, "Expected a date (YYYY-MM-DD)"));

export const HolidayInputSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(200, "Name is too long"),
  date: zDayKeyLoose,
  // null = full day; otherwise a partial holiday of this many minutes.
  durationMinutes: z
    .number()
    .int()
    .min(1, "Duration must be at least 1 minute")
    .max(1440, "Duration cannot exceed 24 hours")
    .nullable()
    .optional(),
});

export const SATURDAY_RULES = ["all", "none", "alternate_135", "alternate_24", "custom"] as const;

export const WeekendPolicyInputSchema = z.object({
  sundayOff: z.boolean().optional(),
  saturdayRule: z.enum(SATURDAY_RULES).optional(),
  customSaturdays: z
    .array(z.number().int().min(1).max(5))
    .max(5)
    .transform((a) => [...new Set(a)].sort())
    .optional(),
});

// ── Profile / policy ─────────────────────────────────────────────────────────

export async function getUserProfile(userId: string) {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        timeFormat: true,
        workHours: true,
        workMinutes: true,
        breakMinutes: true,
        notificationsEnabled: true,
        notifyOnCompletion: true,
        notifyConstant: true,
        notifyInterval: true,
        timezone: true,
        useServerPolicy: true,
      }
    });
    return user;
  } catch (error) {
    console.error("Get user profile error:", error);
    return null;
  }
}

export async function getEffectiveWeekendPolicy(userId: string) {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { useServerPolicy: true },
    });

    if (user?.useServerPolicy) {
      const globalPolicy = await prisma.weekendPolicy.findFirst();
      if (globalPolicy) {
        return {
          sundayOff: globalPolicy.sundayOff,
          saturdayRule: globalPolicy.saturdayRule,
          customSaturdays: globalPolicy.customSaturdays as number[],
        };
      }
    } else {
      const userPolicy = await prisma.userWeekendPolicy.findUnique({
        where: { userId },
      });
      if (userPolicy) {
        return {
          sundayOff: userPolicy.sundayOff,
          saturdayRule: userPolicy.saturdayRule,
          customSaturdays: userPolicy.customSaturdays as number[],
        };
      }
    }
  } catch (error) {
    console.error("Get effective weekend policy error:", error);
  }
  return { sundayOff: true, saturdayRule: "alternate_135", customSaturdays: [] };
}

/**
 * Holiday-shaped entry. Admin/user holidays keep their own extra columns
 * (adminId / userId); approved leave days carry `isLeave: true` + leaveId.
 */
export interface HolidayEntry {
  id: string;
  name: string;
  /** UTC midnight of the calendar day (ISO). */
  date: string;
  /** null = full day off, otherwise minutes off that day. */
  durationMinutes: number | null;
  createdAt: string;
  adminId?: string | null;
  userId?: string;
  isLeave?: boolean;
  leaveId?: string;
  leaveType?: string;
  dayPart?: string;
}

function holidayRangeKeys(start?: Date, end?: Date): { startKey?: string; endKey?: string } {
  return {
    startKey: start ? start.toISOString().slice(0, 10) : undefined,
    endKey: end ? end.toISOString().slice(0, 10) : undefined,
  };
}

/**
 * The user's APPROVED leave in [start, end] as one holiday-like entry per
 * day. Weekend-off days (effective policy) and days that already are a full
 * holiday in `baseHolidays` are skipped so nothing is counted twice.
 */
export async function getApprovedLeaveEntries(
  userId: string,
  start: Date | undefined,
  end: Date | undefined,
  baseHolidays: Pick<HolidayEntry, "date" | "durationMinutes">[],
): Promise<LeaveHolidayEntry[]> {
  const { startKey, endKey } = holidayRangeKeys(start, end);
  const [user, leaves] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { workHours: true, workMinutes: true },
    }),
    prisma.leaveRequest.findMany({
      where: {
        userId,
        status: "approved",
        ...(startKey && endKey
          ? { startDate: { lte: dateKeyToDbDate(endKey) }, endDate: { gte: dateKeyToDbDate(startKey) } }
          : {}),
      },
      orderBy: { startDate: "asc" },
      select: { id: true, startDate: true, endDate: true, dayPart: true, leaveType: true },
    }),
  ]);
  if (!user || leaves.length === 0) return [];

  const policy = await getEffectiveWeekendPolicy(userId);
  const fullHolidayKeys = new Set(
    baseHolidays.filter((h) => h.durationMinutes === null).map((h) => h.date.slice(0, 10)),
  );
  return expandLeavesToHolidays(leaves, {
    policy,
    dailyWorkMinutes: user.workHours * 60 + user.workMinutes,
    rangeStartKey: startKey,
    rangeEndKey: endKey,
    fullHolidayKeys,
  });
}

/** Sorts by date, newest first (the order the holiday endpoints use). */
function byDateDesc(a: HolidayEntry, b: HolidayEntry): number {
  return a.date < b.date ? 1 : a.date > b.date ? -1 : 0;
}

/**
 * Effective holidays for a user (admin list, or their own list when they
 * opted out of the server policy) plus their approved leave days, which
 * count as time off wherever expected hours are computed.
 */
export async function getHolidays(
  userId?: string,
  startDate?: string,
  endDate?: string,
): Promise<HolidayEntry[]> {
  try {
    const dateFilter: { date?: { gte: Date; lte: Date } } = {};
    let start: Date | undefined;
    let end: Date | undefined;

    if (startDate && endDate) {
      const s = new Date(startDate);
      const e = new Date(endDate);
      if (!isNaN(s.getTime()) && !isNaN(e.getTime())) {
        start = s;
        end = e;
        dateFilter.date = { gte: s, lte: e };
      }
    }

    let base: HolidayEntry[];
    const user = userId
      ? await prisma.user.findUnique({ where: { id: userId }, select: { useServerPolicy: true } })
      : null;

    if (userId && user && !user.useServerPolicy) {
      const userHolidays = await prisma.userHoliday.findMany({
        where: { userId, ...dateFilter },
        orderBy: { date: "desc" },
      });
      base = userHolidays.map((h) => ({
        ...h,
        date: h.date.toISOString(),
        createdAt: h.createdAt.toISOString(),
      }));
    } else {
      const holidays = await prisma.holiday.findMany({
        where: dateFilter,
        orderBy: { date: "desc" },
      });
      base = holidays.map((h) => ({
        ...h,
        date: h.date.toISOString(),
        createdAt: h.createdAt.toISOString(),
      }));
    }

    if (!userId || !user) return base;
    const leaves = await getApprovedLeaveEntries(userId, start, end, base);
    return leaves.length ? [...base, ...leaves].sort(byDateDesc) : base;
  } catch (error) {
    console.error("Get holidays error:", error);
    return [];
  }
}

// ── Work logs / calendar events ──────────────────────────────────────────────

export interface SerializedWorkLog {
  id: string;
  userId: string;
  date: string;
  punchIn: string;
  punchOut: string | null;
  breakMinutes: number;
  totalHours: number | null;
  status: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkLogCalendarEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  backgroundColor: string;
  borderColor: string;
  textColor: string;
  extendedProps: {
    log: SerializedWorkLog;
    type: "work" | "break";
    isActive?: boolean;
    previousLogId?: string;
    nextLogId?: string;
  };
}

/**
 * Calendar events (work + break blocks) for a user. Without a valid
 * startDate/endDate only the last DEFAULT_HISTORY_DAYS days are returned.
 */
export async function getWorkLogs(
  userId: string,
  startDate?: string,
  endDate?: string,
): Promise<WorkLogCalendarEvent[]> {
  try {
    const { start, end } = parseRange(startDate, endDate);

    const logs = await prisma.workLog.findMany({
      where: { userId, date: { gte: start, lte: end } },
      orderBy: { punchIn: "asc" },
    });

    // Deduplicate logs based on punchIn time
    const uniqueLogsMap = new Map<string, (typeof logs)[0]>();

    logs.forEach((log) => {
      const key = log.punchIn.toISOString();
      if (!uniqueLogsMap.has(key)) {
        uniqueLogsMap.set(key, log);
      } else {
        const existing = uniqueLogsMap.get(key)!;
        if (existing.status === "active" && log.status === "completed") {
          uniqueLogsMap.set(key, log);
        } else if (existing.status === log.status) {
          if (log.updatedAt.getTime() > existing.updatedAt.getTime()) {
            uniqueLogsMap.set(key, log);
          }
        }
      }
    });

    const logsSorted = Array.from(uniqueLogsMap.values()).sort(
      (a, b) => a.punchIn.getTime() - b.punchIn.getTime(),
    );

    const events: WorkLogCalendarEvent[] = [];
    const now = new Date();

    const serialize = (log: (typeof logs)[0]): SerializedWorkLog => ({
      ...log,
      punchIn: log.punchIn.toISOString(),
      punchOut: log.punchOut ? log.punchOut.toISOString() : null,
      date: log.date.toISOString(),
      createdAt: log.createdAt.toISOString(),
      updatedAt: log.updatedAt.toISOString(),
    });

    logsSorted.forEach((log, index) => {
      // 1. Work Event
      const isActive = log.status === "active";
      const workEnd = log.punchOut ?? now;

      let durationMs = 0;
      if (log.totalHours !== null) {
        durationMs = log.totalHours * MS_PER_HOUR;
      } else {
        durationMs = (log.punchOut ?? now).getTime() - log.punchIn.getTime();
      }

      const hoursDisplay = (durationMs / MS_PER_HOUR).toFixed(1);

      events.push({
        id: `work-${log.id}`,
        title: `Work: ${hoursDisplay}h${isActive ? " 🟢" : ""}`,
        start: log.punchIn.toISOString(),
        end: workEnd.toISOString(),
        backgroundColor: isActive
          ? "rgba(0, 230, 118, 0.15)"
          : "rgba(138, 43, 226, 0.15)",
        borderColor: isActive
          ? "rgba(0, 230, 118, 0.5)"
          : "rgba(138, 43, 226, 0.4)",
        textColor: isActive ? "#00e676" : "#c4a1e8",
        extendedProps: {
          log: serialize(log),
          type: "work",
          isActive: isActive,
        },
      });

      // 2. Break Event
      const nextLog = logsSorted[index + 1];
      if (log.punchOut && nextLog) {
        const breakDiff = nextLog.punchIn.getTime() - log.punchOut.getTime();

        if (breakDiff >= 1000 && breakDiff < 24 * MS_PER_HOUR) {
          const breakMinutes = Math.max(1, Math.round(breakDiff / 60000));
          const h = Math.floor(breakMinutes / 60);
          const m = breakMinutes % 60;
          const breakTitle = h > 0 ? `Break: ${h}h ${m}m` : `Break: ${m}m`;

          events.push({
            id: `break-${log.id}-${nextLog.id}`,
            title: breakTitle,
            start: log.punchOut.toISOString(),
            end: nextLog.punchIn.toISOString(),
            backgroundColor: "rgba(255, 167, 38, 0.15)",
            borderColor: "rgba(255, 167, 38, 0.4)",
            textColor: "#ffa726",
            extendedProps: {
              log: serialize(log),
              type: "break",
              previousLogId: log.id,
              nextLogId: nextLog.id,
            },
          });
        }
      }
    });

    return events;
  } catch (error) {
    console.error("Fetch logs error:", error);
    return [];
  }
}

/**
 * Day notes for a user. DayNote.date is a calendar-day key stored as UTC
 * midnight, so the range bounds are reduced to their date part. Without a
 * valid range only the last DEFAULT_HISTORY_DAYS days are returned.
 */
export async function getDayNotes(
  userId: string,
  startDate?: string,
  endDate?: string,
) {
  try {
    const { start, end } = noteDateRange(startDate, endDate);

    const notes = await prisma.dayNote.findMany({
      where: { userId, date: { gte: start, lte: end } },
      orderBy: { date: "asc" },
    });

    return notes.map((n) => ({
      ...n,
      date: n.date.toISOString(),
      createdAt: n.createdAt.toISOString(),
      updatedAt: n.updatedAt.toISOString(),
    }));
  } catch (error) {
    console.error("Get day notes error:", error);
    return [];
  }
}
