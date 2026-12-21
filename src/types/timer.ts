// Shared timer types. Imported by both client (useWorkTimer) and server
// (api-services, cron routes) code — keep this file free of runtime imports.

export type TimerStatus = "idle" | "working" | "break" | "completed";

export interface TimerLog {
  type: string;
  time: number;
}

export interface CustomNotification {
  id: string;
  type: "time" | "complete" | "overtime" | "punch_out";
  value: string;
  title?: string;
  hasFired: boolean;
}

export interface TimerState {
  isActive: boolean;
  startTime: number | null;
  targetWorkMs: number;
  targetBreakMs: number;
  accumulatedWorkMs: number;
  accumulatedBreakMs: number;
  lastStatusChange: number | null;
  status: TimerStatus;
  logs: TimerLog[];
  hasFiredOtNotification?: boolean;
  lastNotifiedInterval?: number;
  lastUpdated?: number;
  customNotifications?: CustomNotification[];
}
