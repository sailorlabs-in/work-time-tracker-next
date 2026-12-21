// Client-side shapes + labels for leave requests (as returned by /api/leave
// and /api/admin/leave). Kept free of server imports.

export type LeaveType = "casual" | "sick" | "earned" | "unpaid" | "other";
export type LeaveDayPart = "full" | "first_half" | "second_half";
export type LeaveStatus = "pending" | "approved" | "rejected" | "cancelled";

export interface Leave {
  id: string;
  userId: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD (inclusive)
  dayPart: LeaveDayPart;
  leaveType: LeaveType;
  reason: string | null;
  status: LeaveStatus;
  /** Working days covered (weekend-off days excluded, half day = 0.5). */
  days: number;
  reviewedById: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LeavePerson {
  id: string;
  name: string | null;
  email: string | null;
}

export interface AdminLeave extends Leave {
  user: LeavePerson;
  reviewer: LeavePerson | null;
}

export interface LeaveSummary {
  year: number;
  approvedDaysByType: Partial<Record<LeaveType | string, number>>;
  pendingCount: number;
}

export const LEAVE_TYPE_OPTIONS: { value: LeaveType; label: string }[] = [
  { value: "casual", label: "Casual" },
  { value: "sick", label: "Sick" },
  { value: "earned", label: "Earned" },
  { value: "unpaid", label: "Unpaid" },
  { value: "other", label: "Other" },
];

export const LEAVE_TYPE_LABEL: Record<string, string> = Object.fromEntries(
  LEAVE_TYPE_OPTIONS.map((o) => [o.value, o.label]),
);

export const DAY_PART_LABEL: Record<string, string> = {
  full: "Full day",
  first_half: "First half",
  second_half: "Second half",
};

export const LEAVE_STATUS_LABEL: Record<string, string> = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
  cancelled: "Cancelled",
};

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

/** "12 Mar 2026" or "12 Mar – 14 Mar 2026". */
export function formatLeaveRange(start: string, end: string): string {
  if (start === end) return formatDayKey(start, { weekday: true });
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  return `${formatDayKey(start, { year: !sameYear })} – ${formatDayKey(end)}`;
}

/** "1 day" / "0.5 day" / "3 days". */
export function formatLeaveDays(days: number): string {
  const n = Number.isInteger(days) ? String(days) : days.toFixed(1);
  return `${n} ${days === 1 || days === 0.5 ? "day" : "days"}`;
}

/** True when an approved leave hasn't started yet (so the user can still cancel it). */
export function startsAfter(startKey: string, todayKey: string): boolean {
  return startKey > todayKey;
}
