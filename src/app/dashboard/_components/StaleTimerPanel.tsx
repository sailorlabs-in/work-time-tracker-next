"use client";

import { useId, useState } from "react";
import { RiAlarmWarningLine, RiCheckLine } from "@remixicon/react";
import type { ActionResult, StaleTimerInfo } from "@/hooks/timerLogic";
import { validateStaleEnd } from "@/hooks/timerLogic";
import { serverNow, useNow } from "@/hooks/useNow";
import { formatClockTime, formatDuration } from "@/lib/time";
import { toDateTimeInputValue, type TimeFormat } from "./dashboardUtils";

interface StaleTimerPanelProps {
  info: StaleTimerInfo;
  timeFormat: TimeFormat;
  onClose: (endMs: number) => Promise<ActionResult>;
}

function formatDay(ms: number) {
  return new Date(ms).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
}

/**
 * Shown instead of the live timer when a timer was left running past midnight.
 * Nothing is deleted: the user picks when they actually stopped and the open
 * session is closed at that time.
 */
export default function StaleTimerPanel({ info, timeFormat, onClose }: StaleTimerPanelProps) {
  const titleId = useId();
  const now = useNow();
  const [endValue, setEndValue] = useState(() => toDateTimeInputValue(info.defaultEndMs));
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const isOpen = info.openSessionStart !== null;
  const endMs = new Date(endValue).getTime();
  const previewMs =
    isOpen && Number.isFinite(endMs) && endMs > (info.openSessionStart as number)
      ? info.completedWorkMs + (endMs - (info.openSessionStart as number))
      : info.completedWorkMs;
  const maxMs = info.maxEndMs ?? now;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosen = isOpen ? endMs : (info.lastPunchOut ?? info.lastLogTime);
    const validation = validateStaleEnd(info, chosen, serverNow());
    if (validation) {
      setError(validation);
      return;
    }
    setSubmitting(true);
    setError("");
    const r = await onClose(chosen);
    setSubmitting(false);
    if (!r.success) setError(r.error ?? "Could not close the previous day.");
  };

  return (
    <section className="glass-card setup-card stale-timer-card animate-in" aria-labelledby={titleId}>
      <div className="setup-hero-badge stale-timer-badge">
        <RiAlarmWarningLine size={26} />
      </div>
      <div className="card-header">
        <h1 className="gradient-text" id={titleId}>
          Timer left running
        </h1>
        <p className="subtitle">
          You left your timer running since {formatDay(info.startTime)},{" "}
          {formatClockTime(info.startTime, timeFormat)}.{" "}
          {isOpen
            ? "Tell us when you actually stopped so that day is recorded correctly."
            : `You were on a break since ${formatClockTime(info.lastPunchOut ?? info.lastLogTime, timeFormat)}.`}
        </p>
      </div>

      <div className="setup-resume-stats">
        <div className="setup-resume-stat-item">
          <span className="setup-resume-stat-label">Started</span>
          <span className="setup-resume-stat-val mono">{formatClockTime(info.startTime, timeFormat)}</span>
        </div>
        <div className="setup-resume-stat-item">
          <span className="setup-resume-stat-label">Last punch</span>
          <span className="setup-resume-stat-val mono">{formatClockTime(info.lastLogTime, timeFormat)}</span>
        </div>
        <div className="setup-resume-stat-item">
          <span className="setup-resume-stat-label">{isOpen ? "Worked (with this end)" : "Worked"}</span>
          <span className="setup-resume-stat-val mono">{formatDuration(previewMs)}</span>
        </div>
      </div>

      <form onSubmit={handleSubmit}>
        {error && (
          <div className="auth-error" role="alert">
            {error}
          </div>
        )}

        {isOpen && (
          <div className="form-group entry-time-group">
            <label htmlFor={`${titleId}-end`}>When did you stop working?</label>
            <input
              id={`${titleId}-end`}
              type="datetime-local"
              className="entry-time-input"
              value={endValue}
              min={toDateTimeInputValue(info.minEndMs)}
              max={maxMs ? toDateTimeInputValue(maxMs) : undefined}
              onChange={(e) => {
                setEndValue(e.target.value);
                setError("");
              }}
              required
            />
          </div>
        )}

        <button type="submit" className="btn-primary btn-full btn-start-day" disabled={submitting}>
          <RiCheckLine size={20} />
          {submitting ? "Saving…" : isOpen ? "Record end time & start today" : `Close ${formatDay(info.startTime)} & start today`}
        </button>
      </form>
    </section>
  );
}
