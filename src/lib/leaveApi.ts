import "server-only";
import type { LeaveRequest } from "@prisma/client";
import { countLeaveDays, dbDateToKey } from "@/lib/leave";
import type { WeekendPolicyData } from "@/lib/weekendPolicy";

export interface SerializedLeave {
  id: string;
  userId: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD (inclusive)
  dayPart: string;
  leaveType: string;
  reason: string | null;
  status: string;
  days: number; // working days covered (weekend-off days excluded, half day = 0.5)
  reviewedById: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export function serializeLeave(l: LeaveRequest, policy: WeekendPolicyData): SerializedLeave {
  return {
    id: l.id,
    userId: l.userId,
    startDate: dbDateToKey(l.startDate),
    endDate: dbDateToKey(l.endDate),
    dayPart: l.dayPart,
    leaveType: l.leaveType,
    reason: l.reason,
    status: l.status,
    days: countLeaveDays(l, policy),
    reviewedById: l.reviewedById,
    reviewedAt: l.reviewedAt ? l.reviewedAt.toISOString() : null,
    reviewNote: l.reviewNote,
    createdAt: l.createdAt.toISOString(),
    updatedAt: l.updatedAt.toISOString(),
  };
}

export function leaveAuditDetails(l: LeaveRequest): Record<string, unknown> {
  return {
    startDate: dbDateToKey(l.startDate),
    endDate: dbDateToKey(l.endDate),
    dayPart: l.dayPart,
    leaveType: l.leaveType,
    status: l.status,
  };
}
