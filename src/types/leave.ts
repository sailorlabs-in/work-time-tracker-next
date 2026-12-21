// Client-side shape + helpers for marked leave (as returned by /api/leave).
// Kept free of server imports.
//
// Leave is only a marker on the calendar (red day + reason). It never
// changes expected hours, salary or insights.

export interface Leave {
  id: string;
  userId: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD (inclusive)
  reason: string;
  /** Calendar days covered. */
  days: number;
  createdAt: string;
  updatedAt: string;
}

export const MAX_LEAVE_DAYS = 31;
export const MAX_LEAVE_REASON = 500;

/** "12 Mar 2026" for a YYYY-MM-DD key (timezone-independent). */
export function formatDayKey(key: string, opts: { weekday?: boolean; year?: boolean } = {}): string {
  const [y, m, d] = key.split("-").map(Number);
  if (!y || !m || !d) return key;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    ...(opts.year === false ? {} : { year: "numeric" }),
    ...(opts.weekday ? { weekday: "short" } : {}),
  });
}

/** "Thu, 12 Mar 2026" or "12 Mar – 14 Mar 2026". */
export function formatLeaveRange(start: string, end: string): string {
  if (start === end) return formatDayKey(start, { weekday: true });
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  return `${formatDayKey(start, { year: !sameYear })} – ${formatDayKey(end)}`;
}

/** "1 day" / "3 days". */
export function formatLeaveDays(days: number): string {
  return `${days} ${days === 1 ? "day" : "days"}`;
}

/** Inclusive calendar days between two YYYY-MM-DD keys (0 if invalid). */
export function calendarDays(start: string, end: string): number {
  if (!start || !end || end < start) return 0;
  const ms = Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`);
  return Number.isFinite(ms) ? Math.round(ms / 86_400_000) + 1 : 0;
}

/** First few words of the reason, with "…" when there is more ("Family function out…"). */
export function shortReason(reason: string, words = 3): string {
  const parts = reason.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= words) return parts.join(" ");
  return `${parts.slice(0, words).join(" ")}…`;
}

function keyToUtcDate(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

function fmt(key: string, opts: Intl.DateTimeFormatOptions): string {
  return keyToUtcDate(key).toLocaleDateString(undefined, { timeZone: "UTC", ...opts });
}

/** What the tear-off date leaf shows: month band, big day number(s), then the weekday (or "3 days" for a range). */
export function leafParts(start: string, end: string): { month: string; day: string; sub: string; isRange: boolean } {
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  const month = sameMonth
    ? fmt(start, { month: "short" })
    : `${fmt(start, { month: "short" })}–${fmt(end, { month: "short" })}`;
  const startDay = String(Number(start.slice(8, 10)));
  const endDay = String(Number(end.slice(8, 10)));
  const isRange = start !== end;
  return {
    month,
    day: isRange ? `${startDay}–${endDay}` : startDay,
    sub: isRange ? formatLeaveDays(calendarDays(start, end)) : fmt(start, { weekday: "short" }),
    isRange,
  };
}

/** "December 2026" for the month a leave starts in. */
export function monthHeading(key: string): string {
  return fmt(key, { month: "long", year: "numeric" });
}

/** Secondary line under the reason: "Today", "Monday" or "Mon 21 Dec to Thu 24 Dec, 4 days". */
export function describeWhen(leave: Pick<Leave, "startDate" | "endDate" | "days">, todayKey: string | null): string {
  const { startDate: s, endDate: e } = leave;
  if (s === e) {
    if (todayKey && s === todayKey) return "Today";
    return fmt(s, { weekday: "long" });
  }
  const day = (k: string) => fmt(k, { weekday: "short", day: "numeric", month: "short" });
  const ongoing = todayKey && s <= todayKey && todayKey <= e ? " (ongoing)" : "";
  return `${day(s)} to ${day(e)}, ${formatLeaveDays(leave.days)}${ongoing}`;
}
