export type AdminTab =
  | "timelogs"
  | "leave"
  | "notifications"
  | "admins"
  | "signup"
  | "holidays"
  | "audit"
  | "sync";

export const ADMIN_TABS: readonly AdminTab[] = [
  "timelogs",
  "leave",
  "notifications",
  "admins",
  "signup",
  "holidays",
  "audit",
  "sync",
];

export function isAdminTab(value: unknown): value is AdminTab {
  return typeof value === "string" && (ADMIN_TABS as readonly string[]).includes(value);
}

export type AdminUser = {
  id: string;
  name: string | null;
  email: string;
  isAdmin: boolean;
  workHours: number;
  workMinutes: number;
  createdAt: string;
  /** ISO time the email was verified; null = unverified. */
  emailVerified?: string | null;
  activeTimer?: {
    isActive: boolean;
    status: string;
    startTime: number | null;
    elapsedMs: number;
    isRunningOver12h: boolean;
  } | null;
};

export type AdminHoliday = {
  id: string;
  name: string;
  date: string;
  durationMinutes: number | null;
  createdAt: string;
};

export type SyncMode = "24h" | "range" | "full";
export type SyncDirection = "prod-to-dev" | "dev-to-prod";

export interface SyncResponseData {
  success?: boolean;
  message?: string;
  error?: string;
  details?: string;
  direction?: string;
  syncType?: string;
  timeRange?: {
    startDate: string;
    endDate: string;
  };
  syncedCounts?: {
    users: number;
    holidays: number;
    weekendPolicies: number;
    userWeekendPolicies: number;
    userHolidays: number;
    workLogs: number;
    timerStates: number;
    notifications: number;
    dayNotes: number;
  };
}

export type InlineMessage = { type: "success" | "error"; text: string } | null;

/** The shared admin user list, loaded once by AdminClient. */
export interface AdminUsersState {
  users: AdminUser[];
  loading: boolean;
  error: string;
  refresh: () => Promise<void>;
}

/** Pull a readable error message out of a failed JSON response. */
export async function readError(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json();
    if (data && typeof data.error === "string" && data.error) return data.error;
  } catch {
    // not JSON
  }
  return fallback;
}
