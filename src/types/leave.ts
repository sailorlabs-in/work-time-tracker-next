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
