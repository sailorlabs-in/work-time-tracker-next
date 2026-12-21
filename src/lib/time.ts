// Shared time / date helpers. Safe to import from both server and client code.
//
// Conventions used across the app:
//  - A "date key" is a calendar day string "YYYY-MM-DD".
//  - WorkLog.date / DayNote.date / Holiday.date store a calendar day as
//    UTC midnight of that date key (i.e. `new Date("YYYY-MM-DD")`).
//  - Which calendar day a moment belongs to depends on the *user's* timezone
//    (User.timezone), never on the server's timezone.

export const MS_PER_MINUTE = 60_000;
export const MS_PER_HOUR = 3_600_000;
export const DEFAULT_TIMEZONE = "Asia/Kolkata";

// ── Duration formatting ──────────────────────────────────────────────────────

/** "HH:MM:SS" — used for the live clock. Sign is dropped. */
export function formatClock(ms: number): string {
  const totalSeconds = Math.floor(Math.abs(ms) / 1000);
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** "7h 5m" — always shows both units. Sign is dropped. */
export function formatShortTime(ms: number): string {
  const totalMinutes = Math.floor(Math.abs(ms) / MS_PER_MINUTE);
  return `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`;
}

type DurationStyle = "short" | "compact" | "long";

/**
 * Human duration, omitting zero units.
 *  short:   "7h 5m" | "7h" | "5m"
 *  compact: "7h5m"  | "7h" | "5m"
 *  long:    "7hr 5min" | "7hr" | "5min"
 * Returns `empty` for durations <= 0.
 */
export function formatDuration(
  ms: number,
  { style = "short", empty = "0m", round = false }: { style?: DurationStyle; empty?: string; round?: boolean } = {},
): string {
  if (ms <= 0) return empty;
  let totalMin = round ? Math.round(ms / MS_PER_MINUTE) : Math.floor(ms / MS_PER_MINUTE);
  if (totalMin === 0 && round && ms >= 1000) totalMin = 1;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  const [hu, mu, sep] = style === "long" ? ["hr", "min", " "] : style === "compact" ? ["h", "m", ""] : ["h", "m", " "];
  if (h === 0) return `${m}${mu}`;
  if (m === 0) return `${h}${hu}`;
  return `${h}${hu}${sep}${m}${mu}`;
}

/** Wall-clock time of a timestamp, honouring the user's 12h/24h preference. */
export function formatClockTime(
  value: number | string | Date | null | undefined,
  format: string = "12h",
  timeZone?: string,
): string {
  if (value === null || value === undefined || value === "") return "–";
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return "–";
  return d.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: format !== "24h",
    ...(timeZone ? { timeZone } : {}),
  });
}

/** "HH:MM" → minutes since midnight. */
export function timeToMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

// ── Overtime rounding ────────────────────────────────────────────────────────

/**
 * Company overtime rounding: rounds to the nearest half hour, with the
 * half-way point at +15 min (e.g. 44m → 30m, 45m → 60m).
 * Callers decide the minimum threshold before rounding applies.
 */
export function roundOvertimeMinutes(minutes: number): number {
  return Math.floor((minutes - 15) / 30) * 30 + 30;
}

/** Overtime minutes (rounded) for a day, 0 below the 30-minute threshold. */
export function getOtMinutes(totalWorkMs: number, targetWorkMs?: number): number {
  const standardWorkMs = targetWorkMs || 8 * MS_PER_HOUR;
  if (totalWorkMs < standardWorkMs) return 0;
  const overtimeMin = Math.floor((totalWorkMs - standardWorkMs) / MS_PER_MINUTE);
  if (overtimeMin < 30) return 0;
  return roundOvertimeMinutes(overtimeMin);
}

// ── Date keys (browser-local) ────────────────────────────────────────────────

/** "YYYY-MM-DD" for a moment, in the runtime's local timezone. */
export function localDateKey(value: number | Date = Date.now()): string {
  const d = value instanceof Date ? value : new Date(value);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function isSameLocalDay(t1: number, t2: number): boolean {
  return localDateKey(t1) === localDateKey(t2);
}

// ── Timezone-aware helpers (use on the server with User.timezone) ────────────

export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function safeTimeZone(tz: string | null | undefined): string {
  return isValidTimeZone(tz) ? tz : DEFAULT_TIMEZONE;
}

const dtfCache = new Map<string, Intl.DateTimeFormat>();
function partsFormatter(tz: string): Intl.DateTimeFormat {
  let f = dtfCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    dtfCache.set(tz, f);
  }
  return f;
}

/** Calendar fields of a moment as seen in `tz`. */
export function zonedParts(value: number | Date, tz: string) {
  const d = value instanceof Date ? value : new Date(value);
  const p: Record<string, string> = {};
  for (const part of partsFormatter(safeTimeZone(tz)).formatToParts(d)) p[part.type] = part.value;
  return {
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    hour: Number(p.hour),
    minute: Number(p.minute),
    second: Number(p.second),
  };
}

/** Offset of `tz` from UTC at the given moment, in ms (IST → +19 800 000). */
export function timeZoneOffsetMs(value: number | Date, tz: string): number {
  const d = value instanceof Date ? value : new Date(value);
  const p = zonedParts(d, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(d.getTime() / 1000) * 1000;
}

/** "YYYY-MM-DD" of a moment in `tz`. */
export function dateKeyInTz(value: number | Date, tz: string): string {
  const p = zonedParts(value, tz);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** Minutes since local midnight in `tz`. */
export function minutesOfDayInTz(value: number | Date, tz: string): number {
  const p = zonedParts(value, tz);
  return p.hour * 60 + p.minute;
}

/** The UTC instant of wall-clock `dateKey` + `hh:mm[:ss.mmm]` in `tz`. */
export function zonedTimeToUtc(dateKey: string, tz: string, h = 0, m = 0, s = 0, ms = 0): Date {
  const [y, mo, d] = dateKey.split("-").map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, m, s, ms);
  // Two passes handle DST transitions correctly.
  let ts = guess - timeZoneOffsetMs(guess, tz);
  ts = guess - timeZoneOffsetMs(ts, tz);
  return new Date(ts);
}

/** [start, end] instants of the calendar day `dateKey` in `tz`. */
export function dayRangeInTz(dateKey: string, tz: string): { start: Date; end: Date } {
  return {
    start: zonedTimeToUtc(dateKey, tz, 0, 0, 0, 0),
    end: zonedTimeToUtc(dateKey, tz, 23, 59, 59, 999),
  };
}

/** Shift a date key by whole days. */
export function addDaysToKey(dateKey: string, days: number): string {
  const d = new Date(`${dateKey}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The stored representation of a calendar day (UTC midnight). */
export function dateKeyToDbDate(dateKey: string): Date {
  return new Date(`${dateKey}T00:00:00.000Z`);
}

export const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
