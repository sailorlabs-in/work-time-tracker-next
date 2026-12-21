"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { RiCupLine, RiPlayFill, RiRocketLine, RiSettings4Line, RiTimerLine } from "@remixicon/react";
import type { TimerState } from "@/types/timer";
import { buildSessionRows, rebuildFromLogs } from "@/hooks/timerLogic";
import { useNow } from "@/hooks/useNow";
import { formatClockTime, formatShortTime } from "@/lib/time";
import { LiveDuration } from "./LiveStats";
import { timeStrToMs, toTimeInputValue, type TimeFormat } from "./dashboardUtils";

interface StartDayCardProps {
  /** "resume": today already has sessions that were ended. */
  mode: "new" | "resume";
  state: TimerState;
  timeFormat: TimeFormat;
  workHours: number;
  workMinutes: number;
  breakMinutes: number;
  isPunching: boolean;
  /** Returns an error message, or null on success. */
  onStart: (entryTime: string) => string | null;
  onClearToday: () => void;
}

export default function StartDayCard({
  mode,
  state,
  timeFormat,
  workHours,
  workMinutes,
  breakMinutes,
  isPunching,
  onStart,
  onClearToday,
}: StartDayCardProps) {
  const now = useNow();
  // null = follow the current time until the user picks one
  const [entryTime, setEntryTime] = useState<string | null>(null);
  const [error, setError] = useState("");
  const value = entryTime ?? (now ? toTimeInputValue(now) : "");

  const lastStop = useMemo(() => {
    const t = rebuildFromLogs(state.logs);
    return t.lastLogTime ?? state.lastStatusChange ?? state.startTime ?? 0;
  }, [state.logs, state.lastStatusChange, state.startTime]);
  const sessionCount = useMemo(() => buildSessionRows(state.logs, "idle").length, [state.logs]);

  const handleStart = () => {
    setError("");
    if (!value) return;
    if (mode === "resume") {
      const target = timeStrToMs(value, state.startTime ?? now);
      if (target < lastStop) {
        setError(`Resume time must be at or after your last stop time (${formatClockTime(lastStop, timeFormat)}).`);
        return;
      }
      if (target > now) {
        setError("Resume time cannot be in the future.");
        return;
      }
    }
    const err = onStart(value);
    if (err) setError(err);
  };

  const timeField = (
    <div className="form-group entry-time-group">
      <div className="entry-time-header">
        <label htmlFor="entryTime">{mode === "resume" ? "Resuming Time (Punch-In)" : "Starting Time (Punch-In)"}</label>
        <button
          type="button"
          className="btn-now-pill"
          onClick={() => {
            setEntryTime(null);
            setError("");
          }}
          title="Set to current local time"
        >
          Set to Now
        </button>
      </div>
      <input
        type="time"
        id="entryTime"
        value={value}
        onChange={(e) => {
          setEntryTime(e.target.value);
          setError("");
        }}
        className="entry-time-input"
      />
    </div>
  );

  if (mode === "resume") {
    return (
      <div className="glass-card setup-card animate-in">
        <div className="setup-hero-badge setup-resume-badge">
          <RiTimerLine size={26} />
        </div>
        <div className="card-header">
          <h1 className="gradient-text">Resume Today&apos;s Work</h1>
          <p className="subtitle">
            Continue your work day. Time away since your last session will be counted as break time.
          </p>
        </div>

        <div className="setup-resume-stats">
          <div className="setup-resume-stat-item">
            <span className="setup-resume-stat-label">Worked So Far</span>
            <span className="setup-resume-stat-val mono">{formatShortTime(state.accumulatedWorkMs)}</span>
          </div>
          <div className="setup-resume-stat-item">
            <span className="setup-resume-stat-label">Sessions Completed</span>
            <span className="setup-resume-stat-val mono">
              {sessionCount} session{sessionCount === 1 ? "" : "s"}
            </span>
          </div>
          <div className="setup-resume-stat-item">
            <span className="setup-resume-stat-label">Last Stopped</span>
            <span className="setup-resume-stat-val mono" suppressHydrationWarning>
              {formatClockTime(lastStop, timeFormat)}
            </span>
          </div>
        </div>

        <div className="setup-resume-banner">
          <RiCupLine size={18} />
          <span suppressHydrationWarning>
            <strong>Break being recorded:</strong> ~<LiveDuration since={lastStop} format="short" /> (since{" "}
            {formatClockTime(lastStop, timeFormat)})
          </span>
        </div>

        {error && (
          <div className="auth-error" role="alert">
            {error}
          </div>
        )}
        {timeField}

        <button onClick={handleStart} className="btn-primary btn-full btn-start-day" disabled={isPunching}>
          <RiPlayFill size={20} /> Resume Work
        </button>

        <div className="setup-reset-wrap">
          <button type="button" className="setup-reset-btn" onClick={onClearToday}>
            Start fresh instead? Clear today&apos;s logs
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="glass-card setup-card animate-in">
      <div className="setup-hero-badge">
        <RiRocketLine size={26} />
      </div>
      <div className="card-header">
        <h1 className="gradient-text">Ready to Begin?</h1>
        <p className="subtitle">Start your work session and track your progress in real-time.</p>
      </div>

      <div className="setup-targets-card">
        <div className="setup-target-item">
          <span className="setup-target-label">Target Work</span>
          <span className="setup-target-val mono">
            {workHours}h {workMinutes > 0 ? `${workMinutes}m` : ""}
          </span>
        </div>
        <div className="setup-target-divider" />
        <div className="setup-target-item">
          <span className="setup-target-label">Allocated Break</span>
          <span className="setup-target-val mono">{breakMinutes}m</span>
        </div>
      </div>

      <Link href="/settings" className="setup-settings-link">
        <RiSettings4Line size={15} />
        <span>Change daily targets in Settings</span>
      </Link>

      {error && (
        <div className="auth-error" role="alert">
          {error}
        </div>
      )}
      {timeField}

      <button onClick={handleStart} className="btn-primary btn-full btn-start-day" disabled={isPunching}>
        <RiPlayFill size={20} /> Start Day
      </button>
    </div>
  );
}
