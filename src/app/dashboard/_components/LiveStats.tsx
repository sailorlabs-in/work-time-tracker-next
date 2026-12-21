"use client";

// Small components that subscribe to the 1 s clock. Keeping the tick here
// means the rest of the dashboard only re-renders when the timer state changes.

import { memo } from "react";
import { RiCalendarLine, RiCupLine, RiTimeLine, RiTimerLine } from "@remixicon/react";
import type { TimerState } from "@/types/timer";
import { computeTotals } from "@/hooks/timerLogic";
import { useNow } from "@/hooks/useNow";
import { formatClock, formatClockTime, formatDuration, formatShortTime, MS_PER_MINUTE } from "@/lib/time";
import type { TimeFormat } from "./dashboardUtils";

export const LiveClock = memo(function LiveClock({ timeFormat }: { timeFormat: TimeFormat }) {
  const now = useNow();
  return (
    <span className="clock-display mono" suppressHydrationWarning>
      {now
        ? new Date(now).toLocaleTimeString([], { hour12: timeFormat === "12h" })
        : "--:--:--"}
    </span>
  );
});

export const TimerHero = memo(function TimerHero({ state, timeFormat }: { state: TimerState; timeFormat: TimeFormat }) {
  const now = useNow();
  const { remainingWork, isOvertime } = computeTotals(state, now);
  const leaveAt = now + remainingWork + MS_PER_MINUTE;

  return (
    <>
      <div className="timer-hero">
        <span className="timer-label">{isOvertime ? "Overtime" : "Remaining work"}</span>
        <span className={`timer-value mono ${isOvertime ? "overtime" : ""}`} role="timer" aria-live="off">
          {now ? `${isOvertime ? "+" : ""}${formatClock(remainingWork)}` : "--:--:--"}
        </span>
      </div>

      {!isOvertime && (
        <div className="leave-time-display">
          <span className="leave-time-label">You can leave at </span>
          <span
            className="leave-time-value mono"
            title={now ? `Early leave: ${formatClockTime(leaveAt - 30 * MS_PER_MINUTE, timeFormat)}` : undefined}
          >
            {now ? formatClockTime(leaveAt, timeFormat) : "--:--"}
          </span>
        </div>
      )}
    </>
  );
});

export const StatsGrid = memo(function StatsGrid({ state, timeFormat }: { state: TimerState; timeFormat: TimeFormat }) {
  const now = useNow();
  const { totalWork, totalBreak, remainingBreak } = computeTotals(state, now);
  return (
    <div className="stats-grid">
      <div className="stat-card mb-center">
        <div className="stat-header">
          <span className="stat-label">Worked</span>
          <RiTimerLine size={16} className="stat-icon" />
        </div>
        <span className="stat-value mono">{formatShortTime(totalWork)}</span>
      </div>
      <div className="stat-card mb-center">
        <div className="stat-header">
          <span className="stat-label">Break Used</span>
          <RiCupLine size={16} className="stat-icon" />
        </div>
        <span className="stat-value mono">{formatShortTime(totalBreak)}</span>
      </div>
      <div className="stat-card mb-center">
        <div className="stat-header">
          <span className="stat-label">Break Left</span>
          <RiTimeLine size={16} className="stat-icon" />
        </div>
        <span className={`stat-value mono ${remainingBreak <= 0 ? "danger" : ""}`}>
          {formatShortTime(Math.max(0, remainingBreak))}
        </span>
      </div>
      <div className="stat-card mb-center">
        <div className="stat-header">
          <span className="stat-label">Entry Time</span>
          <RiCalendarLine size={16} className="stat-icon" />
        </div>
        <span className="stat-value mono" suppressHydrationWarning>
          {state.startTime ? formatClockTime(state.startTime, timeFormat) : "--:--"}
        </span>
      </div>
    </div>
  );
});

/** Duration from `since` until now, e.g. "1h 5m". */
export const LiveDuration = memo(function LiveDuration({
  since,
  format = "duration",
}: {
  since: number;
  format?: "duration" | "short";
}) {
  const now = useNow();
  const ms = now ? Math.max(0, now - since) : 0;
  return <>{format === "short" ? formatShortTime(ms) : formatDuration(ms)}</>;
});
